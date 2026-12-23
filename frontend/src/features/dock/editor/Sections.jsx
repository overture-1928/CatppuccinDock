import { useCenter } from "../center/useHub";
import { Section } from "../center/Bridge";
import { waveNames } from "./names";
import * as dock from "./DockEditor";
import { lazy, Suspense, useLayoutEffect, useState } from "react";
import { runtime } from "../navigation/runtime";
function Screen({ Editor, h, title }) {
  const [start] = useState(() => performance.now());
  useLayoutEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        runtime(h.owner).sample("설정 · " + title, performance.now() - start),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [h.owner, start, title]);
  return <Editor h={h} title={title} />;
}
const extra = {
  Control: lazy(() => import("../../operations/control/Control")),
  Deploy: lazy(() => import("../../operations/control/Deploy")),
  Infra: lazy(() => import("../../operations/control/Infra")),
  Space: lazy(() => import("../../operations/control/Space")),
  Core: lazy(() => import("../../integrations/builder/Core")),
  Jobs: lazy(() => import("../../integrations/builder/Jobs")),
  Studio: lazy(() => import("../../integrations/builder/Studio")),
  Integrations: lazy(() => import("../../integrations/builder/Integrations")),
  Intelligence: lazy(() => import("../../integrations/builder/Intelligence")),
  Bindings: lazy(() => import("../../integrations/bindings/Bindings")),
  Operations: lazy(() => import("../../integrations/bindings/Operations")),
  Connections: lazy(() => import("../../integrations/bindings/Connections")),
  Package: lazy(() => import("../../integrations/bindings/Package")),
  Advisor: lazy(() => import("./Advisor")),
  Life: lazy(() => import("../../apps/collections/Life")),
  Files: lazy(() => import("./Files")),
  Atlas: lazy(() => import("../../apps/collections/Atlas")),
  Providers: lazy(() => import("../../operations/release/Providers")),
  GitPlan: lazy(() => import("../../operations/release/GitPlan")),
};
export function WaveSections() {
  const h = useCenter();
  return Object.entries(waveNames[h.panel] || {}).map(([title, type]) => {
    const Editor = dock[type] || extra[type];
    return (
      <Section key={title} name={title}>
        {h.forge.masked ? (
          <small>화면 보호를 해제하세요.</small>
        ) : (
          <div className="wv-form">
            {dock[type] && !h.wave.data ? (
              <button onClick={() => h.wave.retry()}>독 설정 다시 불러오기</button>
            ) : (
              <Suspense fallback={<small>여는 중…</small>}>
                <Screen Editor={Editor} h={h} title={title} />
              </Suspense>
            )}
          </div>
        )}
      </Section>
    );
  });
}
