"""Periodic services run independently, with at most one invocation per job per process."""

import asyncio
from contextlib import suppress

import psycopg
from dataclasses import dataclass, field
import logging
from threading import Lock
import time

from sqlalchemy import delete

from app.db.models import OperationPreview, TrashItem
from app.db.session import SessionLocal, engine
from app.modules.registry import registry
from app.services.media import storage

logger = logging.getLogger(__name__)
INTERVAL = 30
SLOW = 120


def cleanup():
    with SessionLocal.begin() as db:
        db.execute(
            delete(OperationPreview).where(OperationPreview.expires_at < time.time())
        )
        db.execute(delete(TrashItem).where(TrashItem.expires_at < time.time()))


@dataclass
class State:
    since: float
    running: bool = False
    finished: float | None = None
    duration: float = 0
    failures: int = 0
    runs: int = 0
    samples: list = field(default_factory=list)

    def view(self, name, now):
        elapsed = max(0, now - self.since)
        return {
            "name": name,
            "runs": self.runs,
            "samples": list(self.samples),
            "running": self.running,
            "last": self.finished,
            "seconds": round(elapsed if self.running else self.duration, 2),
            "failures": self.failures,
            "late": elapsed >= (SLOW if self.running else 3 * INTERVAL),
        }


LABELS = {
    "digest": "알림 모아 보내기와 기록 정리",
    "worker": "독 상태와 알림",
    "orbit": "팟캐스트와 위젯 기록",
    "desk": "개인 일정과 생활 알림",
    "flows": "일일 브리핑과 규칙",
    "studio": "스튜디오",
    "automata": "시각적 자동화",
    "forge": "서비스 구성 검사",
    "lab": "정기 백업",
    "archive": "증분 백업",
    "plus": "운영 분석",
    "studio_tools": "서버 예약 작업",
    "footer": "상태 지표",
    "proxy_sync": "프록시 동기화",
    "background_jobs": "휴지통과 만료 작업 정리",
    "storage": "미디어 정리",
}

_lock = Lock()
_states: list[tuple[str, State]] = []


def status():
    with _lock:
        now = time.monotonic()
        return [s.view(name, now) for name, s in _states]


async def periodic(job, state, interval=INTERVAL):
    while True:
        due = time.monotonic() + interval
        await asyncio.sleep(interval)

        def invoke():
            with _lock:
                state.since = time.monotonic()
                state.running = True
            job()

        try:
            await asyncio.to_thread(invoke)
        except Exception as error:
            # Never return exception details, addresses, credentials or user records.
            logger.warning("Background operation failed: %s", type(error).__name__)
            failed = True
        else:
            failed = False
        with _lock:
            state.runs += 1
            state.failures = state.failures + 1 if failed else 0
            state.running = False
            state.finished = time.time()
            now = time.monotonic()
            state.duration = now - state.since
            wait = max(0, state.since - due)
            started = state.finished - state.duration
            state.samples = [
                *state.samples[-29:],
                dict(
                    due=started - wait,
                    start=started,
                    wait=round(wait, 4),
                    seconds=round(state.duration, 4),
                    error=failed,
                ),
            ]
            state.since = now


async def run_jobs():
    jobs = [job for module in registry.active() for job in module.jobs] + [
        cleanup,
        storage.cleanup,
    ]
    entries = [
        (
            LABELS.get(job.__module__.split(".")[-1], "모듈 작업"),
            State(time.monotonic()),
        )
        for job in jobs
    ]
    with _lock:
        _states[:] = entries
    try:
        await asyncio.gather(
            *(periodic(job, state) for job, (_, state) in zip(jobs, entries))
        )
    finally:
        with _lock:
            _states.clear()


# Session lock on a dedicated, unpooled connection. Never return a held lock to
# SQLAlchemy. Two-int advisory keys are distinct from the migration lock.
JOB_LOCK = (80902027, 1)
ELECTION_INTERVAL = 3


async def supervise(connection):
    while True:
        cursor = await connection.execute("SELECT pg_try_advisory_lock(%s, %s)", JOB_LOCK)
        if (await cursor.fetchone())[0]:
            break
        await asyncio.sleep(ELECTION_INTERVAL)
    worker = asyncio.create_task(run_jobs())
    try:
        while not worker.done():
            await asyncio.sleep(ELECTION_INTERVAL)
            async with asyncio.timeout(5):
                await connection.execute("SELECT 1")
        await worker
    finally:
        worker.cancel()
        with suppress(asyncio.CancelledError):
            await worker


async def run():
    if engine.dialect.name != "postgresql":
        return await run_jobs()
    dsn = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    while True:
        try:
            async with await psycopg.AsyncConnection.connect(
                dsn, autocommit=True, connect_timeout=5, application_name="dock-jobs",
                keepalives_idle=10, keepalives_interval=5, keepalives_count=3,
            ) as connection:
                await supervise(connection)
        except Exception as error:
            logger.warning("Job election interrupted: %s", type(error).__name__)
        await asyncio.sleep(ELECTION_INTERVAL)
