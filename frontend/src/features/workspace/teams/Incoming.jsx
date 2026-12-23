import {region as displayLocale} from "../../../shared/lib/locale.js";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { address } from "../../bookmarks/sites/sites";
import { isCodeServerProxy } from "../../../shared/lib/pwaPolicy";
import { appUrl } from "../../../shared/lib/navigation";
const title = "외부 앱 공유 대기열";
export function AutoIncoming() {
  const h = useCenter(),
    once = useRef(false);
  useEffect(() => {
    if (!h.ready || once.current) return;
    const params = new URL(location.href).searchParams;
    if (new URLSearchParams(location.hash.slice(1)).has("device")) {
      once.current = true;
      h.forge.setJump({ panel: "운영", section: "장비 QR 현장 보기" });
      h.setPanel("운영");
      return;
    }
    if (!params.has("receiving")) return;
    once.current = true;
    h.forge.setJump({ panel: "전송", section: title });
    h.setPanel("전송");
  }, [h.ready]);
  return null;
}
async function request(owner, action, id) {
  const registration = await navigator.serviceWorker.ready;
  if (registration.scope !== appUrl()) throw Error("독을 직접 설치한 주소에서 다시 확인하세요.");
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    function fail() {
      channel.port1.close();
      reject(Error("이 기기의 공유 대기열에 연결할 수 없습니다."));
    }
    const timeout = setTimeout(fail, 5000);
    channel.port1.onmessage = (e) => {
      clearTimeout(timeout);
      channel.port1.close();
      if (e.data) resolve(e.data);
      else fail();
    };
    registration.active.postMessage({ channel: "dock-incoming", action, owner, id }, [channel.port2]);
  });
}
export function Incoming() {
  const h = useCenter(),
    supported = !!navigator.serviceWorker && !isCodeServerProxy(appUrl());
  const q = useQuery({
    queryKey: ["incoming", h.owner],
    queryFn: () => request(h.owner, "list"),
    enabled: supported,
    retry: false,
  });
  const state = q.data,
    reason = new URL(location.href).searchParams.get("receiving");
  function run(action, id) {
    h.perform(async () => {
      await request(h.owner, action, id);
      await q.refetch();
    }, "");
  }
  if (!supported)
    return <small>공유 수신은 전용 HTTPS 주소에서 설치한 웹앱을 지원하는 기기에서 이용할 수 있습니다.</small>;
  if (!state) return <button onClick={() => q.refetch()}>{q.error?.message || "기기 연결 중…"}</button>;
  return (
    <div className="dk-body">
      <small>
        지원 기기에서 독을 설치한 다음 다른 앱의 공유 메뉴에서 CatppuccinDock을 선택하세요. 수신 계정은 이
        브라우저에서 하나만 지정됩니다. 이 기기에 최대 7일간 보관하며 다음 확인 시 만료 자료를 정리합니다.
      </small>
      <div className="hz-line">
        <button onClick={() => run(state.enabled ? "disable" : "enable")}>
          {state.enabled ? "이 계정으로 받기 중지" : "이 계정으로 공유 받기"}
        </button>
        <button onClick={() => q.refetch()}>다시 확인</button>
      </div>
      {reason && reason !== "ok" && (
        <small role="status">
          {{
            disabled: "먼저 이 계정으로 공유 받기를 켜고 다시 공유하세요.",
            full: "대기열이 가득 찼습니다. 40건, 64 MiB까지 보관합니다.",
          }[reason] || "한 번에 10개, 24 MiB까지 다시 공유하세요."}
        </small>
      )}
      {state.rows.length === 0 && <small>대기 중인 공유가 없습니다.</small>}
      {state.rows.map((v) => {
        const url = address(v.url) || address(v.text);
        const rows = [
          ...(v.title || v.text || v.url
            ? [
                {
                  title: v.title || url?.hostname || v.text.slice(0, 60) || "공유",
                  url: url?.href,
                  body: v.text === url?.href ? "" : v.text,
                },
              ]
            : []),
          ...v.files.map((file) => ({ file, title: file.name })),
        ];
        return (
          <div className="hz-box" key={v.id}>
            <strong>{v.title || v.files[0]?.name || "받은 자료"}</strong>
            <small>
              {new Date(v.at).toLocaleString(displayLocale())} · {v.files.length}개 파일
            </small>
            <p>{(v.url || v.text).slice(0, 300)}</p>
            <div className="hz-line">
              {url && (
                <button
                  onClick={() => {
                    h.setPanel("");
                    h.quickAdd({ kind: "bookmark", url: url.href, title: v.title || url.hostname });
                  }}
                >
                  북마크로 추가
                </button>
              )}
              <button
                disabled={v.files.some((f) => f.size > 8 * 1024 ** 2)}
                onClick={() => {
                  h.desk.tray.add(rows);
                  h.setPanel("");
                  h.desk.tray.open({ kind: "basket" });
                }}
              >
                수집함에서 저장 위치 선택
              </button>
              {!!v.files.length && (
                <button
                  onClick={() =>
                    h.perform(async () => {
                      await Promise.all(
                        v.files.map((file) =>
                          import("../../studio/lab/vault").then(({ files }) =>
                            files(h.owner, "put", {
                              id: crypto.randomUUID(),
                              name: file.name,
                              album: "받은 자료",
                              file,
                              source: "기기 공유",
                              at: Date.now(),
                            }),
                          ),
                        ),
                      );
                      await request(h.owner, "remove", v.id);
                      await q.refetch();
                    }, "기기 보관함의 받은 자료에 저장했습니다.")
                  }
                >
                  기기 파일로 저장
                </button>
              )}
              <button onClick={() => run("remove", v.id)}>대기열에서 지우기</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
