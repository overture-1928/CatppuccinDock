import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCenter } from "../../dock/center/useHub";
import { api } from "../../../shared/lib/api";
import { Pick } from "../../dock/panels/Shared";
import { blank } from "../../../modules/custom/model";
import { replaceCards } from "../../workspace/research/Patterns";
import { marketPlan, customItems } from "../../workspace/research/patterns";

const show = (v) => (v === false ? "꺼짐" : v === true ? "켜짐" : v == null ? "없음" : String(v));

function Upgrade({ widget, versions, release, imports, servers }) {
  const h = useCenter();
  const [choices, pick] = useState({});
  const base = versions.find((v) => v.version === widget.config.publication.version);
  if (!base)
    return <small>{widget.title} · 원본 버전이 보관 기한을 지났습니다. 새 사본으로 가져오세요.</small>;
  if (base.version === release.version) return <small>{widget.title} · 선택한 버전과 동일합니다.</small>;
  const plan = marketPlan(widget, base, release, imports, choices);
  const blocks = plan.widget.config.blocks;
  const valid =
    !!blocks.length &&
    blocks.length <= 6 &&
    plan.changes.every(
      (c) =>
        !choices[c.id] ||
        c.row == null ||
        !release.blocks[c.row] ||
        servers.some((s) => s.id === imports[c.row].server && s.provider === imports[c.row].kind),
    );
  return (
    <div className="hz-box">
      <b>
        {widget.title} · {base.release} → {release.release}
      </b>
      <small>
        체크한 변경만 반영합니다. 충돌한 항목은 개인 설정을 우선합니다. 통째로 교체할 항목은 위에서 연결을
        다시 선택하세요.
      </small>
      {plan.changes.map((c) => (
        <label key={c.id}>
          <input
            type="checkbox"
            checked={choices[c.id] ?? !c.conflict}
            onChange={(e) => pick({ ...choices, [c.id]: e.target.checked })}
          />
          {c.conflict ? "충돌 · " : ""}
          {c.label} · {show(c.mine)} → {show(c.incoming)}
        </label>
      ))}
      {!plan.changes.length && <small>표시 설정이 같습니다.</small>}
      <button disabled={!valid || h.busy} onClick={() => replaceCards(h, [plan.widget])}>
        선택한 버전 반영
      </button>
    </div>
  );
}

export function Release({ entry, remove, launch, servers }) {
  const h = useCenter(),
    [open, toggle] = useState(false),
    [version, pick] = useState(""),
    [values, set] = useState({});
  const q = useQuery({
    queryKey: ["widget-release", h.owner, entry.key, entry.version],
    queryFn: () => api("hub/plus/market/" + entry.key),
    enabled: open,
  });
  const versions = q.data || [];
  const release = versions.find((v) => v.version === version) || versions[0];
  const targets = customItems(h.board.dashboard.data?.widgets || []).filter(
    (w) => w.config.publication?.key === entry.key,
  );
  const imports = release?.blocks.map((b, i) => ({
    ...blank(b.kind, i, h.board.catalog.data || {}),
    ...b,
    server: values[i] || "",
  }));
  const valid = imports?.every((b) => servers.some((s) => s.id === b.server && b.kind === s.provider));
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        {entry.title} · {entry.author} · {entry.release || "초판"}
        {targets.some((w) => w.config.publication.version !== entry.version) ? " · 새 버전" : ""}
      </summary>
      <div className="pd-stack">
        {q.isError ? (
          <small role="alert">공유 기록을 불러오지 못했습니다.</small>
        ) : !release ? (
          <small>판 목록을 불러오는 중</small>
        ) : (
          <>
            <Pick
              label="게시 버전"
              items={versions.map((v) => ({ id: v.version, name: v.release + " · " + v.title }))}
              value={release.version}
              set={(v) => {
                pick(v);
                set({});
              }}
            />
            {release.blocks.map((b, i) => (
              <Pick
                key={i}
                label={b.label + " · " + b.kind}
                items={servers.filter((s) => s.provider === b.kind)}
                empty="연결 선택"
                value={values[i] || ""}
                set={(v) => set({ ...values, [i]: v })}
              />
            ))}
            <button
              disabled={!valid}
              onClick={() =>
                launch(h, release.title, imports, release.columns, {
                  publication: { key: release.key, version: release.version },
                })
              }
            >
              내 연결로 가져오기
            </button>
            {targets.map((w) => (
              <Upgrade
                key={w.id + release.version + h.board.dashboard.data.revision}
                widget={w}
                versions={versions}
                release={release}
                imports={imports}
                servers={servers}
              />
            ))}
          </>
        )}
        {entry.mine && <button onClick={remove}>게시 취소</button>}
      </div>
    </details>
  );
}
