#!/usr/bin/env python3
"""Audit the full lock, distinguishing the verified ImageMath backport from PyPI wheels."""
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ADVISORY = "CVE-2026-137940"


def check(report, status):
    dependencies = report["dependencies"]
    if status not in (0, 1) or not dependencies:
        raise ValueError("Incomplete dependency audit")
    findings = []
    for dep in dependencies:
        if "skip_reason" in dep:
            raise ValueError("Skipped dependency: " + dep["name"])
        for finding in dep["vulns"]:
            print(dep["name"], dep["version"], finding["id"], "fixes", finding["fix_versions"], flush=True)
            findings.append((dep["name"].lower(), dep["version"], finding["id"], finding["fix_versions"]))
    if status != int(bool(findings)):
        raise ValueError("Inconsistent pip-audit exit status")
    if not findings:
        return 0
    # Fail on every other finding and as soon as an upstream release has a fix.
    if findings != [("pillow", "13.0.0", ADVISORY, [])]:
        return 1
    subprocess.run(["sh", "backend/install-dependencies.sh", "--verify-pillow-source"], cwd=ROOT, check=True)
    print(ADVISORY, "verified in the patched source used by the installer. The PyPI wheel remains affected.")
    return 0


def main():
    result = subprocess.run(
        [sys.executable, "-m", "pip_audit", "--strict", "--require-hashes", "--format=json",
         "-r", "backend/requirements.txt"], cwd=ROOT, stdout=subprocess.PIPE, check=False,
    )
    return check(json.loads(result.stdout), result.returncode)


if __name__ == "__main__":
    sys.exit(main())
