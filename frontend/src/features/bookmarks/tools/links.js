// Shared by the center, command search and the dock's edit controls.
export const toolLinks=[
  ["독 배치 편집기","위젯 관리",{canvasOpen:true}],
  ["위젯 관리","위젯 관리"],
  ["서비스 분석","서비스 분석",{section:"서비스 종합"}],
  ["작업 초안","작업 환경",{section:"작업 초안"}],
  ["주간 활동","작업 환경",{section:"주간 활동"}],
  ["배포 영향","서비스 분석",{section:"배포 영향"}],
  ["장비 이력과 용량 계획","서비스 분석",{section:"장비·용량"}],
  ["지표 변경 감시","서비스 분석",{section:"값의 출처"}],
  ["표시 시뮬레이션","작업 환경",{section:"상황별 구성",simulate:true}]
];
export function openToolLink(label){
  window.dispatchEvent(new CustomEvent("dock:open-tool-link",{detail:label}));
}
