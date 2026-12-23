FROM python:3.15-alpine3.24 AS base
RUN apk --no-cache upgrade && apk add --no-cache 'brotli-libs>=1.2.1-r0' \
    cairo libjpeg-turbo zlib freetype libwebp libwebpdemux libwebpmux

# Backport only the upstream C change from python-pillow/Pillow@f1d7ae17507a9131ee5f7599dd045a6ef4d40e08.
FROM base AS dependencies
WORKDIR /build
RUN apk add --no-cache build-base patch curl jpeg-dev zlib-dev freetype-dev libwebp-dev \
    && python -m venv /venv
COPY pillow-build.txt requirements.txt install-dependencies.sh ./
COPY patches/pillow-13.0.0-imagemath.patch patches/
RUN PATH="/venv/bin:$PATH" PIP_NO_CACHE_DIR=1 sh install-dependencies.sh

FROM base AS runtime
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/venv/bin:${PATH}" \
    HOME=/tmp

RUN apk add --no-cache ffmpeg poppler-utils tesseract-ocr tesseract-ocr-data-eng \
       tesseract-ocr-data-kor tesseract-ocr-data-osd \
    && tesseract --list-langs | grep -qx kor && tesseract --list-langs | grep -qx eng \
    && ffmpeg -version >/dev/null \
    && addgroup -S -g 10001 catppuccindock \
    && adduser -S -D -H -u 10001 -G catppuccindock catppuccindock \
    && mkdir -p /var/log/catppuccindock \
    && chown 10001:10001 /var/log/catppuccindock && chmod 750 /var/log/catppuccindock
COPY --from=dependencies /venv /venv
# The runtime does not install packages. Remove both installers and their
# vendored libraries after the build stage has verified the locked wheels.
RUN /venv/bin/python -m pip uninstall -y pip \
    && /usr/local/bin/python -m pip uninstall -y pip
COPY --chmod=644 requirements.txt .
COPY --chmod=644 patches/pillow-13.0.0-imagemath.patch /usr/local/share/doc/dock/

# Normalize directories separately so non-root imports work with different
# BuildKit versions and with sources extracted under umask 077.
COPY app/ ./app/
RUN find app -type d -exec chmod 755 {} + && find app -type f -exec chmod 644 {} +
EXPOSE 8000
USER 10001:10001
RUN cd "$(python -c 'import sysconfig; print(sysconfig.get_path("platlib"))')" && sha256sum -c /venv/imagemath.sha256 \
    && python -c "import importlib.util; assert importlib.util.find_spec('pip') is None" \
    && python -c "import psycopg, cairosvg; from PIL import _imagingmath" \
    && cd /app && python -c "from app.modules.hub.content.reader import recognize"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM runtime AS test
COPY --chmod=755 tests ./tests
ENV DATABASE_URL=sqlite:////tmp/catppuccindock-test.db
CMD ["python", "-m", "unittest", "discover", "-s", "tests", "-v"]

FROM runtime AS production
