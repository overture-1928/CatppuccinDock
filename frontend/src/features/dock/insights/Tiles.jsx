import { useCenter } from "../center/useHub";
import { lazy, Suspense } from "react";

const tile = (load, name) => lazy(async () => ({ default: (await load())[name] }));
const FeaturePins = tile(() => import("../../search/finder/Finder"), "FeaturePins");
const QualityTile = tile(() => import("./Quality"), "QualityTile");
const ForecastTile = tile(() => import("./Briefing"), "ForecastTile");
const ResumeTile = tile(() => import("./Resume"), "ResumeTile");
const BillTile = tile(() => import("./Personal"), "BillTile");
const ParcelTile = tile(() => import("./Personal"), "ParcelTile");

export const tiles = {
  orbit_floor:{label:"집 평면도",panel:"운영",section:"집 평면도와 기기",Content:tile(()=>import("../../operations/inventory/Habitat"),"FloorTile")},
  orbit_quality: {
    label: "최근 연결 품질",
    panel: "운영",
    section: "인터넷 품질 측정",
    Content: QualityTile,
  },
  orbit_pins: { label: "독 센터 바로가기", Content: FeaturePins },
  orbit_budget: {
    label: "월말 예상 잔액",
    panel: "알림",
    section: "생활 알림과 월말 전망",
    Content: ForecastTile,
  },
  orbit_media: { label: "미디어 이어보기", panel: "자료", section: "미디어 이어보기", Content: ResumeTile },
  orbit_bills: { label: "정기결제 요약", panel: "자료", section: "구독과 정기결제", Content: BillTile },
  orbit_parcels: { label: "배송 현황", panel: "자료", section: "택배 배송 관리", Content: ParcelTile },
};
export function OrbitTile({ source }) {
  const h = useCenter(),
    { panel, section, Content } = tiles[source];
  if (!h.desk?.prefs) return null;
  if (source === "orbit_pins")
    return (
      <Suspense fallback={<small>바로가기 불러오는 중…</small>}>
        <FeaturePins tile />
      </Suspense>
    );
  if (h.forge.masked) return <small>개인 자료 가림</small>;
  if(source==="orbit_floor")return <Suspense fallback={null}><Content/></Suspense>
  return (
    <button
      type="button"
      className="or-mini"
      title={section + " 열기"}
      onClick={() => {
        h.forge.setJump({ panel, section });
        h.setPanel(panel);
      }}
    >
      <Suspense fallback={<small>요약 불러오는 중…</small>}>
        <Content />
      </Suspense>
    </button>
  );
}
