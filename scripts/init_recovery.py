"""Create independent recovery service credentials without touching the portal's .env."""

import os
from pathlib import Path
import secrets
import sys

target = Path(sys.argv[1] if len(sys.argv) > 1 else ".env.recovery")
with os.fdopen(os.open(target, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600), "w") as f:
    f.write("REHEARSAL_PASSWORD=" + secrets.token_hex(24) + "\n")
    f.write("ARCHIVE_RPC=" + secrets.token_hex(32) + "\n")
    f.write("ARCHIVE_ID=GK" + secrets.token_hex(12) + "\n")
    f.write("ARCHIVE_SECRET=" + secrets.token_hex(32) + "\n")
