export const tracks = [
  ["Km71Rr9K-Bw", "Ditto", "NewJeans", "K-Pop"],
  ["8b3fqIBrNW0", "Lofi hip hop mix · Part 2", "Lofi Girl", "Lo-fi"],
  ["K4DyBUG242c", "On & On (feat. Daniel Levi)", "Cartoon, Jéja", "일렉트로닉"],
  ["7maJOI3QMu0", "River Flows in You", "이루마", "피아노"],
  ["EIz09kLzN9k", "Love Lee", "AKMU", "K-Pop"],
  ["cyzx45mupcQ", "4 A.M. Chill Session", "Lofi Girl", "Lo-fi"],
  ["p7ZsBPK656s", "Blank", "Disfigure", "일렉트로닉"],
  ["TK1Ij_-mank", "One Summer’s Day", "Joe Hisaishi", "피아노"],
  ["NnRjwEhFU70", "밤편지", "아이유", "K-Pop"],
  ["M5hZAL_hW7c", "The Best of Essentials Fall", "Chillhop Music", "Lo-fi"],
  ["bSdnOdmDtvQ", "Invincible", "DEAF KEV", "일렉트로닉"],
  ["WNcsUNKlAKw", "Clair de Lune", "Rousseau", "피아노"],
].map(([id, title, artist, genre]) => ({ id, title, artist, genre }));

export const validId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{11}$/.test(id);
export function videoId(input) {
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol)) return;
    const [path, part] = url.pathname.slice(1).split("/");
    const key =
      url.hostname === "youtu.be"
        ? path
        : ["youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com"].includes(url.hostname)
          ? path === "watch"
            ? url.searchParams.get("v")
            : ["shorts", "live", "embed"].includes(path)
              ? part
              : null
          : null;
    if (validId(key)) return key;
  } catch {
    /* A normal keyword search. */
  }
}

export function nextTrack(list, current, shuffle, direction = 1) {
  const pos = list.findIndex((t) => t.id === current?.id);
  const step =
    shuffle && list.length > 1 && direction === 1
      ? 1 + Math.floor(Math.random() * (list.length - 1))
      : direction;
  return list[(pos + step + list.length) % list.length];
}
export function mergeTracks(list) {
  return [...new Map(list.map((t) => [t.id, t])).values()];
}
