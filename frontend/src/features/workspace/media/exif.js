// Inspect only the JPEG APP1 block, in the browser. Never decode or modify the photo.
export function metadata(buffer, location = false) {
  const bytes = new DataView(buffer);
  if (bytes.byteLength < 12 || bytes.getUint16(0) !== 0xffd8) return {};
  for (let p = 2; p + 10 <= bytes.byteLength;) {
    const marker = bytes.getUint16(p),
      len = bytes.getUint16(p + 2);
    if (marker === 0xffda || len < 2 || p + len + 2 > bytes.byteLength) break;
    if (
      marker === 0xffe1 &&
      len >= 16 &&
      bytes.getUint32(p + 4) === 0x45786966 &&
      bytes.getUint16(p + 8) === 0
    ) {
      try {
        return extract(new DataView(buffer, p + 10, len - 8), location);
      } catch {
        return {};
      }
    }
    p += len + 2;
  }
  return {};
}
function extract(data, location) {
  const little = data.getUint16(0) === 0x4949;
  if (!little && data.getUint16(0) !== 0x4d4d) return {};
  const u16 = (i) => data.getUint16(i, little),
    u32 = (i) => data.getUint32(i, little);
  if (u16(2) !== 42) return {};
  function fields(offset) {
    const values = new Map();
    if (!offset) return values;
    const count = u16(offset);
    if (count > 512 || offset + count * 12 + 2 > data.byteLength) return values;
    for (let n = 0; n < count; n++) {
      const at = offset + 2 + n * 12;
      values.set(u16(at), at);
    }
    return values;
  }
  const header = fields(u32(4));
  function readString(at) {
    if (!at || u16(at + 2) !== 2) return "";
    const size = u32(at + 4);
    if (!size || size > 24) return "";
    const ptr = size > 4 ? u32(at + 8) : at + 8;
    if (ptr + size > data.byteLength) return "";
    return new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset + ptr, size)).split("\0")[0];
  }
  const nested = (tag) => fields(header.has(tag) ? u32(header.get(tag) + 8) : 0);
  const exif = nested(0x8769);
  const date = readString(exif.get(0x9003)) || readString(exif.get(0x9004)) || readString(header.get(0x132));
  const result = {};
  if (/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(date)) {
    const value = date.slice(0, 10).replaceAll(":", "-") + "T" + date.slice(11);
    if (Number.isFinite(Date.parse(value + "Z"))) result.at = value.slice(0, 16);
  }
  if (location) {
    const gps = nested(0x8825);
    function coord(key, dirs, max) {
      const ref = readString(gps.get(key)),
        pos = gps.get(key + 1);
      if (!pos || !dirs.includes(ref) || ref.length !== 1 || u16(pos + 2) !== 5 || u32(pos + 4) !== 3)
        return null;
      const start = u32(pos + 8);
      const n = [0, 1, 2].reduce((sum, i) => sum + u32(start + i * 8) / u32(start + i * 8 + 4) / 60 ** i, 0);
      return n <= max ? Number((dirs[0] === ref ? n : -n).toFixed(6)) : null;
    }
    const lat = coord(1, "NS", 90),
      lng = coord(3, "EW", 180);
    if (lat !== null && lng !== null) result.coords = lat + ", " + lng;
  }
  return result;
}
