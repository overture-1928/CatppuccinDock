import {tr} from "../../../shared/lib/locale.js";
import { useState } from "react";
import { useCenter } from "../center/useHub";
import { Pick } from "../panels/Shared";
import { stamp } from "../panels/logic";
export function Guide({ event }) {
  const h = useCenter(),
    d = h.desk,
    [open, toggle] = useState(false);
  if (!d?.prefs) return null;
  const [label, reason] = event.message.split(" · "),
    matches = h.services.filter((s) => s.name === label);
  const u = d.prefs.utility,
    r = u.responses[event.id] || { category: "action" };
  const service = r.service || (matches.length === 1 ? matches[0].id : "");
  const problem = r.problem || reason || "기타";
  const target = h.services.find((s) => s.id === service)?.name || label;
  const previous = h.events.filter(
    (e) =>
      e.id !== event.id &&
      e.at < event.at &&
      e.kind === "alarm" &&
      u.responses[e.id]?.note &&
      (u.responses[e.id]?.problem || e.message.split(" · ")[1] || "기타") === problem &&
      (service ? u.responses[e.id]?.service === service : e.message.split(" · ")[0] === label),
  );
  const books = (h.extra.playbooks || []).filter(
    (b) =>
      (!b.service || b.service === service) &&
      (!b.problem || problem.includes(b.problem) || event.message.includes(b.problem)),
  );
  function patch(fields) {
    const next = { ...r, service, problem, ...fields };
    const active = new Set(h.events.map((e) => e.id));
    const kept = Object.entries(u.responses)
      .filter(([k]) => active.has(k) && k !== event.id)
      .slice(-299);
    return d.configure({ responses: { ...Object.fromEntries(kept), [event.id]: next } });
  }
  return (
    <details
      className="hz-box"
      onToggle={(e) => {
        if (e.target === e.currentTarget) toggle(e.currentTarget.open);
      }}
    >
      <summary>
        대응 절차 {books.length}개 · 지난 메모 {previous.length}{tr("개")}
      </summary>
      {open && (
        <div className="dk-body">
          <Pick
            label="경보 서비스"
            value={service}
            items={h.services}
            set={(id) => patch({ service: id })}
            empty="공통 절차"
          />
          <form
            key={r.problem}
            onSubmit={(e) => {
              e.preventDefault();
              patch(Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              장애 유형
              <input name="problem" defaultValue={problem.slice(0, 80)} maxLength={80} required />
            </label>
            <label>
              이번 대응 메모
              <textarea name="note" maxLength={300} defaultValue={r.note || ""} />
            </label>
            <button disabled={d.saving}>유형과 메모 저장</button>
          </form>
          {books.map((b, i) => {
            const key = (b.version + "-" + b.name).slice(0, 80),
              steps = r.checked?.[key] || [];
            return (
              <div className="hz-box" key={i}>
                <strong>
                  {b.name} · v{b.version}
                </strong>
                {b.steps.map((step, j) => (
                  <label className="hz-line" key={j}>
                    <input
                      type="checkbox"
                      disabled={d.saving}
                      checked={steps.includes(j)}
                      onChange={(e) =>
                        patch({
                          checked: {
                            ...r.checked,
                            [key]: e.target.checked ? [...steps, j] : steps.filter((k) => k !== j),
                          },
                        })
                      }
                    />
                    {step}
                  </label>
                ))}
                {h.links
                  .filter((l) => b.links.includes(l.id))
                  .map((l) => (
                    <a key={l.id} href={l.url} target="_blank" rel="noreferrer">
                      {l.title}
                    </a>
                  ))}
              </div>
            );
          })}
          {previous.map((e) => (
            <small key={e.id}>
              {stamp(e.at)} · {u.responses[e.id].note}
            </small>
          ))}
          <button
            onClick={() => {
              d.setIncident({ at: event.at, title: event.message.slice(0, 80), service: target, problem });
              h.forge.setJump({ panel: "운영", section: "장애 대응실과 사후 조치" });
              h.setPanel("운영");
            }}
          >
            장애 대응실에서 열기
          </button>
        </div>
      )}
    </details>
  );
}
