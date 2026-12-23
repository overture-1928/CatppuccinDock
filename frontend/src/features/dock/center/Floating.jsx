import { useState } from "react";
import { useCenter } from "./useHub";
import { apps } from "../../apps/catalog";
import Workspace from "../../apps/Workspace";
import { PinnedWidget } from "../layout/HomeLayout";
import { Boundary } from "../../widgets/Dashboard";
import { appUrl } from "../../../shared/lib/navigation";

export default function Floating({ id, monitoring, schedule }) {
  const h = useCenter(),
    [open, setOpen] = useState(null);
  const item = h.board.dashboard.data?.widgets.find((w) => "widget-" + w.id === id && w.enabled),
    spec = h.board.catalog.data?.[item?.widget_type],
    app = apps.find((a) => a.id === id);
  const name = app?.name || item?.title || spec?.name || "위젯";
  return (
    <main className="floating-dock">
      <header>
        <strong>{name}</strong>
        <a href={appUrl()}>독 열기</a>
      </header>
      <Boundary>
        {app ? (
          <Workspace
            app={app}
            owner={h.owner}
            portal={h.raw}
            monitoring={monitoring}
            schedule={schedule}
            embedded
            expand={() => location.assign(appUrl("?app=" + app.id))}
          />
        ) : item && spec ? (
          <PinnedWidget
            entry={{ item, spec, name }}
            owner={h.owner}
            zone={h.page.clock.timezone}
            full
            editing={false}
            open={open}
            setOpen={setOpen}
          />
        ) : (
          <small>{h.board.dashboard.isPending ? "불러오는 중…" : "활성 위젯을 확인하세요."}</small>
        )}
      </Boundary>
    </main>
  );
}
