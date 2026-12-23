# 모듈과 위젯 추가

[프로젝트 구조](architecture.md) · [대시보드 계약](api.md#동적-대시보드) · [테스트](setup.md) · [이전 절차](../history/refactoring.md)

모듈은 배포 이미지에 함께 포함한 신뢰하는 소스만 사용합니다. Backend는 시작할 때 `app/modules/*/module.py`의 `definition`을 탐색합니다. Frontend는 Vite 빌드 때 `src/modules/*/module.tsx`와 선택적인 `settings.tsx`를 찾습니다. 새 모듈을 추가하면 두 이미지를 다시 빌드하세요. DB에 저장된 문자열을 코드 경로나 URL로 실행하지 않습니다.

## 등록 규격

| 항목 | 규칙 |
|---|---|
| `Module` | [base.py](../../backend/app/modules/base.py)에 정의합니다. 고유한 소문자 ID와 이름, 계약 버전 1, 라우터, 위젯, 메뉴, 선택적인 설정 모델과 수명 주기 함수를 등록합니다. |
| `Widget` | 타입은 `모듈ID.이름`입니다. 기본 크기, 설정 모델, 정수 스키마 버전, 연결 필요 여부, 사용자별 소스 조회 함수, 관리자 전용 여부를 지정합니다. |
| `Renderer` | [contracts.ts](../../frontend/src/features/widgets/contracts.ts)에서 `schemaVersion`, `dataKey`, `load`, `render`를 정의합니다. 응답 데이터는 Zod로 검사합니다. 같은 결과를 쓰는 위젯은 동일한 캐시 키를 지정합니다. |
| `Section` | 서버에서 고유 메뉴 ID, 기본 위치와 관리자 여부를 선언합니다. 클라이언트의 `settings.tsx`는 같은 ID의 이름, 아이콘과 React 컴포넌트를 등록합니다. 서버의 `/api/navigation`이 허용한 항목만 표시합니다. |
| 설정 | 위젯 설정은 `Options`를 상속합니다. 허용된 필드만 받고 갱신 주기는 10~86400초입니다. 설정 버전이 다른 경우 표시와 임의 수정을 막습니다. 새 버전 배포 전에는 기존 설정 변환과 복원 테스트를 추가합니다. |

`DOCK_DISABLED_MODULES=weather,proxy`처럼 환경변수를 설정한 뒤 백엔드 컨테이너를 다시 생성하면 해당 라우터와 작업, 설정 메뉴, 카탈로그 항목이 제외됩니다. 기존 행은 유지합니다. 모든 복제본에 같은 값을 공급하세요. 해제할 때도 컨테이너를 다시 생성합니다.

## 실행 예제

내 계정의 북마크 개수를 표시하는 모듈입니다. 빈 `backend/app/modules/counts/__init__.py`를 만들고 다음 두 파일을 작성합니다. 앱 진입점이나 대시보드 코드를 수정할 필요가 없습니다.

### backend/app/modules/counts/module.py

```python
from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from app.api.dependencies import require_user
from app.db.models import Bookmark, User
from app.db.session import SessionLocal
from app.modules.base import Module, Widget

router = APIRouter(prefix="/api/counts")


@router.get("/bookmarks")
def bookmarks(user: User = Depends(require_user)):
    with SessionLocal() as db:
        count = db.scalar(select(func.count()).select_from(Bookmark).where(Bookmark.user_id == user.id))
        return {"count": count}


definition = Module(
    "counts", "내 통계", routers=(router,),
    widgets=(Widget("counts.bookmarks", "내 북마크 수"),),
)
```

### frontend/src/modules/counts/module.tsx

```tsx
import { z } from "zod";
import { request } from "../../shared/core/api";
import { Reading } from "../../features/widgets/Readings";
import type { Module } from "../../features/widgets/contracts";

const count = z.object({ count: z.number().int().nonnegative() });

export default {
  id: "counts",
  version: 1,
  widgets: {
    "counts.bookmarks": {
      schemaVersion: 1,
      dataKey: () => "bookmarks",
      load: (_, signal) => request("counts/bookmarks", count, { signal }),
      render: value => <Reading value={count.parse(value).count} unit="개" />,
    },
  },
} satisfies Module;
```

재기동 후 홈 하단바의 **연필 → 위젯 추가**에서 **내 북마크 수**를 추가합니다. 로그인 전 401, 사용자별 집계 분리, 동일 위젯 복제, 북마크 탭 전환 후 위젯 유지, 비활성화 후 재활성화를 검사하세요.

## 외부 연결을 사용하는 모듈

실제 연결 예제는 [Proxmox 모듈](../../backend/app/modules/proxmox/module.py), [등록·수정·테스트와 제어](../../backend/app/modules/proxmox/router.py), [클라이언트 렌더러](../../frontend/src/modules/proxmox/module.tsx)를 함께 참고합니다.

1. Grafana와 같은 신규 개인 연결은 공급자 ID로 `IntegrationStore("grafana")`를 생성합니다. 저장소는 이름·활성화 여부를 포함한 설정과 단일 token 필드를 전제로 합니다. 다른 인증 방식은 전용 암호화 저장 방식을 먼저 설계합니다. 사용자별 연결과 관리자 관리 소스의 접근 규칙은 분리합니다.
2. Pydantic 설정 모델에서 이름, 대상 주소, 갱신 간격과 허용 필드를 제한합니다. 라우터에서 `require_user` 또는 `require_admin`을 적용하고 쓰기 요청에는 `require_mutation_header`를 추가합니다. 사용자는 세션에서 결정합니다. DB 트랜잭션에서 사용자 행을 먼저 잠근 뒤 `store.owned(..., lock=True)`로 기존 연결을 검사합니다.
3. 저장 시 `store.save(db, user, row, payload, identity=("base_url",))`처럼 인증 대상이 바뀌는 필드를 지정합니다. 새 연결은 row에 None을 씁니다. 토큰은 별도 암호화 열로 저장합니다. 일반 설정, 로그, 오류, 캐시 키, 브라우저 응답에는 토큰을 넣지 않습니다. 삭제는 `store.remove`를 사용합니다.
4. `Module.settings`와 `Module.connections=store.choices`, 각 위젯의 `requires_integration=True`를 등록합니다. 위젯에는 서버가 발급한 연결 ID를 참조로 저장합니다. 지표처럼 별도 테이블의 객체를 선택할 때는 `Widget.sources`를 사용합니다. 두 조회 함수는 현재 사용자에게 허용한 ID와 표시 이름의 사전을 반환합니다. 실제 조회와 제어에서도 소유권과 활성화 상태를 매번 검사합니다.
5. 공급자 호출은 백엔드에 둡니다. [기존 클라이언트](../../backend/app/services/proxmox/client.py)의 대상 검증, 검증한 주소로의 연결, TLS 확인, 시간 및 응답 크기 제한을 재사용합니다. 쓰기 동작은 재시도 안전성과 확인 절차를 정합니다. 폴링은 DB에서 행을 잠그고 다음 실행 기한을 선점한 뒤 외부 I/O 전에 트랜잭션을 닫습니다. 설정 revision이 일치할 때만 결과를 기록합니다.
6. 위젯 표시 설정은 스키마로 생성합니다. 문자열, 숫자, 불리언, 열거형, URL, 문자열 열거형 배열, 객체와 배열을 지원합니다. 중첩 모델은 로컬 `$defs` 참조를 사용합니다. 원격 및 순환 참조를 허용하지 않습니다. 인증 정보 입력이나 제어 확인처럼 특수한 UI에는 [설정 등록 예](../../frontend/src/modules/proxmox/settings.tsx)의 형식으로 전용 화면을 연결합니다. 전용 화면은 `view`에 React 컴포넌트를 지정하거나 `editor(() => import("./Settings"))`로 메뉴를 열 때 불러올 수 있습니다.
7. 중복 등록, 잘못된 버전, 요청 실패와 시간 초과, 비밀값 비노출, 사용자 간 접근, 인증 대상 변경, 낡은 갱신 결과, 동시에 실행한 작업과 백업 복원을 테스트합니다. 백엔드 신규 테이블이 필요하면 기존 마이그레이션, 휴지통과 계정 삭제 경로도 검토합니다.

## 조회 전용 연동과 메모

[Prometheus](../../backend/app/modules/prometheus/module.py)와 [AdGuard Home](../../backend/app/modules/adguard/module.py)은 [공통 연결 처리](../../backend/app/integrations/readings.py)를 사용합니다. 모듈에 연결 설정과 위젯 옵션 모델, 고정 경로를 조회하는 수집 함수, 위젯과 메뉴 위치를 선언합니다. `identity`는 주소 외에 인증 대상 변경을 판단할 필드입니다. `parameters`에는 조회 결과를 바꾸는 옵션만 넣습니다. 예를 들어 PromQL 식과 기간은 조회 조건이고 단위와 소수 자릿수는 표시 옵션입니다. 조회 중 연결이 바뀌면 이전 결과를 버립니다.

클라이언트는 같은 모듈 폴더에 [service.ts](../../frontend/src/modules/prometheus/service.ts)로 이름, 아이콘, 설명, 주소 예시, 인증 방식을 선언합니다. [공통 등록 코드](../../frontend/src/features/integrations/providers.ts)는 모듈 폴더 이름을 ID로 사용합니다. 공통 입력 폼은 `none`, `api-key`, `optional-bearer`, `basic`을 지원합니다. [서비스 설정 섹션](../../frontend/src/features/integrations/section.tsx)과 [응답 검사와 렌더러](../../frontend/src/features/integrations/readings.tsx)를 조합합니다. 새 모듈의 `settings.tsx`에서 지정하는 `group: "integrations"`가 설정의 서비스 연동 그룹을 결정합니다. 전용 인증 양식이 필요하면 해당 모듈의 전용 편집기를 등록하세요.

[위젯 렌더러](../../frontend/src/features/widgets/contracts.ts)에 `summary`를 선언하면 설정창에 요약 항목 선택기가 생깁니다. `fields`에는 저장할 키와 사용자에게 표시할 이름을, `values`에는 같은 조회 결과를 요약하는 함수를 둡니다. `config.summary_fields`에는 선택 순서대로 최대 두 키를 저장합니다. 설정이 없거나 키를 모두 찾을 수 없으면 첫 필드를 표시합니다. [상세 보기](../../frontend/src/features/widgets/WidgetDetail.tsx)는 같은 데이터로 `render`를 호출하므로 마우스를 올릴 때 추가 조회가 발생하지 않습니다.

[빠른 메모](../../frontend/src/modules/personal/module.tsx)는 `local: true`인 렌더러입니다. 위젯의 본문과 색상은 계정별 대시보드에 저장하고 별도 조회나 폴링 없이 렌더링합니다. 하단바 항목과 순서는 계정별로 서버에 저장합니다. 타이머의 남은 시간, 계정별 보기와 상단 메뉴 숨김 여부는 현재 브라우저에만 저장합니다.

세계 시계(`personal.clock`)와 디데이(`personal.countdown`)도 [개인 앱](../../backend/app/modules/personal/module.py)에 등록된 로컬 위젯입니다. 요약과 상세에 같은 포털 시간대를 전달하고 세계 시계는 위젯에 설정된 `zone`을 사용합니다. 초 단위 갱신에는 홈 화면의 기존 시계를 사용합니다. 위젯별 서버 요청은 없습니다.

## 앱과 위젯

[앱 목록](../../frontend/src/features/apps/catalog.ts)에서 고유 ID, 이름, 아이콘, 설명, 분류, 앱 기록 API 사용 여부를 선언합니다. 독의 앱 목록과 빠른 실행, 위젯 편집기가 같은 목록을 사용합니다. 앱은 `?app=ID` 경로에서 홈을 유지한 채 열리며 해당 분류의 React 컴포넌트만 지연 로딩합니다.

계정에 저장하려면 [기록 모델](../../backend/app/modules/personal/records.py)의 `FORMATS`에 대응하는 모델을 등록합니다. [저장 API](api.md#캘린더와-앱)는 클라이언트가 읽은 버전과 현재 버전을 비교해 다중 창 충돌을 처리합니다. 개별 앱 파일 가져오기에도 같은 검증을 사용합니다.

[앱 위젯 설정](../../backend/app/modules/personal/module.py)의 `target_app`은 허용된 앱 ID만 받습니다. 항목 수와 저장 시각은 목록 응답을 공유합니다. 현재 상태를 표시할 때는 해당 계정의 앱별 기록을 조회하고 [요약 함수](../../frontend/src/features/apps/summary.js)로 집계합니다. 위젯과 앱 화면은 같은 React Query 캐시를 사용합니다. 브라우저 전용 앱의 파일은 읽지 않습니다.

[북마크 배치](../../frontend/src/features/dock/layout/HomeLayout.jsx)는 오른쪽 본문 안에서만 그리드를 렌더링합니다. 모든 북마크 탭이 서버의 계정별 배치를 공유합니다. [배치 API](api.md#동적-대시보드)는 위젯 탭과 별도의 버전을 검사합니다. 서비스 연동 목록은 활성화된 모듈의 카탈로그와 렌더러로 구성합니다. 연결이 필요한 위젯은 서비스별로 모아 표시합니다. 기존 배치에 있던 북마크 칸은 제외하고 앱 순서를 이어받습니다.

[앱별 조작](../../frontend/src/features/apps/MiniApps.jsx)은 전체 화면과 같은 `Workspace` 문맥에서 기록과 저장 함수를 공유합니다. 새 앱은 [위젯 설명](../../frontend/src/features/apps/widgetCatalog.js)과 소형 화면을 함께 작성하세요. 파일과 편집 상태를 유지해야 하는 앱은 같은 컴포넌트에서 `compact`로 구성을 바꿉니다. [음악 재생](../../frontend/src/features/music/PlayerHost.jsx)은 앱과 위젯 사이에서 하나의 플레이어를 공유합니다. 사용자가 이미 저장한 서비스 위젯은 기존 모듈의 상세 렌더러를 사용합니다.

### 여러 지표를 담은 위젯

[Prometheus 종합 위젯](../../frontend/src/modules/prometheus/overview.tsx)은 `Renderer.compact`로 한 카드에 여러 값을 표시합니다. `render`는 상세 정보를, `fieldEditors.metrics`는 지표 목록의 편집 화면을 담당합니다. [Proxmox 종합 위젯](../../frontend/src/modules/proxmox/module.tsx)은 기존 인벤토리와 같은 조회 키를 사용합니다.

표시할 지표와 순서는 `dock_widget_instances.config` JSONB의 `metrics` 배열에 저장합니다. Prometheus 모듈의 `parameters` 함수는 저장된 설정에서 조회할 식과 기간만 추립니다. 동일한 식은 카드 갱신당 한 번만 실행하고, 결과나 오류를 설정 순서대로 돌려줍니다.

### 커스텀 위젯에 데이터 제공하기

일반 위젯에서 **커스텀 위젯 만들기**를 누르면 [구성 변환 함수](../../frontend/src/modules/custom/templates.ts)가 현재 설정을 독립적인 항목으로 변환합니다. 같은 함수를 저장한 위젯의 구성 복사와 개별 항목 가져오기에도 사용합니다. 새 위젯을 등록하면 기본 구성에서 최소 한 개의 유효한 항목을 만드는지 [브라우저 검사](../../frontend/e2e/workspace.spec.js)에서 확인합니다.

- [서버 설정 모델](../../backend/app/modules/custom/module.py)에 허용하는 지표와 입력 검증을 추가합니다. 계정별 연결은 모듈의 `connections`, 공유 데이터 소스는 원본 위젯의 `sources`와 `registry.allowed`로 검사합니다.
- [편집기 모델](../../frontend/src/modules/custom/model.ts)에는 표시 이름, 단위, 소수점, 조회 방법을 정의합니다. 같은 요청에서 얻을 수 있는 값은 함께 조회하고 각 항목에 결과를 배분합니다.
- [카드](../../frontend/src/modules/custom/Card.tsx)는 미리보기, 북마크, 위젯 탭, 상세 화면에서 공통으로 사용합니다. 추이는 서버 기록을 우선 사용하고, 현재값만 받으면 계정별 조회 캐시에서 같은 지표의 값을 모읍니다.
