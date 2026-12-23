import {ask as askUser} from "../../../shared/core/confirm";
import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { Pick } from "../../dock/panels/Shared";
import { stamp } from "../../dock/panels/logic";
import { appUrl } from "../../../shared/lib/navigation";
import { QR } from "../../dock/tools/Life";
import { useCenter } from "../../dock/center/useHub";
import { Guide } from "../../dock/navigation/Guide";
const nextToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, "0")).join("");
export function Equipment() {
  const h = useCenter(),
    d = h.desk;
  const [pending, show] = useState(null);
  const scan = new URLSearchParams(location.hash.slice(1)).get("device");
  const labels = d.prefs?.utility.equipment || {};
  const linked = Object.keys(labels).find((k) => labels[k] === scan);
  const [id, select] = useState(""),
    assets = h.extra.assets || [];
  const key = id || linked || (!scan && assets[0]?.id) || "";
  const asset = assets.find((v) => v.id === key);
  const url = labels[key] ? appUrl("#device=" + labels[key]) : "";
  const server = h.services.find((v) => v.id === asset?.service);
  const events = h.events.filter(
    (e) =>
      e.kind === "alarm" &&
      ((server && d.prefs?.utility.responses[e.id]?.service === server.id) ||
        [asset?.name, server?.name].includes(e.message.split(" · ")[0])),
  );
  async function update(remove) {
    const equipment = { ...labels };
    if (remove) delete equipment[key];
    else equipment[key] = nextToken();
    if (await d.configure({ equipment })) select(key);
  }
  return (
    <div className="dk-body">
      <small>라벨은 로그인한 소유자의 자산에만 연결됩니다. QR에는 임의 참조와 독 주소만 들어갑니다.</small>
      {scan && !linked && d.prefs && <strong>이 계정에서 열 수 없거나 교체한 라벨입니다.</strong>}
      <Pick label="장비" value={key} items={assets} empty="자산 선택" set={select} />
      {!assets.length && <small>먼저 자산 관리에서 서버나 장비를 등록하세요.</small>}
      {asset && (
        <>
          <div className="hz-box">
            <strong>
              {asset.name} · {asset.kind}
            </strong>
            <small>
              {[asset.system, asset.specs, asset.address, asset.version, asset.purpose]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {server && (
              <button onClick={() => h.setPanel("상태", server.id)}>
                {server.name} ·{" "}
                {server.error ? "오류" : server.at ? "최근 확인 " + stamp(server.at) : "미확인"}
              </button>
            )}
          </div>
          <b>최근 이상 · {events.length}{tr("건")}</b>
          {events.slice(0, 8).map((e) => (
            <div key={e.id}>
              <small>
                {stamp(e.at)} · {e.message}
              </small>
              <Guide event={e} />
            </div>
          ))}
          <b>점검표</b>
          {(h.extra.playbooks || [])
            .filter((b) => !b.service || b.service === asset.service)
            .map((b) => (
              <details key={b.name}>
                <summary>
                  {b.name} · {b.checked.length}/{b.steps.length}
                </summary>
                {b.steps.map((step, i) => (
                  <label key={i}>
                    <input
                      type="checkbox"
                      checked={pending?.b === b && pending.i === i ? pending.checked : b.checked.includes(i)}
                      disabled={h.busy}
                      onChange={async (e) => {
                        show({ b, i, checked: e.target.checked });
                        await h.saveExtra({
                          playbooks: h.extra.playbooks.map((v) =>
                            v === b
                              ? {
                                  ...v,
                                  checked: e.target.checked
                                    ? [...v.checked, i]
                                    : v.checked.filter((n) => n !== i),
                                }
                              : v,
                          ),
                        });
                        show(null);
                      }}
                    />
                    {step}
                  </label>
                ))}
              </details>
            ))}
          <div className="hz-line">
            <button
              disabled={!d.prefs || d.saving}
              onClick={async () => {
                if (!url || await askUser("기존 QR을 무효화하고 새 라벨을 만들까요?")) update(false);
              }}
            >
              {url ? "라벨 교체" : "장비 라벨 발급"}
            </button>
            {url && (
              <button disabled={d.saving} onClick={() => update(true)}>
                라벨 해제
              </button>
            )}
          </div>
          {url && (
            <>
              <input aria-label="장비 라벨 주소" readOnly value={url} />
              <QR url={url} />
            </>
          )}
        </>
      )}
    </div>
  );
}
