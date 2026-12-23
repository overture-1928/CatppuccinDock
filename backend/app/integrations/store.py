"""Persistence boundary for user-owned provider connections."""
from dataclasses import dataclass
import secrets
import time

from fastapi import HTTPException
from sqlalchemy import delete, select, update

from app.core.security import cipher
from app.db.models import DockRecord, IntegrationTask, ServiceIntegration, WidgetInstance


def capture_baseline(db, row, revision, config, identity):
    """Keep a separate numeric baseline for the last save on the same endpoint."""
    trend = db.get(DockRecord, (row.user_id, "trend:" + row.id), with_for_update=True)
    if not trend:
        return
    data = dict(trend.data)
    data.pop("comparison", None)
    if data.get("revision") == row.revision and all(
        row.config.get(k) == config.get(k) for k in identity
    ):
        now = time.time()
        before = []
        for bucket, fields in sorted(data.get("series", {}).items()):
            if now - 72 * 3600 <= int(bucket) <= now:
                values = {k: total / n for k, (total, n) in fields.items() if n}
                if values:
                    before.append([int(bucket), values])
        if before:
            data["comparison"] = {"at": now, "revision": revision, "before": before}
    trend.data = data


@dataclass(frozen=True)
class IntegrationStore:
    provider: str

    def query(self, user_id):
        return select(ServiceIntegration).where(
            ServiceIntegration.provider == self.provider, ServiceIntegration.user_id == user_id)

    def find(self, db, integration_id, user_id, *, lock=False):
        query = self.query(user_id).where(ServiceIntegration.id == integration_id)
        return db.scalar(query.with_for_update() if lock else query)

    def owned(self, db, integration_id, user, lock=False):
        row = self.find(db, integration_id, user.id, lock=lock)
        if not row:
            raise HTTPException(404, '연동을 찾을 수 없습니다.')
        return row

    def choices(self, db, user):
        return {row.id: row.config['name'] for row in db.scalars(self.query(user.id))
                if row.config.get('enabled')}

    def save(self, db, user, row, settings, *, identity, anonymous=False):
        config = settings.model_dump(mode='json', exclude={'token'})
        if not anonymous and not settings.token and (not row or not row.token_encrypted or any(row.config.get(k) != config[k] for k in identity)):
            raise HTTPException(422, '새 연결 또는 인증 대상 변경에는 토큰 Secret을 다시 입력하세요.')
        if not row:
            row = ServiceIntegration(user_id=user.id, provider=self.provider)
        elif row.provider != self.provider or row.user_id != user.id:
            raise HTTPException(404, '연동을 찾을 수 없습니다.')
        if anonymous:
            row.token_encrypted = ""
        elif settings.token:
            row.token_encrypted = cipher().encrypt(settings.token.encode()).decode()
        revision = secrets.token_hex(16)
        if row.id:
            capture_baseline(db, row, revision, config, identity)
        row.config, row.revision = config, revision
        row.result, row.error, row.checked_at = {}, '', None
        row.next_check = row.checking_until = row.action_until = 0
        db.add(row)
        db.flush()
        return row

    def remove(self, db, user, row):
        if row.provider != self.provider or row.user_id != user.id:
            raise HTTPException(404, '연동을 찾을 수 없습니다.')
        db.execute(update(WidgetInstance).where(WidgetInstance.integration_id == row.id).values(integration_id=None))
        db.execute(delete(IntegrationTask).where(IntegrationTask.integration_id == row.id))
        db.execute(delete(DockRecord).where(DockRecord.user_id == user.id, DockRecord.key == "trend:" + row.id))
        db.execute(delete(DockRecord).where(DockRecord.user_id == user.id, DockRecord.key.in_(["incidents:"+row.id,"watch:"+row.id,"usage:"+row.id,"timing:"+row.id,"fleet:"+row.id,"samples:"+row.id,"lens:"+row.id])))
        db.delete(row)
