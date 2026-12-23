# 프로젝트 구조

[문서 목록](../README.md) · [개발과 테스트](setup.md) · [API](api.md) · [모듈 추가](modules.md)

## 기능에서 코드 찾기

| 작업 | 화면과 진입점 | 서버 |
| --- | --- | --- |
| 로그인, 세션과 홈 | [App.tsx](../../frontend/src/app/App.tsx) · [Home.tsx](../../frontend/src/app/Home.tsx) | [API](../../backend/app/api/) · [서비스](../../backend/app/services/) |
| 북마크와 탭 | [bookmarks](../../frontend/src/features/bookmarks/) · [하단바](../../frontend/src/features/statusbar/) | [기본 데이터](../../backend/app/data/startpage.json) |
| 독 편집과 배치 | [독 센터](../../frontend/src/features/dock/center/HubLayer.jsx) · [홈 배치](../../frontend/src/features/dock/layout/HomeLayout.jsx) | [독 센터 등록](../../backend/app/modules/hub/module.py) · [대시보드](../../backend/app/dashboard/) |
| 서비스 연결 | [연동 등록](../../frontend/src/features/integrations/providers.ts) · [설정 화면](../../frontend/src/features/settings/sections.tsx) | [연결 관리](../../backend/app/integrations/) · [연동 모듈](../../backend/app/modules/) |
| 위젯 추가 | [렌더러 등록](../../frontend/src/features/widgets/registry.ts) · [위젯별 구현](../../frontend/src/modules/) | [모듈 탐색](../../backend/app/modules/registry.py) · [모듈 계약](../../backend/app/modules/base.py) |
| 앱과 음악 | [앱 목록](../../frontend/src/features/apps/catalog.ts) · [음악 플레이어](../../frontend/src/features/music/PlayerHost.jsx) | [개인 앱](../../backend/app/modules/personal/) · [미디어](../../backend/app/modules/hub/workspace/desk_media.py) |

## 프론트엔드 구조

```text
frontend/
├── src/
│   ├── main.tsx        # React, 라우터, QueryClient와 전역 스타일
│   ├── app/            # 세션, 로그인, 화면 전환과 홈
│   ├── features/       # 화면과 기능별 UI, 로직, 스타일
│   ├── modules/        # 자동 등록되는 서비스와 위젯
│   ├── shared/         # 공통 UI, 훅, API, 테마와 유틸리티
│   └── assets/         # 코드에서 가져오는 폰트와 아이콘
├── public/             # 정적 파일과 PWA
├── tests/              # Node 단위 테스트
└── e2e/                # Playwright 브라우저 테스트
```

[features](../../frontend/src/features/)에서 사용자에게 보이는 기능부터 찾습니다.

- 홈 구성은 `dock`, `bookmarks`, `statusbar`, `backgrounds`, `search`가 담당합니다.
- 캘린더는 `calendar`, 음악과 재생목록은 `music`, 앱 목록과 공통 편집기는 `apps`에 있습니다.
- 위젯 편집과 배치는 `widgets`, 서비스 연결과 제작기는 `integrations`, 계정·관리자 화면은 `settings`에 있습니다.
- 문서와 협업은 `workspace`, 앱 제작은 `studio`, 서버 상태와 배포 관리는 `operations`에서 다룹니다.

기능 전용 컴포넌트, 훅과 스타일은 그 기능의 디렉터리에 같이 둡니다. 여러 기능에서 재사용하는 코드는 [shared](../../frontend/src/shared/)에 둡니다. `shared`에서는 `app`, `features`, `modules`에 직접 의존하지 않습니다. ESLint가 이 방향의 import를 검사합니다. 공통 테마와 컨트롤 스타일은 `main.tsx`에서 한 번 불러옵니다. 신규 계정의 기본값은 서버의 `startpage.json`에서 읽습니다.

## 백엔드 구조

```text
backend/
├── app/
│   ├── main.py       # FastAPI 앱 구성·시작·상태 확인
│   ├── cli.py        # 운영자용 계정 복구 명령
│   ├── api/          # HTTP 엔드포인트와 인증·권한 의존성
│   ├── modules/      # 모듈 계약, 자동 탐색, 서비스별 라우터와 위젯
│   ├── integrations/ # 사용자 소유 연결의 저장과 인증 정보 교체
│   ├── dashboard/    # 카탈로그, 탭 소유권, 레이아웃 트랜잭션
│   ├── schemas/      # 요청 데이터 검증
│   ├── services/     # 인증·북마크·프록시·모니터링 로직
│   │   └── media/    # GIF 저장·검색·제공처·최적화·사용 한도
│   ├── db/           # DB 연결·모델·데이터 이전
│   ├── core/         # 암호화·비밀번호·인증 코드 처리
│   └── data/         # 새 사용자에게 제공할 기본 데이터
├── tests/
├── Dockerfile
└── requirements.txt
```

`backend/`를 작업 디렉터리로 사용합니다. 내부 모듈은 `app.*` 절대 경로로 가져오며, API 모듈 간에 공통 기능을 가져오는 대신 `services/`를 통해 공유합니다.


