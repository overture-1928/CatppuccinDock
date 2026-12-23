#!/usr/bin/env python3
"""Run browser tests against a disposable PostgreSQL/Garage Compose project."""
import argparse
import base64
from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import secrets
import signal
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


# Keep the long, stateful suites in their own disposable stacks. New files
# automatically run in the remaining group until explicitly split out.
ISOLATED = ('bookmarks', 'companion', 'dock', 'enterprise', 'horizon', 'portal', 'workspace')
SUITES = (*ISOLATED, 'remaining')


@contextmanager
def exclusive_stack():
    """Serialize stack creation, shared :e2e tags and cleanup in the same checkout."""
    fd = os.open(ROOT, os.O_RDONLY)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Another test stack is active. Waiting for cleanup.", flush=True)
            fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


class StackFailure(RuntimeError):
    """The stack could not start or clean up. Do not create another one."""


def suite_files(suite):
    if suite == 'all':
        return []
    if suite in ISOLATED:
        return [f'{suite}.spec.js']
    return sorted(p.name for p in (ROOT/'frontend/e2e').glob('*.spec.js')
                  if p.name.removesuffix('.spec.js') not in ISOLATED)


def run(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=18090)
    parser.add_argument('--browser-image', help='Run Playwright in its matching official Docker image instead of host Node.js.')
    parser.add_argument('--suite', choices=('all', *SUITES), default='all')
    parser.add_argument('--reuse-images', action='store_true',
                        help='Use the locally built :e2e images and cached dependencies without pulling.')
    parser.add_argument('--grep', help='Select test titles within one isolated suite for local diagnosis.')
    args = parser.parse_args(argv)
    if args.grep and args.suite == 'all':
        parser.error('--grep requires a single --suite.')
    if not 1024 <= args.port <= 65535 or args.port == 8090:
        parser.error('Choose a test port from 1024–65535, excluding the production default 8090.')

    with exclusive_stack():
        try:
            return run_selected(args)
        except StackFailure as error:
            print(str(error), file=sys.stderr)
            return 1


def run_selected(args):
    # A full local run has the same account and rate-limit isolation as CI.
    result = 0
    for suite in SUITES if args.suite == 'all' else (args.suite,):
        selected = suite_files(suite)
        if not selected:
            raise StackFailure('No browser tests in selected suite.')
        code = run_suite(args, suite, selected)
        if code:
            result = code
        else:
            args.reuse_images = True
    return result


def stack_config(port, *, recovery=True):
    if not 1024 <= port <= 65535 or port == 8090:
        raise ValueError("Choose an unprivileged test port, excluding 8090.")
    # Never load the checkout's .env or share its Compose project/volumes/bind mounts.
    project = 'catppuccindock-e2e-'+secrets.token_hex(6)
    env = {
        **os.environ,
        'DOCK_DISABLED_MODULES': '', 'PASSKEY_ORIGIN': '',
        'POSTGRES_DB': 'browser_test', 'POSTGRES_USER': 'browser_test',
        'POSTGRES_PASSWORD': secrets.token_hex(32),
        'ADMIN_SETUP_CODE': secrets.token_hex(32),
        'AUTH_ENCRYPTION_KEY': base64.urlsafe_b64encode(secrets.token_bytes(32)).decode(),
        'GARAGE_RPC_SECRET': secrets.token_hex(32),
        'REHEARSAL_PASSWORD': secrets.token_hex(24), 'ARCHIVE_RPC': secrets.token_hex(32),
        'ARCHIVE_ID': 'GK'+secrets.token_hex(12), 'ARCHIVE_SECRET': secrets.token_hex(32),
        'COOKIE_SECURE': 'false', 'MEDIA_STORAGE_BACKEND': 's3',
        'S3_ENDPOINT_URL': 'http://garage:3900', 'S3_REGION': 'garage',
        'S3_ACCESS_KEY_ID': 'GK'+secrets.token_hex(12),
        'S3_SECRET_ACCESS_KEY': secrets.token_hex(32),
        'S3_BUCKET': 'browser-test', 'S3_KEY_PREFIX': 'browser-test',
        'PORTAL_PORT': f'127.0.0.1:{port}',
        'E2E_BASE_URL': f'http://127.0.0.1:{port}',
        'E2E_USERNAME': 'browser-owner', 'E2E_PASSWORD': secrets.token_urlsafe(24),
    }
    env['E2E_SETUP_CODE'] = env['ADMIN_SETUP_CODE']
    env.pop('DOCK_TEST_STORAGE', None)
    compose = [
        'docker', 'compose', '--env-file', '/dev/null', '-p', project,
        '-f', 'docker-compose.yml', '-f', 'deploy/compose/compose.e2e.yml',
    ]
    if recovery:
        compose += ['-f', 'deploy/compose/compose.recovery.yml']
    return project, env, compose


