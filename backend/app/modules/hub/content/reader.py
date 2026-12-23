"""Bounded, one-shot document reader and restore drill. No inherited credentials."""

import base64
import io
import json
import os
import posixpath
import resource
import subprocess
import sys
from time import monotonic
from urllib.parse import unquote
from zipfile import ZipFile


def drill(raw):
    from cryptography.fernet import Fernet

    from time import monotonic
    pg=os.environ.get("POSTGRES_HOST")=="rehearsal"
    if not pg:
        os.environ["DATABASE_URL"]="sqlite://"
    os.environ.update(
        MEDIA_STORAGE_BACKEND="s3" if pg else "database",
        AUTH_ENCRYPTION_KEY=Fernet.generate_key().decode(),
    )
    from app.db.models import AppDocument, Bookmark, TodayTask, User, WidgetInstance
    from app.db.session import Base, SessionLocal, engine
    from app.schemas.backups import ImportApply
    from app.services import backups
    from app.services.media import storage

    if pg:
        if engine.url.host!="rehearsal" or not engine.url.database.startswith("check_") or not os.environ["S3_KEY_PREFIX"].startswith("rehearsals/"):
            raise ValueError()
    elif storage.backend()!="database" or engine.url.database:
        raise ValueError()
    start=monotonic()
    Base.metadata.create_all(engine)
    source = json.loads(raw)
    doc = backups.open_document(source["document"], source["password"])
    bundle=(doc.get("workspace") or {}).get("bundle") or {}
    with SessionLocal.begin() as db:
        user = User(role="admin", username="rehearsal")
        db.add(user)
        db.flush()
        preview = backups.stage(db, user, "backup", doc)
        params = ImportApply(
            preview_id=preview,
            apply_apps=bool(doc.get("workspace")),
            sections=["apps", "flows", "files"]+(["personal"] if bundle.get("personal") else [])
            if (doc.get("workspace") or {}).get("bundle")
            else [],
            apply_settings=bool(doc.get("settings")),
        )
        result = backups.apply(db, user, params, "backup")
    from app.db.models import BackgroundImage, UploadedIcon, DockRecord
    from app.core.security import cipher
    with SessionLocal() as db:
        missing=[]
        count=0
        for model in (BackgroundImage,UploadedIcon):
            for row in db.query(model):
                if storage.read(row):
                    count+=1
        for item in bundle.get("files",[]):
            row=db.get(DockRecord,(user.id,"file:"+item["id"]))
            if not row or cipher().decrypt(row.secret.encode())!=backups.decode(item["content"]):
                missing.append(item["name"])
        return {
            "restoreSeconds":round(monotonic()-start,2),"media":count,"missing":missing,"files":len(bundle.get("files",[])),
            **result,
            "extended": bool(params.sections),
            **{
                n: db.query(t).count()
                for n, t in (
                    ("apps", AppDocument),
                    ("tasks", TodayTask),
                    ("widgets", WidgetInstance),
                    ("bookmarks", Bookmark),
                )
            },
        }


def epub(raw):
    from defusedxml.ElementTree import fromstring

    with ZipFile(io.BytesIO(raw)) as z:
        if (
            len(z.infolist()) > 3000
            or sum(i.file_size for i in z.infolist()) > 45000000
        ):
            raise ValueError()
        pkg = (
            fromstring(z.read("META-INF/container.xml"))
            .find(".//{*}rootfile")
            .attrib["full-path"]
        )
        package = fromstring(z.read(pkg))
        paths = {
            x.attrib["id"]: x.attrib["href"] for x in package.findall(".//{*}item")
        }
        out = []
        left = 800000
        for ref in package.findall(".//{*}itemref")[:256]:
            path = posixpath.normpath(
                posixpath.join(
                    posixpath.dirname(pkg), unquote(paths[ref.attrib["idref"]])
                )
            )
            node = fromstring(z.read(path)).find(".//{*}body")
            if node is None:
                continue
            text = "\n".join(s.strip() for s in node.itertext() if s.strip())[:left]
            if text:
                out.append(text)
            left -= len(text)
            if not left:
                break
        if not out:
            raise ValueError()
        return {"chapters": out}


def pdf(raw, starts=None):
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(io.BytesIO(raw))
    n = len(reader.pages)
    if not 0 < n <= 250:
        raise ValueError("page limit")
    if starts is None:
        left, chapters = 800000, []
        for page in reader.pages:
            text = (page.extract_text() or "")[:left] if left else ""
            chapters.append(text)
            left -= len(text)
        return dict(chapters=chapters, truncated=left <= 0)
    indices = [int(v) - 1 for v in starts.split(",")]
    if (
        len(indices) > 30
        or sorted(set(indices)) != indices
        or indices[0] != 0
        or indices[-1] >= n
    ):
        raise ValueError("invalid ranges")
    chunks, total = [], 0
    for begin, end in zip(indices, indices[1:] + [n]):
        writer = PdfWriter()
        for i in range(begin, end):
            writer.add_page(reader.pages[i])
        buf = io.BytesIO()
        writer.write(buf)
        total += buf.tell()
        if total > 32 * 1024**2:
            raise ValueError("output limit")
        chunks.append(base64.b64encode(buf.getvalue()).decode("ascii"))
    return dict(chunks=chunks)


