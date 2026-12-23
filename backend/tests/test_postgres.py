"""Run only in a dedicated PostgreSQL test DB. No changes outside a random schema."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import os
import unittest
import uuid
from unittest.mock import patch

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.dialects.postgresql import JSONB

from app.db import migrations
from app.db.models import FooterMetric, Setting
from app.services import footer


@unittest.skipUnless(os.getenv('DOCK_TEST_POSTGRES_URL'), 'Requires isolated PostgreSQL')
class MigrationTests(unittest.TestCase):
    def setUp(self):
        schema = 'dock_test_' + uuid.uuid4().hex
        engine = create_engine(os.environ['DOCK_TEST_POSTGRES_URL'], connect_args={'options': f'-csearch_path={schema}'})
        self.assertEqual(engine.dialect.name, 'postgresql')
        with engine.begin() as connection:
            connection.execute(text(f'CREATE SCHEMA {schema}'))
        self.engine = engine
        self.addCleanup(engine.dispose)
        self.addCleanup(self.drop_schema, schema)

    def drop_schema(self, schema):
        with self.engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA {schema} CASCADE'))

    def test_jsonb_round_trip(self):
        engine = self.engine
        with patch.object(migrations, 'engine', engine), patch.dict(os.environ, {'OIDC_CLIENT_SECRET': ''}):
            migrations.migrate()
            with engine.begin() as connection:
                migrations.convert_documents(connection, downgrade=True)
                connection.execute(text("""INSERT INTO dock_settings(key,value) VALUES ('sample','{"한국어":[1,null,{"nested": true}]}')"""))
            migrations.migrate()
            migrations.migrate()
            inspector = inspect(engine)
            for table, names in migrations.LEGACY_JSON.items():
                types = {column['name']: column['type'] for column in inspector.get_columns(table)}
                for name in names:
                    self.assertIsInstance(types[name], JSONB)
            with Session(engine) as session:
                value = session.get(Setting, 'sample')
                self.assertEqual(value.value, {'한국어': [1, None, {'nested': True}]})
                value.value['saved'] = True
                session.commit()
                self.assertTrue(value.value['saved'])

    def test_existing_tasks_and_monitors_survive_upgrade_and_restart(self):
        from app.db.models import ServiceMonitor, TodayTask, User
        with patch.object(migrations, 'engine', self.engine):
            migrations.migrate()
            with Session(self.engine) as db:
                db.add(User(id=1, username='owner'))
                db.flush()
                db.add(TodayTask(id='one', user_id=1, name='완료한 작업', done=True))
                db.add(ServiceMonitor(id='two', name='사진', link_url='https://example.test/',
                                      check_url='https://example.test/', revision='old', state='up'))
                db.commit()
            # Recreate the legacy schema in the per-test, isolated namespace.
            with self.engine.begin() as conn:
                conn.execute(text('ALTER TABLE dock_today_tasks DROP COLUMN due, DROP COLUMN important'))
                conn.execute(text('ALTER TABLE dock_service_monitors DROP COLUMN history'))
            migrations.migrate()
            with Session(self.engine) as db:
                task = db.get(TodayTask, 'one')
                self.assertEqual((task.name, task.done, task.due, task.important), ('완료한 작업', True, None, False))
                task.due = '2028-02-29'
                monitor = db.get(ServiceMonitor, 'two')
                self.assertEqual((monitor.state, monitor.history), ('up', None))
                monitor.history = [{'at': 10, 'ms': 32, 'state': 'up'}]
                db.commit()
            migrations.migrate()
            types = {c['name']: c['type'] for c in inspect(self.engine).get_columns('dock_service_monitors')}
            self.assertIsInstance(types['history'], JSONB)
            with Session(self.engine) as db:
                self.assertEqual(db.get(TodayTask, 'one').due, '2028-02-29')
                self.assertEqual(db.get(ServiceMonitor, 'two').history[0]['ms'], 32)

    def test_two_workers_claim_one_due_metric(self):
        FooterMetric.__table__.create(self.engine)
        sessions = sessionmaker(self.engine)
        with sessions.begin() as db:
            db.add(FooterMetric(id='due', config={'enabled': True, 'interval': 60}, revision='initial'))
        start = Barrier(2)

        def worker():
            start.wait(timeout=10)
            footer.run_check('due')

        with patch.object(footer, 'SessionLocal', sessions), patch.object(footer, 'collect', return_value={'value': 1}) as collect:
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(worker) for _ in range(2)]
                for task in futures:
                    task.result(timeout=15)
            collect.assert_called_once()
        with sessions() as db:
            self.assertEqual(db.get(FooterMetric, 'due').result, {'value': 1})

    def test_legacy_dashboard_detaches_in_tab_order_once_per_account(self):
        from app.db.models import User, Tab, WidgetInstance
        engine = self.engine
        with patch.object(migrations, 'engine', engine):
            migrations.migrate()
            with Session(engine) as db:
                for owner in (1, 2):
                    db.add(User(id=owner, username=f'user{owner}'))
                    db.flush()
                    for pos in (1, 0):
                        key = f'{owner}-{pos}'
                        db.add(Tab(id=key, name=key, position=pos, user_id=owner))
                        db.flush()
                        db.add(WidgetInstance(id=key, user_id=owner, tab_id=key, widget_type='personal.note',
                                              schema_version=1, enabled=True, title=key, config={'text': key},
                                              layout={'x': 2, 'y': 0, 'w': 4, 'h': 3}))
                db.commit()
            with engine.begin() as conn:
                conn.execute(text('ALTER TABLE dock_widget_instances ALTER COLUMN tab_id SET NOT NULL'))
            migrations.migrate()
            migrations.migrate()
            with Session(engine) as db:
                for owner in (1, 2):
                    for pos in (0, 1):
                        row = db.get(WidgetInstance, f'{owner}-{pos}')
                        self.assertIsNone(row.tab_id)
                        self.assertEqual(row.layout, {'x': 2, 'y': pos * 3, 'w': 4, 'h': 3})
                        self.assertEqual(row.config['text'], row.id)

    def test_app_document_concurrent_first_save_and_account_cascade(self):
        from fastapi import HTTPException
        from app.db.models import AppDocument, User
        from app.modules.personal import workspace
        sessions = sessionmaker(self.engine, expire_on_commit=False)
        with patch.object(migrations, 'engine', self.engine):
            migrations.migrate()
        columns = {c['name']: c['type'] for c in inspect(self.engine).get_columns('dock_app_documents')}
        self.assertIsInstance(columns['records'], JSONB)
        with sessions.begin() as db:
            owner = User(id=1, username='app-test')
            db.add(owner)
        start = Barrier(2)

        def save(title):
            start.wait(timeout=10)
            try:
                workspace.save(owner, 'habits', {'revision': '', 'records': [
                    {'id': 'one', 'title': title, 'target': 3, 'days': ['2026-01-01']}]})
                return 200
            except HTTPException as exc:
                return exc.status_code

        with patch.object(workspace, 'SessionLocal', sessions), ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(save, ['걷기', '독서'])), [200, 409])
        with sessions.begin() as db:
            self.assertEqual(db.get(AppDocument, (1, 'habits')).records[0]['target'], 3)
            db.delete(db.get(User, 1))
        with sessions() as db:
            self.assertIsNone(db.get(AppDocument, (1, 'habits')))

    def test_bookmark_grid_jsonb_concurrent_first_save(self):
        from fastapi import HTTPException
        from app.dashboard import router
        from app.dashboard.schemas import BookmarkWrite
        from app.db.models import BookmarkLayout, User

        sessions = sessionmaker(self.engine, expire_on_commit=False)
        with patch.object(migrations, 'engine', self.engine):
            migrations.migrate()
        columns = {c['name']: c['type'] for c in inspect(self.engine).get_columns('dock_bookmark_layouts')}
        self.assertIsInstance(columns['tiles'], JSONB)
        with sessions.begin() as db:
            owner = User(id=1, username='grid-test')
            db.add(owner)
        start = Barrier(2)

        def save(app):
            payload = BookmarkWrite(revision='', tiles=[dict(i=app, x=0, y=0, w=6, h=3)])
            start.wait(timeout=10)
            try:
                router.update_bookmarks(payload, owner)
                return 200
            except HTTPException as exc:
                return exc.status_code

        with patch.object(router, 'SessionLocal', sessions), ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(save, ['music', 'calendar'])), [200, 409])
            grid = router.bookmarks(owner)
            self.assertIn(grid['tiles'][0]['i'], {'music', 'calendar'})
        with sessions.begin() as db:
            db.delete(db.get(User, 1))
        with sessions() as db:
            self.assertIsNone(db.get(BookmarkLayout, 1))
