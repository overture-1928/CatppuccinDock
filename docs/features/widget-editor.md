# 독 편집과 운영 안내

[전체 탭 미리보기, 서비스 추천 위젯과 운영 메뉴](combined-widgets.md)

## 드래그로 탭 전환하기

북마크 화면의 왼쪽 그림이나 카테고리에서 가로로 끌면 현재 탭과 옆 탭이 포인터를 따라 움직입니다. 놓기 전에 방향을 바꿀 수 있습니다. 끌어온 거리가 짧으면 제자리로 돌아가고 충분히 끌거나 빠르게 쓸면 다음 탭이 열립니다. 세로 스크롤, 위젯 내부 조작, 배치 편집 중에는 각 영역의 조작이 우선합니다. 동작 줄이기 설정을 사용해도 끄는 중에는 위치가 반영됩니다.

우클릭으로 북마크 메뉴를 열 수 있습니다. 북마크에 배치한 앱과 위젯은 제목 줄을 우클릭하면 확대, 앱 열기 또는 위젯 상세, 설정과 AI 분석을 선택할 수 있습니다.

## 두 서비스로 위젯 한 개 만들기

[편집 화면](../images/widgets/lab.png) · [휴대폰 편집 화면](../images/widgets/labmobile.png) · [빠른 입력](../images/apps/quickinput.png)

1. **독 센터 → 대시보드 → 대시보드 만들기**로 이동합니다. **위젯 갤러리 · 미리보기**에서 모양을 살펴보고 **위젯 제작기 2.0 추가**를 누릅니다.
2. 첫 패널의 **편집**을 누릅니다. 원본 A에서 서버와 지표를 선택하세요. Prometheus를 선택했다면 PromQL을 입력합니다. **원본 추가**로 B를 연결합니다. 최대 6개까지 연결할 수 있습니다.
3. 같은 단위인 두 서버의 사용률 평균은 `(A+B)/2`, 사용량과 전체 용량으로 구하는 사용률은 `A/B*100`입니다. **예시 데이터**에서 입력값을 바꿔 보고 체크를 풀어 실제 응답을 확인합니다. 예시 수치와 선 그래프는 미리보기에만 쓰입니다. 그래프는 수집한 시간대에 값이 있는 지점만 연결합니다.
4. 계산값, 텍스트, 선 그래프, 사용률, 아이콘, 동작 버튼을 12열 격자에 놓습니다. 요소를 끌어 옮기고 오른쪽 아래 모서리를 끌어 크기를 바꿉니다. Shift로 여러 항목을 선택하고 정렬, 복사, 붙여넣기를 쓸 수 있습니다.
5. 표시 내용에 `{A}`, `{B}`, `{value}`를 입력합니다. 요소를 선택하면 계산 결과에 따른 표시 조건과 색상을 바꿀 수 있습니다. **동작 버튼**은 지정한 독 센터 화면으로 이동합니다.
6. **완료 → 대시보드 저장 → 북마크에 배치 → 위젯 추가**로 고정합니다. 제작기 패널이 여러 개면 첫 번째가 북마크에 보입니다. 제목을 누르면 전체 대시보드가 열립니다. 저장 전 닫힌 편집 화면은 같은 브라우저의 대시보드 목록에서 초안을 복구할 수 있습니다.

**배치 → 전역 변수**에서 영문 이름으로 값을 저장하면 메모, 텍스트, 지표와 계산식에서 `{host}`처럼 부를 수 있습니다. 인증정보를 넣지 마세요. **배치 → 기능 표시 설정**은 추가 기능을 항목별로 숨기며 자료를 유지합니다. 독 센터 메뉴 전체의 표시와 순서는 기존 메뉴 설정에서 관리합니다.

## 대시보드 구성