def recognition_score(rows):
    # Confidence is per token. Weight by text length so a single split word
    # does not outweigh an entire line of reliably recognized text.
    total = count = 0
    for row in rows[1:]:
        columns = row.split("\t", 11)
        if len(columns) == 12 and columns[0] == "5":
            size = len(columns[11].strip())
            count += size
            total += size * float(columns[10])
    return total / max(1, count), count


def recognize(data):
    deadline = monotonic() + 25

    def read(language, options=()):
        return subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", language, *options,
             "-c", "tessedit_create_tsv=1"],
            input=data, capture_output=True, check=True, timeout=max(.1, deadline - monotonic()),
        ).stdout.decode().splitlines()

    primary = read("kor+eng")
    confidence, length = recognition_score(primary)
    if confidence >= 82 or deadline - monotonic() < 1:
        return primary
    try:
        if not length:
            # Sparse receipts sometimes yield no text with automatic layout.
            primary = read("kor", ("--psm", "6"))
            confidence, length = recognition_score(primary)
            if confidence >= 82 or deadline - monotonic() < 1:
                return primary
            candidate = read("eng+kor", ("--psm", "6"))
        else:
            candidate = read("eng+kor")
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return primary
    score, size = recognition_score(candidate)
    if size and size >= length * .8 and score > confidence:
        return candidate
    return primary


def join_syllables(mask, previous, current):
    # Tesseract can emit one word per Korean syllable. Measure blank columns
    # in the original image because adjacent bounding boxes can overlap.
    x, y, width, height = previous
    left, top, _, h = current
    size = max(1, min(height, h))
    if left <= x or left > x + width + size or size > 256:
        return False
    start = max(x + size // 3, left - size)
    end = min(mask.width, left + size // 2)
    upper, lower = max(y, top), min(y + height, top + h)
    if start >= end or upper >= lower:
        return False
    columns, _ = mask.crop((start, upper, end, lower)).getprojection()
    blank = bytes(max(3, round(size * .4)))
    return blank not in bytes(columns)


def ocr(raw, page):
    from PIL import Image

    if raw.startswith(b"%PDF"):
        raw = subprocess.run(
            [
                "pdftoppm",
                "-scale-to",
                "1950",
                "-f",
                page,
                "-l",
                page,
                "-singlefile",
                "-png",
                "-",
            ],
            input=raw,
            capture_output=True,
            check=True,
            timeout=8,
        ).stdout
    with Image.open(io.BytesIO(raw), formats=["JPEG", "PNG", "WEBP"]) as image:
        if image.width * image.height > 18000000:
            raise ValueError()
        image.thumbnail((2600, 2600))
        data = io.BytesIO()
        width, height = image.size
        image.convert("RGB").save(data, "PNG")
        mask = image.convert("L").point(lambda pixel: 255 if pixel < 160 else 0)
        thumb = io.BytesIO()
        image.thumbnail((1100, 1100))
        image.convert("RGB").save(thumb, "JPEG", quality=85)
    rows = recognize(data.getvalue())
    words, text, last, previous = [], "", None, None
    for row in rows[1:]:
        cols = row.split("\t", 11)
        if len(cols) != 12 or not cols[11].strip() or cols[0] != "5":
            continue
        left, top, w, h = map(int, cols[6:10])
        line = cols[2:5]
        box = left, top, w, h
        if last:
            if line != last:
                text += "\n"
            elif not ("가" <= text[-1] <= "힣" and "가" <= cols[11][0] <= "힣"
                      and join_syllables(mask, previous, box)):
                text += " "
        previous = box
        start = len(text)
        text += cols[11]
        last = line
        words.append(
            [
                start,
                len(text),
                round(left / width, 5),
                round(top / height, 5),
                round(w / width, 5),
                round(h / height, 5),
            ]
        )
        if len(text) >= 100000 or len(words) >= 12000:
            break
    return dict(
        text=text,
        words=words,
        preview=base64.b64encode(thumb.getvalue()).decode("ascii"),
    )


if __name__ == "__main__":
    resource.setrlimit(resource.RLIMIT_AS, (1024 * 1024**2,) * 2)
    resource.setrlimit(resource.RLIMIT_CPU, (32, 32))
    mode, page, *extra = sys.argv[1:]
    raw = sys.stdin.buffer.read()
    result = (
        drill(raw)
        if mode == "restore"
        else epub(raw)
        if mode == "epub"
        else pdf(raw, extra[0] if mode == "split" else None)
        if mode in ("pages", "split")
        else ocr(raw, page)
    )
    print(json.dumps(result, ensure_ascii=False))
