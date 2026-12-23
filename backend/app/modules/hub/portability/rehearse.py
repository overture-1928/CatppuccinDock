"""An isolated instance and bucket, accessible only via the recovery network."""

from contextlib import contextmanager
import os
import secrets
import time

from fastapi import HTTPException
from app.services.media import storage

BUCKET = "dock-archive"
ENDPOINT = "http://archive:3900"


def enabled():
    return all(
        os.environ.get(k)
        for k in ("REHEARSAL_PASSWORD", "ARCHIVE_ID", "ARCHIVE_SECRET")
    )


def archive():
    if not enabled():
        raise HTTPException(503, "복구 저장소가 연결되지 않았습니다.")
    return storage._client(
        ENDPOINT,
        "garage",
        os.environ["ARCHIVE_ID"],
        os.environ["ARCHIVE_SECRET"],
        BUCKET,
    )


def listed(client, prefix):
    return {
        row["Key"]: row["Size"]
        for page in client.get_paginator("list_objects_v2").paginate(
            Bucket=BUCKET, Prefix=prefix
        )
        for row in page.get("Contents", [])
    }


@contextmanager
def isolated():
    from psycopg import connect, sql

    client = archive()
    prefix = "rehearsals/" + secrets.token_hex(20) + "/"
    name = "check_" + secrets.token_hex(12)
    started = time.monotonic()
    report = {}
    with connect(
        host="rehearsal",
        dbname="rehearsal",
        user="rehearsal",
        password=os.environ["REHEARSAL_PASSWORD"],
        autocommit=True,
        connect_timeout=4,
    ) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            # Write and verify an object even for backups with no embedded media.
            marker = secrets.token_bytes(32)
            client.put_object(Bucket=BUCKET, Key=prefix + "probe", Body=marker)
            if (
                client.get_object(Bucket=BUCKET, Key=prefix + "probe")["Body"].read()
                != marker
            ):
                raise HTTPException(503, "객체 무결성 검사가 실패했습니다.")
            yield (
                dict(
                    POSTGRES_HOST="rehearsal",
                    POSTGRES_USER="rehearsal",
                    POSTGRES_PASSWORD=os.environ["REHEARSAL_PASSWORD"],
                    POSTGRES_DB=name,
                    S3_ENDPOINT_URL=ENDPOINT,
                    S3_REGION="garage",
                    S3_BUCKET=BUCKET,
                    S3_KEY_PREFIX=prefix.rstrip("/"),
                    S3_ACCESS_KEY_ID=os.environ["ARCHIVE_ID"],
                    S3_SECRET_ACCESS_KEY=os.environ["ARCHIVE_SECRET"],
                ),
                report,
            )
        finally:
            try:
                admin.execute(
                    sql.SQL("DROP DATABASE {} WITH (FORCE)").format(
                        sql.Identifier(name)
                    )
                )
            finally:
                for k in listed(client, prefix):
                    client.delete_object(Bucket=BUCKET, Key=k)
            if listed(client, prefix):
                raise HTTPException(503, "복구 시험용 객체 정리를 확인하세요.")
            report.update(cleaned=True, elapsed=round(time.monotonic() - started, 2))
