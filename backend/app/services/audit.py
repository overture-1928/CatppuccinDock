import ipaddress
import json
import re
import uuid
import logging
import os
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path


logger = logging.getLogger('catppuccindock.security')


def configure_audit():
    for handler in list(logger.handlers):
        handler.close()
        logger.removeHandler(handler)
    formatter = logging.Formatter('%(asctime)s catppuccindock-auth %(message)s', datefmt='%Y-%m-%dT%H:%M:%SZ')
    formatter.converter = time.gmtime
    handlers = [logging.StreamHandler()]
    path = os.getenv('AUTH_LOG_PATH')
    if path:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        handlers.append(RotatingFileHandler(path, maxBytes=5*1024*1024, backupCount=3, encoding='utf-8'))
    for handler in handlers:
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


def client_address(request):
    # The backend is private; the frontend nginx overwrites X-Real-IP.
    value = request.headers.get('x-real-ip') or (request.client.host if request.client else 'unknown')
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return 'unknown'


def log_auth_failure(request, status):
    scope = request.url.path.rsplit('/', 1)[-1]
    logger.warning('failure client=%s scope=%s status=%s', client_address(request), scope, status)


def request_id(request):
    # The bundled reverse proxy replaces client-supplied ids.
    value = request.headers.get('x-request-id', '')
    return value if re.fullmatch(r'[a-f0-9]{32}', value) else uuid.uuid4().hex


def log_access_event(request, status, trace):
    """Only registered route templates and allowlisted numeric targets enter this log."""
    route = getattr(request.scope.get('route'), 'path', None)
    if not route:
        return
    privileged = route.startswith(('/api/admin/', '/api/backups/', '/api/auth/oidc/'))
    account_change = request.method not in ('GET', 'HEAD', 'OPTIONS') and route.startswith(
        ('/api/auth/', '/api/account/')
    )
    if not (privileged or account_change or status in (401, 403, 409, 429) or status >= 500):
        return
    event = {
        'request_id': trace, 'method': request.method, 'route': route, 'status': status,
        'actor': getattr(request.state, 'audit_actor', None),
    }
    for key in ('user_id', 'group_id', 'identity_id'):
        value = str(request.path_params.get(key, ''))
        if re.fullmatch(r'[0-9]{1,19}', value):
            event[key] = int(value)
    logger.info('audit %s', json.dumps(event, separators=(',', ':')))
