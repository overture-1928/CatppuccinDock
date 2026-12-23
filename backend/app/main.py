from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from threading import Lock
import os
import asyncio
from contextlib import suppress

from fastapi import FastAPI, HTTPException, Request
from sqlalchemy.exc import SQLAlchemyError

from app.api.passkeys import router as passkeys_router
from app.api.auth import router as auth_router
from app.api.account import router as account_router
from app.api.account_sessions import router as account_sessions_router
from app.api.uploaded_icons import router as uploaded_icons_router
from app.api.admin import router as admin_router
from app.api.oidc import router as oidc_router
from app.api.portal import router as portal_router
from app.api.library import router as library_router
from app.api.icons import router as icons_router
from app.api.search import router as search_router
from app.api.backgrounds import router as backgrounds_router
from app.api.media_settings import router as media_settings_router
from app.api.groups import router as groups_router
from app.api.trash import router as trash_router
from app.api.backups import router as backups_router
from app.api.navigation import router as navigation_router
from app.api.footer import router as footer_router
from app.api.bookmark_tools import router as bookmark_tools_router
from app.services.background_jobs import run as background_jobs
from app.modules.registry import registry
from app.dashboard.router import router as dashboard_router
from app.services.media import storage
from app.db.session import check_database
from app.db.migrations import migrate
from app.core.security import cipher
from app.services.audit import configure_audit, log_auth_failure, log_access_event, request_id
from starlette.middleware.sessions import SessionMiddleware


@asynccontextmanager
async def lifespan(app: FastAPI):
    cipher()
    configure_audit()
    migrate()
    if storage.backend() == 's3':
        storage.configuration()
    for module in registry.active():
        if module.start:
            module.start()
    task = asyncio.create_task(background_jobs())
    from app.api.search import pool
    try:
        async with pool(app) as state:
            yield state
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        for module in registry.active():
            if module.stop:
                await asyncio.to_thread(module.stop)


app = FastAPI(title="CatppuccinDock", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SessionMiddleware, secret_key=os.getenv('AUTH_ENCRYPTION_KEY', ''), session_cookie='catppuccindock_oidc', max_age=600,
                   same_site='lax', https_only=os.getenv('COOKIE_SECURE', 'false').lower() == 'true')
for router in (auth_router, passkeys_router, account_router, oidc_router, portal_router, admin_router, library_router, icons_router, search_router, backgrounds_router, groups_router, trash_router, backups_router, navigation_router, bookmark_tools_router):
    app.include_router(router)
app.include_router(media_settings_router)
app.include_router(account_sessions_router)
app.include_router(uploaded_icons_router)
app.include_router(footer_router)
app.include_router(dashboard_router)
for module in registry.active():
    for router in module.routers:
        app.include_router(router)


@app.middleware("http")
async def private_responses(request: Request, call_next):
    from time import perf_counter
    start=perf_counter()
    trace = request_id(request)
    try:
        response = await call_next(request)
    except Exception:
        log_access_event(request, 500, trace)
        raise
    response.headers["X-Request-ID"] = trace
    log_access_event(request, response.status_code, trace)
    if "hub" not in registry.disabled:
        from app.modules.hub.infrastructure.governance import observe
        observe(getattr(request.scope.get("route"),"path",None),(perf_counter()-start)*1000)
    if request.method == 'POST' and request.url.path in ('/api/auth/login', '/api/auth/mfa', '/api/auth/setup') and response.status_code in (401, 403, 422, 429):
        log_auth_failure(request, response.status_code)
    uid = getattr(request.state, 'dock_uid', None)
    if (uid and 'hub' not in registry.disabled and request.method in ('POST', 'PUT', 'PATCH', 'DELETE')
            and 200 <= response.status_code < 300):
        from app.modules.hub.worker import log_activity
        await asyncio.to_thread(log_activity, uid, request.url.path, request.method)
    if not response.headers.get('Cache-Control'):
        response.headers['Cache-Control'] = 'no-store'
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers.setdefault('Referrer-Policy', 'same-origin')
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    response.headers.setdefault('X-Permitted-Cross-Domain-Policies', 'none')
    return response


@app.get("/")
def home() -> dict[str, str]:
    return {"message": "CatppuccinDock API"}


@app.get("/api/live")
def live() -> dict[str, str]:
    return {"status": "ok"}


# DNS lookup can outlast a socket timeout when a Compose service disappears.
# Share only in-flight work and bound it to one worker per API process.
READINESS_SECONDS = 2
_probes = ThreadPoolExecutor(max_workers=1, thread_name_prefix="readiness")
_probe_lock = Lock()
_pending_probe = None


def _check_dependencies() -> dict[str, str]:
    try:
        check_database()
    except SQLAlchemyError as error:
        raise HTTPException(status_code=503, detail="Database unavailable") from error
    storage.check(probe=True)
    return {"status": "ok", "database": "ok", "storage": storage.backend()}


@app.get("/api/health")
async def health() -> dict[str, str]:
    global _pending_probe
    with _probe_lock:
        if _pending_probe is None or _pending_probe.done():
            _pending_probe = _probes.submit(_check_dependencies)
        probe = _pending_probe
    try:
        return await asyncio.wait_for(asyncio.wrap_future(probe), timeout=READINESS_SECONDS)
    except TimeoutError:
        raise HTTPException(status_code=503, detail="Readiness check timed out") from None
