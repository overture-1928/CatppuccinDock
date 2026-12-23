#!/bin/sh
# Reproduce the Linux widget snapshots without relying on host font fallback.
set -eu
dest=${1:?Provide a temporary font directory}
mkdir -p "$dest"
cd "$dest"
fetch_font() {
    package=$1
    checksum=$2
    archive=${package##*/}
    curl -fsSL --retry 3 --max-time 120 -o "$archive" "https://deb.debian.org/debian/pool/main/f/$package"
    printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c -
    dpkg-deb -x "$archive" .
}
fetch_font fonts-liberation/fonts-liberation_2.1.5-3_all.deb \
    3d5c47480067b9615f6bf9b0eda6eefcab9d837af609827015445e8e759b5b8c
fetch_font fonts-noto-cjk/fonts-noto-cjk_20240730+repack1-1_all.deb \
    f5dc28a754e17327d99f0a612134d92c8dd6187314ae967cb77f25df60860139
cat > fonts.conf <<'EOF'
<fontconfig>
  <dir prefix="relative">usr/share/fonts</dir>
  <cachedir prefix="xdg">fontconfig</cachedir>
  <alias><family>Arial</family><prefer><family>Liberation Sans</family></prefer></alias>
</fontconfig>
EOF
