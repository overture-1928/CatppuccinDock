#!/bin/sh
# Use the same verified Pillow backport for a local venv and the Docker image.
# Remove the backport when the lock contains an upstream release with the fix.
set -eu
cd "$(dirname "$0")"
root=$(pwd)
case "$#" in
    0)
        venv=$(python -c 'import sys
if sys.prefix == sys.base_prefix:
    sys.exit("Activate a virtual environment before installing dependencies.")
print(sys.prefix)')
        ;;
    1) [ "$1" = --verify-pillow-source ] || exit 2 ;;
    *) exit 2 ;;
esac
archive=cdcd1ba258178f7356d74170c9a81ba4eab6a5d55748bc402a5a2a6fe6be3510
patched=d697d3af7939a965bd9d1d8778b4e5a65d9393cbaa9b74f8146e1f6a3de7d1dc
grep -q '^pillow==13\.0\.0 ' requirements.txt
grep -Fq "sha256:$archive" requirements.txt

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(
    cd "$work"
    curl -fsSL --retry 3 --max-time 180 -o source.tar.gz https://files.pythonhosted.org/packages/ce/a4/9cc30690a394a8305e8be4c9036aa16d0dfddadd09079860b582f562496d/pillow-13.0.0.tar.gz
    echo "$archive  source.tar.gz" | sha256sum -c -
    tar xzf source.tar.gz
    cd pillow-13.0.0
    patch -p1 --fuzz=0 < "$root/patches/pillow-13.0.0-imagemath.patch"
    echo "$patched  src/_imagingmath.c" | sha256sum -c -
)
if [ "$#" -eq 1 ]; then
    exit 0
fi

export PIP_DISABLE_PIP_VERSION_CHECK=1
python="$venv/bin/python"
"$python" -m venv "$work/build"
builder="$work/build/bin/python"
"$builder" -m pip install --require-hashes --only-binary=:all: -r pillow-build.txt
(
    cd "$work/pillow-13.0.0"
    MAX_CONCURRENCY=2 "$builder" -m pip wheel --no-index --no-build-isolation --no-deps --wheel-dir="$work" .
)

# Replace even a same-version PyPI wheel left in an existing development venv.
"$python" -m pip install --no-index --no-deps --force-reinstall "$work"/pillow-13.0.0-*.whl
site=$("$python" -c 'import sysconfig; print(sysconfig.get_path("platlib"))')
(cd "$site" && sha256sum PIL/_imagingmath.*.so) > "$work/imagemath.sha256"
"$python" -m pip install --only-binary=:all: --require-hashes -r requirements.txt
"$python" -m pip check
(cd "$site" && sha256sum -c "$work/imagemath.sha256")
# The isolated restore reader starts without the caller's library search path.
env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp "$python" -c 'from PIL import Image'
"$python" -c 'from PIL import _imagingmath, features
try:
    from cairosvg.surface import PNGSurface
except OSError as exc:
    raise SystemExit("SVG icons need the Cairo runtime (libcairo2 on Debian).") from exc
for feature in ("webp", "jpg", "zlib", "freetype2"):
    if not features.check(feature):
        raise SystemExit("Missing Pillow feature: " + feature)'
cp "$work/imagemath.sha256" "$venv/imagemath.sha256"
