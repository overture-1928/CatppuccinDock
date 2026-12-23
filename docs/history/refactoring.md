# 모듈형 대시보드 이관 기록

## 변경 전 조사와 기능 보존 목록

현재 배포 단위는 Nginx 정적 파일, FastAPI, PostgreSQL, Garage다. Compose, PWA 범위, 프록시 하위 경로, 기존 암호화 키와 쿠키를 유지한다. CI는 checks, quality, browser-tests, release-verification에서 이미지 빌드, 정적 검사, 실제 스택 브라우저 테스트와 출시 검사를 분리한다.

| 범위 | 현재 구현과 계약 | 회귀 확인 |
|---|---|---|
| 로그인과 권한 | App.vue, LoginView, auth, oidc, account, account_sessions, admin, groups | 최초 설정, 로그인 실패, TOTP와 복구 코드, SSO, 로그아웃, 기기, 역할과 그룹 |
| 홈 | HomeView, BookmarkShelf, PortalSearch, QuickAddDialog, portal, bookmark_tools | 탭·카테고리·북마크 CRUD, 정렬과 실행 취소, 즐겨찾기, 최근 사용, 검색과 단축키 |
| 표시 | useTheme, preferences, BackgroundArtwork, PWA | 양쪽 테마, 모바일, 모션, 출처, GIF 검색, 이미지와 아이콘 업로드, 설치 |
| 설정 | AdminView, navigation, library, media_settings | 세부 메뉴, 설정 검색, 공유 권한과 그룹, 저장 한도 |
| 저장 | db/migrations, services/media, backups, trash | 기존 DB 파일 읽기, S3, JSON 및 암호화 백업, 가져오기, 휴지통 |
| 외부 연동 | main.py 직접 라우터 등록, background_jobs, monitoring, integrations, proxy, proxy_sync, weather, footer | 사용자별 Proxmox와 제어 확인, 프록시 변경 검토, 상태 조회, 날씨·시계·지표와 하단바 순서 |

기존 API 라우터의 HTTP 작업 127개를 유지한다. 로그인 세션으로 사용자를 결정하고 쓰기 요청은 X-CatppuccinDock 헤더를 요구한다. 공개 링크는 개인별 접근 가능 항목만 반환한다. Proxmox는 관리자도 다른 사람의 서버를 조회할 수 없다. 제어 작업은 기존 권한 재확인과 일회성 확인, IntegrationTask 이력을 거친다.

## 구현 순서와 위험

1. 기존 unittest, Node 테스트와 브라우저 시나리오를 기준으로 삼는다. 특히 Proxmox 브라우저 검사는 데스크톱 패널의 가로세로 비율 8 대 3을 요구한다.
2. 앱 안의 모듈 등록 파일에서 라우터, 작업, 위젯 정의를 모은다. 기존 API와 서비스의 import 경로는 호환성을 유지한다. ServiceIntegration은 개인 서버, ProxySource와 FooterMetric은 관리자 관리 대상으로 소유권이 다르다. 기존 테이블과 암호화 토큰을 재사용한다.
3. 기동 시 PostgreSQL advisory lock과 단일 트랜잭션 안에서 현재 JSON 12개를 검사하고 JSONB로 변환한다. 위젯은 사용자와 연동을 참조한다. 삭제, 휴지통과 백업 복원 경로도 함께 갱신한다. 다중 브라우저의 오래된 저장은 거부한다.
4. React와 strict TypeScript로 앱 진입점, 세션, 라우팅과 대시보드를 이관한다. 기존 화면을 단계적으로 교체하고 동작 확인 전에는 Vue 의존성을 유지한다.
5. 서버가 허용한 위젯 정의와 빌드에 포함된 렌더러를 대조한다. 북마크와 독립된 그리드에서 인스턴스를 관리한다.
6. Proxmox, 프록시, 모니터링과 날씨에 기존 권한 검사와 캐시를 재사용한다. 조회 전용 위젯을 추가해도 제어 권한이 생기지 않는다.
7. SQLite, 별도 PostgreSQL, 브라우저 및 기존 CI 검사를 구분한다. 실제 서비스나 스토리지 없이 검증한 범위를 명시한다.

## 적용한 변경과 남은 범위