[모듈 등록 규격과 예제](modules.md) 및 [데이터 이전 기록](../history/refactoring.md)을 참고하세요. 한 React 루트에서 로그인, 홈, 대시보드, 설정과 Proxmox 제어 패널을 렌더링합니다. 각 설정 화면은 메뉴를 선택할 때 불러옵니다. TanStack Query가 서버 조회 결과를 공유하고 Zustand가 테마를 관리합니다. 중첩된 입력값과 업로드 진행 상태는 각 편집기 안에서 Valtio와 React의 `useSyncExternalStore`로 관리합니다.

### 독 센터의 서버 코드

[hub](../../backend/app/modules/hub/)의 `module.py`에서 라우터, 위젯과 작업을 등록합니다. `schemas.py`는 공통 설정을 검증하고 `worker.py`는 주기적으로 실행할 작업과 이벤트를 다룹니다.

| 하위 패키지 | 담당 기능 |
| --- | --- |
| `automation` | 자동화 흐름, 작업 예약, 메일과 알림 |
| `content` | 자료 보관함, 문서 읽기와 OCR, AI, 연구와 학습 |
| `infrastructure` | 서버 자산, 상태 공개, 배포와 원격 제어 |
| `integrations` | 외부 연결, 검사와 사용자 정의 패키지 |
| `personal` | 개인 기록, 생활 관리와 컬렉션 |
| `portability` | 내보내기, 가져오기, 백업과 복구 |
| `teams` | 프로젝트, 요청과 검토, 공유 권한 |
| `workspace` | 독 상태, 작업 이력, 미디어와 브라우저 확장 |

[브라우저 확장 원본](../../backend/app/modules/hub/workspace/extension/)은 내려받기 API와 Chromium 검사에서 함께 사용합니다.

독립된 서비스 제공자는 `backend/app/modules/<id>/`와 `frontend/src/modules/<id>/`에 추가합니다. 양쪽 등록 규칙과 코드 예시는 [모듈 추가 안내](modules.md)를 참고하세요. GIF 처리 코드는 [미디어 서비스](../../backend/app/services/media/)에서 관리합니다.

## 배포 파일과 리소스

루트의 `docker-compose.yml`은 GHCR 이미지를 사용하고 `compose.build.yml`은 소스 빌드를 추가합니다. [선택 구성](../../deploy/README.md)은 기본 파일과 함께 사용합니다. 초기 환경변수는 [init-env.sh](../../scripts/init-env.sh)로 준비합니다.

소스에서 쓰지 않는 기본 배너·아이콘 웹폰트·중복 TTF는 제거했습니다. 메뉴 배경 파일은 비공개 Garage/S3에, 소유권·출처·저장 경로는 DB에 보관합니다. 이전 DB 파일도 이관 전까지 읽을 수 있습니다. 아이콘은 SVG를, 글꼴은 WOFF2를 사용합니다. 이전 백업을 읽기 위한 배너 식별자 검증은 유지합니다. [스토리지 운영 안내](../operations/storage.md)


## 북마크와 위젯의 저장 구조

| 구분 | PostgreSQL 저장 방식 |
| --- | --- |
| 북마크 위젯 배치 | `dock_bookmark_layouts.tiles` JSONB에 위치, 크기, 앱 또는 위젯 ID를 저장합니다. 계정 ID와 버전은 별도 컬럼입니다. |
| 기기별 배치 | `dock_device_grids.tiles` JSONB를 사용합니다. 사용자 ID와 기기 종류가 복합 기본 키입니다. |
| 독 센터 | `dock_hubs.settings` JSONB에 폴더, 스마트 북마크, 스택, 프리셋, 템플릿, 플러그인, 팔레트와 표시 설정을 저장합니다. Discord 웹훅은 별도 암호화 컬럼에 보관합니다. |
| 측정과 자동화 | `dock_probes.config`, `state`, `history`는 JSONB입니다. 다음 실행 시각, 동시 실행을 구분하는 값과 계정 ID는 별도 컬럼입니다. |
| 알림과 활동 | `dock_events`에 수신 계정, 기기, 시각, 유형, 메시지, 링크와 확인 여부를 저장합니다. 30일이 지난 행은 백그라운드에서 정리합니다. |
| 위젯 탭 | `dock_widget_instances.config`와 `layout`은 JSONB입니다. 위젯 종류, 소유자, 단일 연결 ID는 별도 컬럼입니다. 여러 서버를 조합하는 커스텀 위젯은 `config.blocks`에 항목별 연결 ID를 저장하며 저장과 조회 시 소유권을 검사합니다. |
| 서비스 | `dock_service_integrations.config`와 `result`는 JSONB입니다. 토큰은 암호화해 `token_encrypted`에 보관합니다. |
| 앱 | 기록을 서버에 저장하는 25개 앱은 `dock_app_documents.records` JSONB를 사용합니다. 파일 처리와 음악 재생은 브라우저에서 실행합니다. |

[배치 저장](../../backend/app/dashboard/bookmarks.py)은 사용자 행을 잠그고 직전에 읽은 버전을 확인합니다. 앱과 서비스가 같은 그리드에 들어가도 상세 설정이나 인증 정보는 배치에 복사하지 않습니다. 계정의 기존 서버 배치가 비어 있고 아직 저장 이력이 없을 때만 브라우저의 이전 배치를 가져옵니다. 사용자가 배치를 모두 지워도 저장 버전은 유지됩니다.
