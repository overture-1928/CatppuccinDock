import { useEffect, useRef } from "react";

let pending;
function playerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!pending)
    pending = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        script.remove();
        pending = null;
        reject(new Error("YouTube 연결 실패"));
      };
      const timer = setTimeout(fail, 15000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        resolve(window.YT);
      };
      script.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      script.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(script);
    });
  return pending;
}

// Keep the official controls usable even when the optional player API fails to load.
export default function YouTube({
  offset = 0,
  track,
  controls,
  volume=80,
  auto=true,
  onPlay,
  onEnd,
  onError,
}) {
  const host = useRef(null);
  const callbacks = useRef(null);
  callbacks.current = { onPlay, onEnd, onError, volume };
  useEffect(() => {
    const node = host.current;
    const frame = document.createElement("iframe");
    frame.title = "YouTube · " + track.title;
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.src =
      "https://www.youtube.com/embed/" +
      track.id +
      "?enablejsapi=1&playsinline=1&autoplay=" + Number(auto) + (callbacks.current.volume===0?"&mute=1":"") + "&origin=" +
      encodeURIComponent(location.origin) +
      (offset ? "&start=" + offset : "");
    node.replaceChildren(frame);
    let player,
      disposed = false;
    playerApi()
      .then((yt) => {
        if (disposed) return;
        player = new yt.Player(frame, {
          events: {
            onReady: ({ target }) => {
              if (disposed) return;
              controls.current = {
                volume: (value) => {
                  target.setVolume?.(value);
                  if(value>0 && target.isMuted?.())target.unMute?.();
                },
                play: () => target.playVideo(),
                pause: () => target.pauseVideo(),
                position: () => target.getCurrentTime?.() || 0,
                length: () => target.getDuration?.() || 0,
                seek: (seconds) => target.seekTo(seconds, true),
              };
              controls.current.volume(callbacks.current.volume);
            },
            onStateChange: ({ data }) => {
              if (disposed) return;
              if (data === 1 || data === 2 || data === 0) callbacks.current.onPlay(data === 1);
              if (data === 0) callbacks.current.onEnd();
            },
            onError: ({ data } = {}) => {
              if (!disposed)
                callbacks.current.onError(
                  "이 영상은 여기서 재생할 수 없어요. YouTube에서 열어 보세요." +
                    (data ? " · 재생기 코드 " + data : ""),
                );
            },
          },
        });
      })
      .catch(() => {
        if (!disposed) callbacks.current.onError("YouTube 영상 안의 재생 버튼을 이용하세요.");
      });
    return () => {
      disposed = true;
      controls.current = null;
      player?.destroy();
      node.replaceChildren();
    };
  }, [track.id, track.title, controls]);
  return <div ref={host} className="yt-frame" />;
}