- FastAPI는 내장 모듈의 라우터와 수명 주기, 작업, 설정 메뉴를 등록한다. 외부 서비스 라우터는 `app/modules/`로 옮겼다. 공통 네트워크, 인증, 상태 확인 및 기존 서비스 로직은 `app/services/`에서 재사용한다. 테스트의 패치 대상은 이동한 라우터 경로로 맞췄다.
- Proxmox를 사용하는 개인 연결은 `app/integrations/store.py`에서 공급자와 소유자 범위를 적용한다. 프록시와 하단 지표는 관리자 소유 모델을 유지한다. 연결 테스트·TLS·시간 제한·장애 처리는 공급자별 서비스가 맡는다. 같은 Proxmox 연결의 여러 위젯은 React Query 키와 PostgreSQL의 갱신 기한을 공유한다.
- 로그인, 홈, 검색, 하단바, 북마크 및 배경 편집, 모든 설정과 Proxmox 제어를 React로 구현했다. React Router로 경로를 구분하고, TanStack Query로 조회 결과를 공유한다. Zustand는 전역 테마, Valtio는 편집 중인 로컬 상태, Zod는 포털과 위젯 등의 API 응답 검증에 사용한다. React에서 대화상자와 정렬을 처리하며 Vue 런타임과 빌드 플러그인을 제거했다.
- 앱 진입점과 홈, 북마크 편집기, Proxmox 제어 패널, 설정 탐색, 대시보드와 공통 훅은 strict TypeScript로 검사한다. 일부 설정 폼, 배경, 검색과 하단바는 React JSX로 작성해 ESLint와 브라우저 검사 대상이다. JSX 파일의 정적 타입 검사는 남아 있다.
- 대시보드에는 Proxmox 6종, 북마크 상태, 하단 지표, 프록시 변경 감지, 날씨를 등록했다. 제어는 [Proxmox 상세 패널](../../frontend/src/features/integrations/proxmox/ProxmoxPanel.tsx)에서 대상과 작업을 확인한 뒤 수행한다. 위젯 설정은 등록된 스키마로 작성한다. 복잡한 연결 설정은 개별 편집기를 사용한다. 스키마 버전이 다른 위젯은 보존되며 버전별 변환 코드는 해당 모듈 업그레이드 전에 추가해야 한다.
- 계정별 쓰기 잠금, 갱신 시각과 DB 기반 작업 선점 방식을 유지했다. 두 독립 DB 세션이 같은 하단 지표를 선점할 때 한 번만 수집하는 테스트가 있다. 모든 작업을 실제 다중 컨테이너로 검증한 상태는 아니다. 로컬 프로세스의 작업 큐와 요청 제한, 미디어 처리 한도는 다중 복제본 배포 전에 재검토해야 한다.

## 데이터와 권한

개인 대시보드는 `dock_widget_instances.user_id`로 조회한다. 기동 시 기존 `tab_id`의 NOT NULL 제약을 풀고 같은 사용자의 위젯을 탭 순서대로 배치한다. 다음 탭의 위젯이 앞 배치에 겹치면 해당 묶음의 y 좌표를 내려 공간을 확보한다. 위젯 ID와 서버 연결은 유지하고 `tab_id`는 NULL로 비운다. 다시 기동하면 이전을 마친 행은 건너뛴다. 북마크 탭의 삭제와 복원은 개인 대시보드에 영향을 주지 않는다. 기존 v1의 탭별 백업은 계정 단위로 합치며 새 v2 백업의 `widgets`는 문서 최상위에 있다. 가져올 때 연결과 지표를 현재 계정으로 다시 검사하며 사용할 수 없는 ID는 비운다. 비활성 모듈의 등록된 설정은 검증 후 복원한다. 코드 자체가 없거나 지원하지 않는 설정 버전이 있으면 가져오기를 중단한다. 이전 앱에서 신규 백업의 추가 필드를 거부할 수 있으므로 업그레이드 전 백업을 별도로 보관한다.

