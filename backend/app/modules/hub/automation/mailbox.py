"""Operations over the configured endpoint. MIME stays inert and files are never overwritten."""

import base64, json, re, smtplib
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import parseaddr
from urllib.parse import quote
from fastapi import HTTPException
from app.modules.sources.extended import inbox
from app.modules.sources.network import s3
from app.modules.sources.additional import basic
from app.services.monitoring import safe_addresses, secure_tls_context
from ..integrations.connector import require
from ..portability.exchange import valid_url

limit = 4 * 1024**2
flags = {"중요": r"\Flagged", "처리 완료": r"\Answered", "읽음": r"\Seen"}


def fetch(c, account, p):
    with inbox(c, limit + 65536) as box:
        box.login(account, c.secret)
        writable = p.action == "classify"
        ok, num = box.select("INBOX", readonly=not writable)
        require(ok == "OK")
        epoch = box.response("UIDVALIDITY")[1][0].decode()
        if not p.item:
            if not int(num[0]):
                return []
            ok, parts = box.fetch(
                f"{max(1, int(num[0]) - 39)}:{int(num[0])}",
                "(UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)]<0.8192>)",
            )
            require(ok == "OK")
            items = []
            for part in parts:
                if not isinstance(part, tuple):
                    continue
                meta = part[0].decode()
                uid = re.search(r"\bUID (\d+)", meta)
                if not uid:
                    continue
                msg = BytesParser(policy=policy.default).parsebytes(
                    part[1], headersonly=True
                )
                items.append(
                    dict(
                        id=epoch + "-" + uid[1],
                        name=str(msg.get("Subject", "제목 없음"))[:200],
                        sender=str(msg.get("From", ""))[:240],
                        date=str(msg.get("Date", ""))[:80],
                        flags=[k for k, v in flags.items() if v in meta],
                    )
                )
            return items[::-1]
        require(
            re.fullmatch(r"[0-9]{1,12}-[0-9]{1,12}", p.item)
            and p.item.split("-")[0] == epoch
        )
        uid = p.item.split("-")[1]
        if writable:
            require(p.question in flags)
            ok, _ = box.uid(
                "STORE",
                uid,
                ("+" if p.flag else "-") + "FLAGS.SILENT",
                "(" + flags[p.question] + ")",
            )
            require(ok == "OK")
            return {"ok": True}
        ok, parts = box.uid("FETCH", uid, f"(BODY.PEEK[]<0.{limit + 1}>)")
        require(ok == "OK" and parts and isinstance(parts[0], tuple))
        if len(parts[0][1]) > limit:
            raise HTTPException(413, "4 MiB 이하의 메일만 열 수 있습니다.")
        return BytesParser(policy=policy.default).parsebytes(parts[0][1])


def recipient(msg):
    return parseaddr(str(msg.get("Reply-To") or msg.get("From") or ""))[1]


def read(c, account, p):
    msg = fetch(c, account, p)
    if not p.item:
        require(p.action == "inbox")
        return dict(items=msg)
    attachments = [
        v
        for v in msg.walk()
        if not v.is_multipart() and (v.get_filename() or v.is_attachment())
    ][:40]
    if p.action == "mailfile":
        require(p.at < len(attachments))
        return attachments[p.at].get_payload(decode=True) or b""
    plain = msg.get_body(preferencelist=("plain", "html"))
    text = plain.get_content(errors="replace") if plain else ""
    return dict(
        title=str(msg.get("Subject", ""))[:160],
        to=recipient(msg),
        text=text[:80000],
        files=[str(x.get_filename() or "attachment")[:140] for x in attachments],
    )


def send(c, account, p):
    msg = fetch(c, account, p)
    to = recipient(msg)
    require(
        p.question == to
        and p.context.strip()
        and all(
            re.fullmatch(r"[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+", v) for v in [to, account]
        )
    )
    mail = EmailMessage()
    mail["From"] = account
    mail["To"] = to
    mail["Subject"] = "Re: " + " ".join(str(msg.get("Subject", "")).split())[:160]
    mid = msg.get("Message-ID", "")
    if re.fullmatch(r"<[^<>\s]{1,240}>", mid):
        mail["In-Reply-To"] = mid
    mail.set_content(p.context)

    class Relay(smtplib.SMTP_SSL):
        def _get_socket(self, host, port, timeout):
            sock = c.connect(safe_addresses(host, 465, c.private), 465)
            try:
                return secure_tls_context().wrap_socket(sock, server_hostname=host)
            except Exception:
                sock.close()
                raise

    with Relay(c.url.hostname, 465, timeout=8, local_hostname="localhost") as server:
        server.login(account, c.secret)
        server.send_message(mail, from_addr=account, to_addrs=[to])
    return {"ok": True}


def update(c, k, conf, p):
    scope = conf.get("scope", "")
    if k == "imap" and p.item:
        if p.action == "classify":
            return fetch(c, scope, p)
        if p.action == "reply":
            return send(c, scope, p)
    if k == "karakeep" and p.action == "publishlink":
        data = {"type": "link", "url": valid_url(p.item), "title": p.question[:140]}
        c.exchange(
            "/api/v1/bookmarks",
            body=json.dumps(data).encode(),
            auth="Bearer " + c.secret,
            headers={"Content-Type": "application/json"},
        )
        return {"ok": True}
    require(k in ("minio", "webdav") and p.action in ("mkdir", "upload"))
    path = p.item
    require(
        path
        and not any(x in ("", ".", "..") for x in path.split("/"))
        and not re.search(r"[\\%\x00-\x1f]", path)
        and ".." not in p.bucket
    )
    folder = p.action == "mkdir"
    try:
        data = base64.b64decode(p.payload, validate=True) if not folder else b""
    except ValueError:
        raise HTTPException(422, "파일 인코딩 오류") from None
    require(len(data) <= 1024**2)
    if k == "minio":
        require(p.bucket)
        s3(c, scope, p.bucket, path + ("/" if folder else ""), upload=data)
    else:
        c.exchange(
            "/" + quote(path, safe="/"),
            method="MKCOL" if folder else "PUT",
            auth=basic(scope, c.secret),
            headers={"If-None-Match": "*"},
            body=data,
            mode="bytes",
            cap=8192,
        )
    return {"ok": True}
