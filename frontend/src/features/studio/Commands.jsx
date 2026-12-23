import {tr} from "../../shared/lib/locale";
import {routeFor} from "../dock/navigation/routes"
import { apps } from "../apps/catalog"
import { preferred } from "../workspace/research/query"
import {waveNames} from "../dock/editor/names"
import { deskSections } from "../dock/panels/sections";
import { matchFeature } from "../dock/insights/features";
import { useCenter } from "../dock/center/useHub";
import { sections } from "../dock/tools/sections";
import { names, opsNames } from "./lab/LabNavigation";
const actions = {
  배치: [
    "독 센터 메뉴 고정과 숨김",
    "공통 서버 · 북마크에 반응하는 위젯",
    "독립 창 · 모니터별 배치",
    "위젯 묶음 · 정렬과 간격",
    "북마크 화면",
    "하단바 자동 표시",
    "배치 프리셋",
    "위젯 스택",
    "시간별 자동 배치",
    "위젯 연결",
    "배치 변경 이력",
    "앱과 위젯 버전 복원",
    "하단바 버튼과 화면 공유",
  ],
  상태: ["서비스 상태", "시스템 자가진단", "전체 서비스 상태 페이지"],
  운영: [
    "통합 운영 · 인벤토리와 작업",
    "서비스 자동 발견",
    "연동 탐색 · 검색과 동기화",
    "이력 비교 · 용량 예측 · 배포 전후",
    "연쇄 장애 묶음",

    "월 운영 비용",
    "실시간 서버 대시보드",
    "가동률 달력",
    "성능 히트맵",
    "운영 절차서",
    "백업 검증",
    "컨테이너 · 상태와 로그",
    "서버 자산 · 네트워크 구성도",
    "업데이트 센터",
    "백업 현황",
    "도메인 · DNS · 인증서",
    "운영 보고서 · 용량 예측 · 전력",
    "CalDAV 일정 동기화",
    "서비스 운영",
    "점검 시간",
    "서비스 의존 관계",
    "서버 비교 위젯",
    "인증서 갱신 알림",
    "Docker Compose 프로젝트 · 실시간 로그",
    "장기 자원 분석 · 자동 장애 보고서",
    "서비스별 점검 일정",
    "디스크 SMART · 수명 기록",
    "구성 변경 이력과 서버 비교",

    "가용률 목표 · 장애 재생 · 자원 분석",
    "통합 로그 탐색기",
    "백업 복원 검사",
    "장애 대응 플레이북",
  ],
  자동화: [
    "미확인 경보 재알림",
    "문장으로 규칙 만들기 · 모의 실행",
    "조건과 동작 연결",
    "알림 채널 · 외부 웹훅",
    "기록과 자동화",
    "측정 규칙 추가",
    "Discord 웹훅",
    "시각적 자동화",
  ],
  "내 앱": ["공유받은 앱", "내 앱 · 대시보드 · 삭제한 위젯 복원"],
  자료: [
    "파일 탐색 · WebDAV · S3",
    "CalDAV 일정 동기화",
    "작업 바구니",
    "파일 · 사진 앨범 · 전자책 · OCR",
    "라디오와 팟캐스트",
    "통합 받은편지함",
    "실시간 공동 편집",
    "브라우저 새 탭",
  ],
  북마크: [
    "실시간 북마크와 내부 탐색",
    "웹 페이지 변경 비교",
    "태그 · 스마트 카테고리",
    "검색 명령어",
    "브라우저 확장 프로그램",
    "페이지 보관함",
    "임시 보관함",
    "내부망 · 외부망 주소 전환",
    "스마트 북마크",
    "폴더와 한 번에 열기",
    "정리할 북마크",
    "개인 지식 그래프",
  ],
  대시보드: [],
  알림: [
    "마지막 확인 이후",
    "사용 통계 · 기기 간 동기화",
    "일일 브리핑",
    "통합 알림함 · 일정과 앱, 저장소",
    "받은 알림",
  ],
  활동: ["개인 타임라인", "최근 30일 활동"],
  전송: [
    "통합 파일 검색",
    "파일 탐색 · WebDAV · S3",
    "읽기 전용 대시보드 공유",
    "오프라인 북마크와 메모",
    "내 기기로 보내기",
  ],
  세션: [
    "임시 작업 공간",
    "모바일 리모컨",
    "브라우저 탭 동기화",
    "기기 간 클립보드",
    "공유 작업 공간",
    "빈 시간에 할 일 배치",
    "상황별 탭 · 배경 자동 전환",
    "디스플레이 모드",
    "다른 기기에서 이어하기",
    "프로젝트 공간",
    "실행 매크로",
    "작업 세션",
    "바로 열 링크 선택",
  ],
  템플릿: ["위젯 템플릿 가져오기 · 내보내기", "내 위젯 템플릿"],
  테마: ["단축키 · 제스처 · 화면 보호", "전환 효과와 속도", "패널과 글꼴", "Catppuccin 색상"],
  플러그인: ["플러그인 관리"],
  AI: ["AI 비서", "AI 설정 · 자료 권한과 사용량", "내 문서", "음성으로 독 제어"],
};
const nested = {
  북마크: { "개인 지식 그래프": ["직접 연결 추가", "자료 사이 경로 찾기"] },
  운영: {
    "통합 운영 · 인벤토리와 작업": [
      "서버 인벤토리 · 통합 검색",
      "배포 추적과 GitOps 차이",
      "진행 중인 작업과 서비스 기록",
      "빌드 · 전원 · 다운로드 제어",
      "네트워크 지도",
      "장애 보고서",
      "스토리지와 중복 파일 분석",
      "서비스 운영 일지",
      "홈랩 문서 생성",
    ],
    "인터넷 품질 측정": ["패킷 손실 센서 연결"],
  },
  자료: { "미디어 이어보기": ["이어보기 기록 관리"] },
  상태: { "시스템 자가진단": ["백그라운드 작업 상태"] },
  배치: { "위젯 기록 동기화": ["위젯별 기록 관리와 CSV"] },
};
export function useCommands(term, only, scope) {
  const h = useCenter();
  if (!h?.ready || (!term && !only)) return [];
  const list = centerCommands(h);
  return searchCommands(h, list, term, only, scope);
}
import {toolLinks,openToolLink} from "../bookmarks/tools/links";
export function centerCommands(h) {
  const list = Object.entries(actions).flatMap(([panel, existing]) => {
    if (panel !== "배치" && h.forge.desk?.hidden?.includes(panel)) return [];
    const ancestors = new Map();
    for (const [parent, children] of Object.entries(nested[panel] || {})) {
      for (const label of children) {
        if (panel === "상태" && !h.plus?.admin) continue;
        ancestors.set(label, parent);
      }
    }
    return [
      ...new Set([
        panel,
        ...existing,
        ...Object.keys(deskSections[panel] || {}),
        ...Object.keys(waveNames[panel] || {}),
        ...Object.keys(sections[panel] || {}),
        ...[...(names[panel] || []), ...(opsNames[panel] || [])].filter(
          (n) => !h.forge.desk?.tools?.hidden.includes(n),
        ),
        ...(panel === "배치" ? ["기능 표시 설정"] : []),
        ...ancestors.keys(),
      ]),
    ].map((label) => ({
      pin: panel + "/" + label,
      label:tr(label),
      section:tr(panel),
      original: panel+" "+label,
      run: () => {
        h.forge.setJump(label === panel ? null : { panel, section: label, parent: ancestors.get(label) });
        if (panel === "내 앱") h.forge.setSelected("");
        if (panel === "대시보드") h.forge.chooseBoard("");
        h.setPanel(panel);
      },
    }));
  });
  for(const [label] of toolLinks)list.push({pin:"배치/"+label,label,section:"독 도구",original:"독 도구 "+label,
    run:()=>{h.setPanel("");openToolLink(label)}});
  const pins = h.desk?.prefs?.feature_pins || [];
  const rank = (x) => (pins.includes(x.pin) ? pins.indexOf(x.pin) : pins.length);
  return list.sort((a, b) => rank(a) - rank(b));
}
function searchCommands(h, list, term, only, scope) {
  const utility=h.desk?.prefs?.utility
  const called=preferred(utility?.calls,term)
  const first=preferred(utility?.first_results,term)
  for (const r of h.forge.desk?.apps || [])
    list.push({ label: r.name, section: "내 앱 · "+r.id.slice(-6), identity:"custom:"+r.id, run: () => h.forge.launch(r.id) });
  if(term||scope==="앱")for(const a of apps) list.push({label:tr(a.name),original:a.name,section:tr("기본 앱")+" · "+a.id,identity:"app:"+a.id,run:()=>h.openTool(a.id)})
  for (const r of h.forge.desk?.boards || [])
    list.push({ label: r.name, section: "대시보드", run: () => h.forge.openBoard(r.id) });
  const matches = list.filter((r) => (!term&&scope==="앱")||(called&&called===r.identity)||matchFeature(r, term));
  const rank=r=>r.identity&&first===r.identity?4:r.identity&&called===r.identity?3:Number(r.label===term)
  if (
    /^(오늘|내일|모레|일정|할 일|할일|\d{4}-\d{2}-\d{2})\s/.test(term) &&
    !h.forge.desk?.tools?.hidden.includes("빠른 입력")
  ) {
    matches.unshift({
      section: "빠른 입력",
      label: term,
      run: () => {
        h.forge.setCapture(term);
        h.forge.setJump({ panel: "자료", section: "빠른 입력" });
        h.setPanel("자료");
      },
    });
  }
  for(const route of routeFor(term))matches.unshift({section:"화면 안내",label:route.name,run:()=>h.desk.tray.guide(route)})
  return matches.filter(row=>{
    const app=/^(app:|custom:)/.test(row.identity||"");
    if(scope==="앱")return app;
    return true;
  })
    .sort((a, b) => rank(b)-rank(a))
    .slice(0, only ? matches.length : 6)
    .map((v, i) => ({ ...v,section:v.section+(rank(v)===4?" · 검색어 고정":rank(v)===3?" · 개인 호출명":""), type: "feature", key: "feature-" + i }));
}