| 패널 | 사용 방법 |
| --- | --- |
| 서버별 반복 | 종류를 고르면 해당 종류로 등록한 연결이 추가될 때마다 카드가 늘어납니다. 한 번에 여섯 개씩 확인합니다. |
| 입력 폼 | 내 앱을 원본으로 선택합니다. 숨김과 필수 여부, 입력 도움말 등을 앱 구조에서 정합니다. 기록 제출은 해당 앱에 행을 추가합니다. |
| 반복 체크리스트 | 세션에서 만든 목록을 연결합니다. 완료 기록을 남기고 주기마다 다시 시작합니다. |
| 공통 필터 | 보기 화면에서 서버와 프로젝트를 선택합니다. 기간은 지표 추이, 시간별 계산, 이벤트와 날짜 열이 있는 앱 통계에 적용됩니다. 현재 상태만 보여주는 패널은 최신값을 유지합니다. |
| 구성 패키지 | **템플릿 → 구성 패키지**에서 앱 구조, 위젯, 대시보드와 흐름을 JSON으로 교환합니다. 내 앱의 행과 연결 인증정보는 제외됩니다. 메모 패널, 주소, 개인 쿼리와 자동화 본문은 공유 전에 검토하세요. 같은 ID의 앱·대시보드·흐름은 유지하며 위젯은 꺼진 상태로 추가합니다. 서버와 실행 조건은 확인 후 직접 연결하세요. |

## 자료와 개인 작업

- **독 검색**에 ‘내일 오후 3시 서버 점검’처럼 입력해 **빠른 입력**을 선택하거나 **자료 → 빠른 입력**으로 이동합니다. 오늘, 내일, 모레 또는 YYYY-MM-DD와 오전·오후, HH:mm을 인식합니다. 날짜와 제목을 검토한 후 1시간 일정 또는 할 일로 저장합니다.
- **자료 → 메일에서 할 일과 일정 만들기**에서 IMAP 연결을 골라 제목을 빠른 입력으로 보냅니다. 메일 본문은 가져오지 않습니다.
- **자료 → 전체 자료 검색**은 앱 기록, 할 일, 북마크, 위젯, 메모, 프로젝트, 대시보드, 점검, 자동화, 보관 페이지와 계정 파일의 이름·앨범을 검색합니다. 계정과 버전별로 기본 앱의 텍스트 색인을 잠시 재사용하며 결과는 최대 150건입니다.
- **자료 → 기기 간 초안**은 현재 기기에 자동 저장됩니다. **계정에 저장**을 누르면 다른 기기에서 이어 쓸 수 있습니다. 서로 다른 내용을 저장했다면 **최신 내용 확인**에서 서버 내용 사용, 내 내용 유지, 두 내용 병합을 선택합니다.
- **세션 → 프로젝트 통합 보기**에서 관련 북마크와 앱, 대시보드, 서버와 메모를 묶으세요. 해당 서비스의 점검 일정도 표시됩니다.
- **세션 → 반복 체크리스트**에서는 작업을 줄마다 하나씩 입력합니다. 1·7·14·30일 간격을 선택합니다. 완료 이력은 최근 64건까지 보관합니다.
- **북마크 → 메모와 북마크 연결**에서 양쪽 항목을 선택합니다. 링크 또는 메모를 기준으로 관련 항목을 다시 찾고 연결을 해제할 수 있습니다.

## 운영과 복원