PostgreSQL에서 위젯의 `layout`과 `config`는 JSONB다. 기존 설정·개인 환경·배경 출처·프록시 설정 및 미리보기·휴지통·동기화 목록·하단 지표·서비스 연결의 JSON 열 12개도 JSONB로 변환한다. 정확한 열은 [LEGACY_JSON](../../backend/app/db/migrations.py)을 따른다. SQLite는 테스트용 JSON을 사용한다. SQLAlchemy의 MutableDict와 MutableList는 최상위 변경을 추적한다. 중첩 수정은 깊은 복사본을 만든 뒤 루트 값을 다시 할당한다.

사용자 비밀번호, 세션, 2FA, 연결 토큰을 위젯 설정에 넣지 않는다. 기존 토큰은 암호화 열에 남는다. 카탈로그는 현재 사용자에게 허용한 표시 이름과 ID만 제공한다. 제어 API에서 권한과 일회성 확인을 다시 검사한다. 자세한 내용은 [인증](../guides/authentication.md), [위젯 API](../development/api.md#동적-대시보드), [모듈 개발](../development/modules.md)을 참고한다.

## 업그레이드와 롤백

1. 이전 이미지 태그 또는 다이제스트와 Compose 설정을 기록한다. 운영 환경과 분리된 사본으로 이전을 예행한다. 동일한 프로젝트명과 볼륨 경로를 사용해야 기존 데이터를 찾을 수 있다. 기존 `.env`와 암호화 키를 유지하고 시크릿 생성 스크립트를 다시 실행하지 않는다.
2. 쓰기 요청을 차단하고 모든 앱 복제본을 정지한다. 다음 예시는 기본 Compose 설치에서 DB를 백업한다. 백업 경로는 저장소 밖의 접근이 제한된 새 디렉터리를 사용한다.

```bash
umask 077
backup_dir=$(mktemp -d "$HOME/dock-before-upgrade.XXXXXXXX")
docker compose stop frontend backend
docker compose exec -T database sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$backup_dir/dock.dump"
docker compose exec -T database pg_restore --list < "$backup_dir/dock.dump"
```

3. [스토리지 백업](../operations/storage.md#백업복원)에 따라 Garage를 정지하고 메타데이터 및 데이터 볼륨을 함께 보관한다. 외부 S3라면 DB와 같은 시점의 객체 사본을 확보한다. 환경변수와 키도 별도로 안전하게 보관한다. 덤프 목록 확인에 더해 별도 빈 DB에 실제로 복원해 본다.
4. JSONB 변환은 해당 테이블에 배타 잠금을 잡고 다시 쓸 수 있다. 작업 시간과 디스크 및 WAL 여유를 확보한다. JSONB에서는 키 순서와 공백이 바뀌고 중복 키는 마지막 값만 남는다. 변환할 수 없는 문자열이나 숫자, 예상 외 타입과 서버 기본값은 마이그레이션을 실패시킬 수 있다. 이 경우 원인을 사본에서 조사한다.
5. 미게시 소스는 아래처럼 두 Compose 파일을 사용한다. 기존 설치의 프로젝트명과 데이터 연결 설정을 유지한다. 기본 Compose만 사용하면 배포된 레지스트리 이미지를 사용한다. 레지스트리 배포 시에는 변경이 포함된 버전을 고정한다.

```bash
docker compose -f docker-compose.yml -f compose.build.yml config --quiet
docker compose -f docker-compose.yml -f compose.build.yml up -d --build
docker compose -f docker-compose.yml -f compose.build.yml ps
docker compose -f docker-compose.yml -f compose.build.yml logs --tail=80 backend
```

6. 첫 백엔드 기동에서 트랜잭션 단위 PostgreSQL advisory lock을 잡고 테이블 생성, 기존 열 검사, JSONB 변환과 데이터 이전을 수행한다. 이미 변환된 열은 건너뛴다. `/api/health`와 로그인, 사용자별 탭·북마크·그룹 수, 이미지 및 아이콘 조회, 개인 연동, 위젯 저장과 재시작 후 복원을 확인하고 트래픽을 연다.
7. 롤백할 때는 새 앱을 중지하고 장애 시점 DB·객체 사본부터 보존한다. 이전 스냅샷을 별도 빈 DB와 스토리지에 복구하고 같은 시점의 키와 이전 버전 이미지로 기동해 확인한다. 이후의 신규 쓰기는 이전 스냅샷에 없으므로 필요한 변경은 먼저 대조한다. 볼륨 삭제나 운영 DB 초기화는 하지 않는다.

열 타입만 되돌리는 시험에는 새 백엔드의 아래 함수를 사용할 수 있다. 이 함수는 기존 12개 열만 대상으로 하며 새 위젯 테이블과 백업 포맷, JSON 원본 표기까지 되돌리지는 않는다. 새 앱을 기동하면 JSONB 변환이 다시 실행된다. 전체 복구에는 위 스냅샷 절차를 따른다.

```python
from app.db.migrations import convert_documents
from app.db.session import engine

with engine.begin() as connection:
    convert_documents(connection, downgrade=True)
```

## 이번 이관의 검증 범위

- 기존 OpenAPI 경로 104개의 작업 정의를 이관 전 사본과 비교했다. 새 경로는 카탈로그와 탭별 대시보드 두 개다.
- Python 3.12에서 SQLite 및 PostgreSQL 17 전용 검사를 포함한 백엔드 258개, 배포 스크립트 46개가 통과했다. JSONB 검사는 임시 스키마에서 기존 12개 열을 JSON으로 되돌린 뒤 중첩 데이터와 한글을 넣고 두 번 업그레이드했다. 운영 덤프로 측정한 시간이나 무중단 이전을 보장하지 않는다.
- 프런트 단위 검사 26개, ESLint, 타입 검사, Vite 빌드, Ruff, 배포 소스 검사, actionlint 및 Compose 설정 세 가지를 검증했다. 별도 사본에 [예제](../development/modules.md)를 적용해 경로 등록과 클라이언트 번들 포함을 확인했다.
- Docker Compose로 로컬 소스 이미지를 빌드했다. 별도 프로젝트의 Nginx, FastAPI, PostgreSQL 17과 Garage에서 Chromium 시나리오 13개가 통과했다. 관리자 메뉴 17개 진입, 북마크 생성·수정과 검색, 테마·달력, GIF 저장, 위젯 편집과 동시 수정 충돌, Proxmox 카드 정렬·제어 확인·모바일 표시를 포함한다. 날씨와 일부 미리보기, 원격 Proxmox 조회·제어 응답은 테스트용 응답을 사용했다. 별도 환경에서 실제 서버 제어와 외부 인증 제공자 연동을 확인해야 한다.
- code-server의 실제 로컬 프록시에서 `/proxy/8090/`과 `/proxy/8090/admin/`에 접속했다. 1440px와 390px에서 초기 설정 화면이 열렸고 요청 오류와 가로 넘침이 없었다. 별도 로컬 프록시로도 code-server의 경로 제거와 Host 헤더를 재현했다. Vite 클라이언트와 `main.tsx`가 200을 반환했고 임시 모듈 변경이 웹소켓으로 반영됐다.
- 공개 도메인의 인증 세션, GitHub 호스팅 러너, 운영 데이터 사본 복구는 검증 범위에서 제외했다. 실제 업그레이드 전에 위 백업·복원 절차를 예행한다.

## 홈과 개인 연동 확장

- [Home.tsx](../../frontend/src/app/Home.tsx), [home.css](../../frontend/src/shared/styles/home.css), [useTabSwipe.ts](../../frontend/src/shared/hooks/useTabSwipe.ts)에서 최초 클론한 `8f06876`의 패널, 배경, 카테고리와 하단바 디자인을 React로 복원하고 좌우 드래그 이동을 유지했다. 순서 편집 중에는 탭 넘기기를 비활성화한다.
- [Dashboard.tsx](../../frontend/src/features/widgets/Dashboard.tsx)와 [Editor.tsx](../../frontend/src/features/widgets/Editor.tsx)에서 상단 메뉴, 서비스별 위젯 선택과 서버 등록을 처리한다. 상단 메뉴에서 메모를 바로 작성할 수 있고 위젯 추가는 편집 모드에서 제공한다. 상단 메뉴를 숨기면 추가 도구는 하단바 편집 영역으로 이동한다. 하단바의 개인 숨김과 선택형 타이머는 기존 사용자별 설정에 저장한다. 이전에 저장한 위젯의 ID, 배치, 연결과 버전 규칙은 유지한다.
- [Home.tsx](../../frontend/src/app/Home.tsx)에서 즐겨찾기와 최근 사용 중 선택한 보기를 관리한다. 탭을 전환할 때 북마크 목록을 다시 만들어도 선택이 유지된다. 새로고침 시 브라우저에 계정별로 저장한 값을 불러온다.
- [조회 연동](../../backend/app/integrations/readings.py)에서 사용자 소유권을 확인하고 서비스 자격 증명을 암호화한다. 조회 결과를 기록하기 전에 연결 버전을 재확인한다. [전송 코드](../../backend/app/integrations/transport.py)는 DNS 결과를 검증하고 TCP 연결이 실패하면 검증한 다음 주소를 시도한다. 인증 요청을 보낸 뒤에는 자동 재전송하지 않는다.
- [등록 방법](../development/modules.md#조회-전용-연동과-메모)에 따라 Prometheus, AdGuard Home, Jellyfin, Uptime Kuma와 개인 메모를 추가했다. 환경변수 추가는 없다. 이전 탭별 버전으로 롤백하려면 앱 교체 전에 확보한 DB 백업을 함께 복원한다. 기존 프로젝트명, 볼륨, 암호화 키를 유지하고 백엔드와 프런트엔드를 함께 빌드해 교체한다. 이전 JSON 버전에서 업그레이드할 때는 위의 백업과 이전 절차를 따른다.
- [오늘 탭](../../frontend/src/modules/personal/Today.tsx)에 계정별 할 일과 나중에 보기, 북마크 상태를 연결했다. 시작 시 `dock_today_tasks`와 `dock_saved_bookmarks`를 생성한다. 기존 데이터는 옮기지 않는다.
- [위젯 상세 보기](../../frontend/src/features/widgets/WidgetDetail.tsx)와 요약 카드가 같은 응답을 사용한다. 표시할 항목은 기존 위젯 설정의 `summary_fields`에 저장하며, 기존 위젯의 배치는 유지한다.
- 백엔드 271개(SQLite 268개와 PostgreSQL 전용 3개), 프런트엔드 단위 검사 26개, Chromium 28개가 통과했다. 마우스와 키보드로 리본 표시, 터치 화면에서 즐겨찾기를 유지한 채 나중에 보기 추가와 해제, 오늘 탭의 저장과 삭제, 요약 항목 변경, 마우스와 터치로 상세 보기 열기 및 닫기, 추가 요청 없이 상세 정보 표시를 확인했다. 브라우저 검사에는 한글 조합 입력과 검색어 중간 수정, 메모 저장 실패 후 재시도, 탭 전환과 새로고침 후 최근 사용 선택 유지도 포함한다. Docker 테스트 네트워크에서 실제 Prometheus에 즉시·구간 쿼리를 보냈다. Jellyfin, AdGuard Home, Uptime Kuma는 테스트용 HTTP 응답으로 조회와 표시를 확인했다. [메모와 서비스 위젯 배치 예시](../images/dock/home-widgets.png)에는 테스트 계정의 메모와 예시 지표를 사용했다. 실제 사용자 서버의 설치 버전, 권한과 네트워크 구성은 검증하지 않았다.

## 개인 도구와 관리 화면 확장

- [새 기능 사용법](../guides/features.md)에 30개 기능의 사용 경로와 예시를 정리했다. 홈의 빠른 실행은 클라이언트에서만 검색하고 메모와 할 일의 내용을 웹 검색 자동완성에 보내지 않는다.
- [데이터베이스 갱신](../../backend/app/db/migrations.py)은 기존 할 일에 기한과 중요 표시를 추가한다. 서비스 상태 이력은 대상당 30건으로 제한하고 관리자에게만 제공한다. JSON 백업에서 오늘 목록을 선택하면 문서 버전은 3이다.
- 백엔드 일반 검사 272개와 별도 PostgreSQL 검사 4개를 통과했다. PostgreSQL에서 기존 구조에 기한과 이력 필드를 추가한 뒤 다시 시작해 데이터를 확인했다. 프런트엔드 단위 검사 35개, 격리한 Compose 환경에서 Chromium 시나리오 33개를 통과했다. 모니터링 화면의 시계열 샘플과 외부 연동 응답은 테스트 데이터를 사용했다.