def run_suite(args, suite, selected):
    project, env, compose = stack_config(args.port)
    artifacts = ROOT/'frontend/test-results'/suite
    artifacts.mkdir(parents=True, exist_ok=True)
    status = 1
    try:
        print(f'Starting isolated browser test project {project}', flush=True)
        build = ['--no-build', '--pull', 'never'] if args.reuse_images else ['--build']
        subprocess.run(compose+['up', *build, '-d', '--wait', '--wait-timeout', '240'], cwd=ROOT, env=env, check=True)
        for attempt in range(30):
            try:
                with urlopen(env['E2E_BASE_URL']+'/api/health', timeout=3) as response:
                    if response.status == 200:
                        break
            except (OSError, URLError):
                if attempt == 29:
                    raise RuntimeError('Test frontend did not become ready.') from None
                time.sleep(1)

        command = ['npm', '--prefix', 'frontend', 'run', 'test:e2e']
        if args.browser_image:
            # Browser receives only fixture login details, never S3/database credentials.
            command = ['docker', 'run', '--rm', '--network', 'host', '--ipc=host',
                       '--user', f'{os.getuid()}:{os.getgid()}',
                       '-v', f'{ROOT / "frontend"}:/work:ro',
                       '-v', f'{artifacts}:/artifacts', '-w', '/work']
            for key in ('E2E_BASE_URL', 'E2E_USERNAME', 'E2E_PASSWORD', 'E2E_SETUP_CODE', 'CI', 'DOCK_SOAK'):
                if key in env:
                    command += ['-e', key]
            command += [args.browser_image, './node_modules/.bin/playwright', 'test', '--output=/artifacts/results']
        if not args.browser_image:
            command.extend(['--', '--output='+str(artifacts/'results')])
        if args.grep:
            command.extend(['--grep', args.grep])
        command.extend(selected)
        status = subprocess.run(command, cwd=ROOT, env=env, check=False).returncode
    except (subprocess.CalledProcessError, OSError, RuntimeError) as error:
        raise StackFailure(f'Browser test stack failed: {type(error).__name__}') from error
    finally:
        if status:
            # Generated fixture credentials are not written into the repository.
            # Omit logs entirely: auth logs can contain account/session information.
            result = subprocess.run(compose+['ps', '--all'], cwd=ROOT, env=env, capture_output=True, text=True, check=False)
            (artifacts/'stack-status.txt').write_text(result.stdout+result.stderr)
        print(f'Removing disposable project {project} and its test volumes', flush=True)
        cleanup = subprocess.run(compose+['down', '--volumes', '--remove-orphans'], cwd=ROOT, env=env, check=False)
        if cleanup.returncode:
            raise StackFailure(f'Test stack cleanup failed. Check only project {project}.')
    return status


def terminate(signum, _frame):
    # Unwind run_suite so cancellation also removes this run's temporary volumes.
    signal.signal(signum, signal.SIG_DFL)
    raise SystemExit(128 + signum)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, terminate)
    sys.exit(run())