- **운영 → 서버 이전과 위젯 원본 교체**는 같은 종류의 서버를 미리 등록하고 사용합니다. 전체 참조 또는 한 위젯을 선택합니다. 대시보드와 설정의 연결 참조, 위젯과 연동된 자동화, 선택한 경우 기존 주소로 시작하는 개인 북마크가 대상입니다. 공유 북마크, 기존 연결의 인증정보와 AI 권한은 유지됩니다. 실제 서버의 데이터나 컨테이너는 이전하지 않습니다. 미리보기 후 대상이 바뀌면 다시 확인해야 합니다.
- **운영 → 장애 원인 분석**에서 장애를 고릅니다. 관련 활동과 경보, 배포 이력과 시간별 지표를 확인합니다. Loki 연결을 선택하면 장애 전후 15분의 로그 표본도 섞어 봅니다. 표시된 항목은 원인 후보입니다.
- **운영 → 이미지 변경과 복구 계획**은 Docker·Portainer에서 조회한 이미지 및 다이제스트와 입력한 목표 버전을 비교합니다. 서버마다 최신 계획 한 개를 보관하며 실행이나 롤백은 직접 관리합니다. **구성 변경 이력과 서버 비교**에서 항목별 또는 줄 단위로 비교합니다.
- **운영 → 전력 사용량과 요금**은 Shelly가 보고한 누적 전력량을 일별로 비교합니다. 기본 단가는 150원/kWh이며 입력한 단가를 사용한 단순 추정입니다. 계량기 값이 감소한 구간과 세금·기본료는 제외합니다.
- **운영 → 정기 운영 보고서**에서 7일 또는 30일 주기를 켜면 즉시 한 번 생성합니다. 이후 가동률과 장애 표본, 경보를 모은 보고서를 주기에 맞춰 만들며 최대 12회까지 보관합니다.
- **자동화 → 시각적 자동화 → 단계별 실행**은 시작 전에 멈춥니다. 실행 기록에서 변수, 현재 단계, 이전 실행을 확인하고 한 단계 실행, 계속 실행, 중단, 실패 지점부터 재시도를 선택합니다. 실제 동작이 발생합니다. 외부 요청이 이미 처리되었을 수 있으므로 재시도 전에 확인하세요.
- **상태 → 저장량과 위젯 성능 · 연결 검사**에서 계정 문서가 차지하는 크기 추정치와 사용처가 확인되지 않은 연결, 북마크 미배치 위젯을 봅니다. 연결별 최근 200번의 표준 원격 조회를 바탕으로 지연과 오류율을 표시합니다. 위젯 ID를 보내는 조회에만 개별 표본이 생깁니다. 검사 시 짧은 캐시가 사용될 수 있습니다.
- **배치 → 설정 비교와 선택 복원**은 독 설정의 변경 전 값을 최대 8회 보관합니다. 바뀐 항목을 비교하고 필요한 그룹만 되돌립니다.
- **운영 → 자동 백업과 보관**에서 암호, 1·7·30일 주기, 보관 개수 1~10개를 지정합니다. 암호화한 통합 백업을 같은 데이터베이스에 저장하므로 별도 장소에도 내려받으세요. 예약 실행용 암호는 서버 암호화 키로 보호하며 원본 12 MiB까지 지원합니다. 계정 파일, 이미지와 연결 비밀값은 제외합니다. [수동 백업과 선택 복원](dashboard-backup.md#선택-복원과-진단)에서 계정 파일을 포함할 수 있습니다.

[데이터 구조](../../backend/app/modules/hub/content/forge.py)와 [운영 API](../../backend/app/modules/hub/portability/lab.py)는 계정별로 저장됩니다. PostgreSQL에서 설정과 문서는 `dock_records.data` JSONB를 사용합니다. 비밀값과 암호화 백업은 별도 열에 저장합니다.

## 서비스 연동

**설정 → 서비스 연동**에서 등록하고 위젯 추가 화면에서 선택하세요. 아래는 이 프로젝트에서 사용하는 조회 범위입니다. 실제 서버의 API 버전, 인증 방식, 권한, 페이지 제한에 따라 표시 값이 달라질 수 있습니다. 외부 서버는 예시 응답으로 검증했습니다. 기본 주소에 인증정보를 붙이지 마세요.

| 연동 | 인증 입력 | 표시 항목 또는 입력 형식 |
| --- | --- | --- |
| [Cockpit](https://docs.cockpit-project.org/cockpit-guide/latest/guide/https.html) | 선택적 Bearer | /ping 응답과 지연 시간 |
| [Webmin](https://github.com/webmin/authentic-theme/blob/master/sysinfo.cgi) | 선택적 Bearer | 로그인 화면 도달 여부와 지연 시간 |
| [CasaOS](https://github.com/T3lluz/CasaOSWidget) | JWT | /v1/sys/utilization의 CPU와 메모리 사용률 |
| [Cosmos Cloud](https://docs.cosmos-cloud.io/guides/servapps/) | Bearer 토큰 | /cosmos를 포함한 주소에서 ServApps 상태 조회 |
| [Harvester](https://docs.harvesterhci.io/v1.8/api/list-virtual-machine-for-all-namespaces/) | Kubernetes 토큰 | KubeVirt 가상 머신 수와 실행 상태 |
| [Grafana Alloy](https://grafana.com/docs/alloy/latest/reference/http/) | 선택적 Bearer | 준비 상태와 제공되는 구성요소 지표 |
| [VictoriaLogs](https://docs.victoriametrics.com/victorialogs/querying/index.html) | 선택적 Bearer | 최근 한 시간의 전체 로그와 오류 문구 수 |
| [SigNoz](https://signoz.io/docs/userguide/alerts-management/) | API 키 | 규칙과 발생한 경보 수 |
| [Woodpecker CI](https://woodpecker-ci.org/api) | API 토큰 | 사용자가 볼 수 있는 저장소와 활성 상태 |
| [Drone CI](https://docs.drone.io/api/user/user_repos/) | API 토큰 | 저장소와 활성 상태 |
| [GitLab Runner](https://docs.gitlab.com/api/runners/) | GitLab 토큰 | 접근 가능한 러너 중 최대 100대의 온라인·일시정지 상태 |
| [Restic](https://restic.readthedocs.io/en/latest/075_scripting.html) | 선택적 Bearer | restic snapshots --json 결과 |
| [Kopia](https://kopia.io/docs/reference/command-line/common/snapshot-list/) | 선택적 Bearer | kopia snapshot list --json 결과 |
| [BorgBackup](https://borgbackup.readthedocs.io/en/latest/usage/repo-list.html) | 선택적 Bearer | borg repo-list --json 결과 |
| [Tautulli](https://github.com/Tautulli/Tautulli/wiki/Tautulli-API-Reference/f309e7e0a51b31a5d18b839bf6f4830716cd9390) | API 키 | 재생과 변환 수 및 대역폭 |
| [ErsatzTV](https://ersatztv.org/docs/networking/) | 선택적 Bearer | M3U 채널과 그룹 수 |
| [Kanboard](https://docs.kanboard.org/v1/api/project_procedures/) | API 토큰 | JSON-RPC 프로젝트 및 활성 상태 |
| [Plane](https://developers.plane.so/api-reference/v2/projects/list-projects) | API 키 | 워크스페이스 슬러그를 지정해 프로젝트와 보관 상태 조회 |
| [Firefly III](https://github.com/firefly-iii/firefly-iii/blob/main/routes/api.php) | 액세스 토큰 | 자산 계좌 수와 통화 종류 수 |
| [Homebridge](https://github.com/homebridge/homebridge-config-ui-x/wiki/API-Reference) | Bearer 토큰 | 하위 브리지와 실행 상태 |
| [openHAB](https://community.openhab.org/uploads/short-url/gY4llL6mI9D3NcNAn2HObgGC2tw.pdf#page=104) | API 토큰 | 등록한 장치의 연결과 오프라인 상태 |
| [Shelly](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Shelly/) | 선택적 Bearer | Gen2 장치의 순간 전력과 누적 전력량 |
| [NetBox](https://netboxlabs.com/docs/netbox/integrations/rest-api/) | API 토큰 | 장비 전체 수와 첫 100건의 활성 장비 및 사이트 수 |
| [Headscale](https://github.com/juanfont/headscale/blob/main/docs/ref/api.md) | API 키 | v1 노드 수와 온라인 상태 |

Restic, Kopia, BorgBackup은 백업 작업이 만든 목록 JSON을 접근 제한된 HTTP(S) 위치에서 읽습니다. 별도 서버 주소와 파일명만 입력하세요. 스냅샷 수와 마지막 백업 이후 경과 시간을 표시합니다. 웹 화면에서 백업 실행 파일을 호출하지 않습니다. Cockpit과 Webmin은 서비스 응답 상태 확인용입니다.

기존 연결 중 Vikunja는 기한을 넘긴 미완료 항목, Audiobookshelf는 가져온 도서 중 가장 긴 재생 시간을 추가했습니다. Proxmox Backup Server와 UniFi는 기존 연결을 그대로 사용합니다.

[서비스별 조회 코드](../../backend/app/modules/sources/fleet.py) · [위젯 카탈로그](../../frontend/src/modules/sources/list.ts) · [검증 코드](../../backend/tests/test_lab.py)
