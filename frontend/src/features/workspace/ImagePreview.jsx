import { useEffect, useRef, useState } from "react";

// Decode local files as raster pixels. Never pass imported strings to a DOM URL.
export function ImagePreview({ file, label, ...props }) {
  const canvas = useRef(null);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    let cancelled = false;
    async function draw() {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw Error();
      const bitmap = await createImageBitmap(file);
      try {
        if (cancelled) return;
        const target = canvas.current;
        const scale = Math.min(1, 1200 / bitmap.width, 800 / bitmap.height);
        target.width = Math.max(1, Math.round(bitmap.width * scale));
        target.height = Math.max(1, Math.round(bitmap.height * scale));
        target.getContext("2d").drawImage(bitmap, 0, 0, target.width, target.height);
      } finally {
        bitmap.close();
      }
    }
    const target = canvas.current;
    draw().catch(() => {
      if (!cancelled) setFailed(file);
    });
    return () => {
      cancelled = true;
      target.width = 0;
    };
  }, [file]);
  return (
    <>
      <canvas ref={canvas} role="img" aria-label={label} hidden={failed === file} {...props} />
      {failed === file && <small role="alert">이미지를 미리 볼 수 없습니다.</small>}
    </>
  );
}
