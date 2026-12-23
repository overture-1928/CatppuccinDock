import { Component, useEffect, useState } from "react";
import { appUrl } from "../../../shared/lib/navigation";
import { useCenter } from "../center/useHub";
import { lastBoot, runtime, safeFlags, recovering, useRuntime } from "./runtime";
const panelStyle = {
  padding: 18,
  maxWidth: "min(480px,94vw)",
  background: "var(--base,#1e1e2e)",
  color: "var(--text,#cdd6f4)",
  borderRadius: 12,
  border: "1px solid var(--border,#45475a)",
  display: "grid",
  gap: 12,
};
export class StartupBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app-status">
        <div style={panelStyle}>
          <b>화면을 열지 못했습니다</b>
          <span>
            개인 테마와 확장, 위젯을 잠시 끄고 마지막으로 열렸던 북마크 탭에서 시작합니다. 저장한 내용은
            유지됩니다.
          </span>
          <a className="primary-button" href={appUrl("?safe=1")}>
            복구 모드로 시작
          </a>
          <a href={appUrl("admin/")}>설정 열기</a>
        </div>
      </div>
    );
  }
}
export function RecoveryMode() {
  const h = useCenter(),
    [open, show] = useState(false);
  if (!recovering()) return null;
  const flags = safeFlags(),
    last = lastBoot(h.owner);
  const rows = [
    { id: "theme", title: "테마와 배경" },
    { id: "plugins", title: "개인 확장" },
    ...(h.board.dashboard.data?.widgets || []).map((v) => ({ id: v.id, title: v.title || v.widget_type })),
  ];
  function test(id) {
    if (flags.has(id)) flags.delete(id);
    else flags.add(id);
    location.assign(appUrl("?safe=1&checks=" + encodeURIComponent([...flags].join(","))));
  }
  return (
    <aside style={{ position: "fixed", left: 12, top: 12, zIndex: 1000 }}>
      <button className="primary-button" aria-expanded={open} onClick={() => show(!open)}>
        복구 모드
      </button>
      {open && (
        <div style={{ ...panelStyle, maxHeight: "75dvh", overflow: "auto" }}>
          <strong>
            {last.at
              ? "마지막 정상 탭 · " + (h.raw.tabs.find((t) => t.id === last.tab)?.name || "기본 탭")
              : "기본 탭"}
          </strong>
          <small>
            항목을 켜거나 끄면 화면을 다시 엽니다. 설정을 저장하지 않고 원인을 확인할 수 있습니다.
          </small>
          {rows.map((v) => (
            <button
              className="secondary-button"
              key={v.id}
              aria-pressed={flags.has(v.id)}
              onClick={() => test(v.id)}
            >
              {v.title} · {flags.has(v.id) ? "다시 끄기" : "시험 켜기"}
            </button>
          ))}
          <a href={appUrl()}>일반 모드로 돌아가기</a>
        </div>
      )}
    </aside>
  );
}
export function CardGuard({ owner, item, children, remote }) {
  const state = useRuntime(owner);
  const blocked = recovering() && !safeFlags().has(item.id);
  const reason = state.stops[item.id];
  const id = item.id;
  useEffect(() => {
    if (blocked || reason || !id || remote) return;
    const start = performance.now();
    const f = requestAnimationFrame(() => runtime(owner).sample("widget", performance.now() - start));
    return () => cancelAnimationFrame(f);
  }, [owner, id, blocked, reason, remote]);
  if (blocked) return <small>복구 모드 · 일시 정지</small>;
  if (reason)
    return (
      <div className="widget-body">
        <small>{reason.reason}</small>
        <button type="button" className="secondary-button" onClick={() => runtime(owner).stop(item.id, null)}>
          이 카드 다시 켜기
        </button>
      </div>
    );
  return children;
}
