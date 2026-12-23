import { useCenter } from "../dock/center/useHub";
import { PinnedWidget } from "../dock/layout/HomeLayout";
export default function PopWidget({ id }) {
  const h = useCenter(),
    item = h.board.dashboard.data?.widgets.find((w) => w.id === id),
    spec = h.board.catalog.data?.[item?.widget_type];
  return (
    <main className="startpage" style={{ padding: 16, overflow: "auto" }}>
      {h.forge.masked ? (
        "화면 보호 중"
      ) : item && spec ? (
        <article className="widget-card" style={{ width: "100%", minHeight: "calc(100dvh - 32px)" }}>
          <h3>{item.title || spec.name}</h3>
          <PinnedWidget
            entry={{ item, spec, name: item.title || spec.name }}
            owner={h.owner}
            zone={h.page.clock.timezone}
            full
            editing={false}
          />
        </article>
      ) : h.board.dashboard.data ? (
        "위젯을 찾을 수 없습니다."
      ) : (
        "위젯을 여는 중…"
      )}
    </main>
  );
}
