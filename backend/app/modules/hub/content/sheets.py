"""Exchange a bounded rectangular dataset. Never evaluate formulas or external links."""

import csv
import io
import re
from typing import Literal
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED
from defusedxml.ElementTree import fromstring
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool
from pydantic import Field
from app.api.dependencies import require_mutation_header, require_user
from ..schemas import Strict

router = APIRouter(
    prefix="/api/hub/sheets",
    dependencies=[Depends(require_user), Depends(require_mutation_header)],
)


def sheet(data):
    def xml(z, name):
        info = z.getinfo("xl/" + name + ".xml")
        if info.file_size > 8 * 1024**2:
            raise ValueError()
        return fromstring(z.read(info), forbid_dtd=True)

    def content(cell):
        return "".join(t.text or "" for t in cell.iter() if t.tag.endswith("}t"))

    if not data.startswith(b"PK"):
        yield from csv.reader(io.StringIO(data.decode("utf-8-sig")))
        return
    with ZipFile(io.BytesIO(data)) as z:
        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            strings = [content(item) for item in xml(z, "sharedStrings")]
        for row in xml(z, "worksheets/sheet1").findall(".//{*}sheetData/{*}row"):
            cells = []
            for c in row.findall("{*}c"):
                column = c.get("r", "")[0:1]
                if column and (
                    not re.fullmatch("[A-P][0-9]+", c.get("r"))
                    or ord(column) - 65 < len(cells)
                ):
                    raise ValueError()
                if column:
                    cells += [""] * (ord(column) - 65 - len(cells))
                value = c.findtext("{*}v", "")
                if c.get("t") == "s":
                    value = strings[int(value)]
                elif c.get("t") == "inlineStr":
                    value = content(c)
                cells.append(value or "")
            if cells:
                yield cells


def parse(raw):
    out = []
    total = 0
    try:
        for row in sheet(raw):
            if not row:
                continue
            total += sum(len(c.encode()) for c in row)
            if (
                len(row) > 16
                or len(out) >= 1001
                or any(len(c) > 4000 for c in row)
                or total > 4000000
            ):
                raise ValueError()
            out.append(row)
        if not out:
            raise ValueError()
        return out
    except Exception as exc:
        raise HTTPException(
            422,
            "UTF-8 CSV 또는 XLSX 첫 시트를 확인하세요. 헤더와 최대 16열, 1,000행을 지원합니다.",
        ) from exc


@router.post("/read")
async def read(request: Request):
    data = bytearray()
    async for part in request.stream():
        if len(data) + len(part) > 6 * 1024**2:
            raise HTTPException(413, "6 MiB까지 지원합니다.")
        data.extend(part)
    return await run_in_threadpool(parse, bytes(data))


class Grid(Strict):
    data: list[list[str]] = Field(min_length=1, max_length=1001)


@router.post("/{fmt}")
def export(fmt: Literal["csv", "xlsx"], g: Grid):
    if (
        any(len(row) > 16 for row in g.data)
        or sum(len(v) for r in g.data for v in r) > 4000000
    ):
        raise HTTPException(413, "표가 너무 큽니다.")
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
        for row in g.data:
            writer.writerow(
                [
                    "'" + v
                    if re.match(r"^\s*[=+@-]", v)
                    and not re.fullmatch(r"-\d+(\.\d+)?", v)
                    else v
                    for v in row
                ]
            )
        data = buf.getvalue().encode("utf-8-sig")
    else:
        f = io.BytesIO()
        ns = "http://schemas.openxmlformats.org/"
        rel = ns + "officeDocument/2006/relationships"
        main = ns + "spreadsheetml/2006/main"

        def relationships(kind, file):
            return f'<Relationships xmlns="{ns}package/2006/relationships"><Relationship Id="rId1" Type="{rel}/{kind}" Target="{file}"/></Relationships>'

        with ZipFile(f, "w", ZIP_DEFLATED) as z:
            z.writestr(
                "[Content_Types].xml",
                f'<Types xmlns="{ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
            )
            z.writestr(
                "_rels/.rels", relationships("officeDocument", "xl/workbook.xml")
            )
            z.writestr(
                "xl/workbook.xml",
                f'<workbook xmlns="{main}" xmlns:r="{rel}"><sheets><sheet name="Records" sheetId="1" r:id="rId1"/></sheets></workbook>',
            )
            z.writestr(
                "xl/_rels/workbook.xml.rels",
                relationships("worksheet", "worksheets/sheet1.xml"),
            )
            rows = []
            for i, row in enumerate(g.data, 1):
                cells = "".join(
                    f'<c r="{chr(65 + j)}{i}" t="inlineStr"><is><t xml:space="preserve">{escape(v)}</t></is></c>'
                    for j, v in enumerate(row)
                )
                rows.append(f'<row r="{i}">{cells}</row>')
            z.writestr(
                "xl/worksheets/sheet1.xml",
                f'<worksheet xmlns="{main}"><sheetData>{"".join(rows)}</sheetData></worksheet>',
            )
        data = f.getvalue()
    return Response(
        data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="records.{fmt}"',
            "Cache-Control": "no-store",
        },
    )
