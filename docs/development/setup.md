# 개발·검증·배포 전 확인

[프로젝트 소개·실행](../../README.md)

## 개발과 검증

```bash
sh scripts/init-env.sh
docker compose -f docker-compose.yml -f compose.build.yml up -d database
cd backend
python3.15 -m venv .venv
source .venv/bin/activate
sh install-dependencies.sh
uvicorn app.main:app --reload --port 8001 --env-file ../.env
```

Linux에서 백엔드를 직접 설치할 때는 C 컴파일러, Python 개발 헤더, curl, patch, JPEG·zlib·FreeType·WebP 개발 패키지와 SVG 처리용 Cairo 런타임이 필요합니다. Debian에서는 `build-essential python3-dev curl patch libjpeg-dev zlib1g-dev libfreetype-dev libwebp-dev libcairo2`를 준비합니다.

`install-dependencies.sh`는 Docker와 같은 [Pillow 수정](../release/release-review.md)을 적용하고 설치 후 모듈 해시와 SVG 처리에 필요한 라이브러리를 확인합니다. 기존 가상 환경을 갱신할 때도 이 스크립트를 사용하세요. `pip install -r requirements.txt`만 실행하면 새 환경에 수정 전 휠이 설치됩니다.

프런트는 `frontend/`에서 `npm ci` 후 `npm run dev`로 실행합니다. `/api` 요청은 기본적으로 `http://127.0.0.1:8001`로 전달합니다. 변경한 배포 환경변수도 로컬 백엔드에 제공하세요.

```bash
docker build --target test -t catppuccindock-auth-test backend
docker run --rm catppuccindock-auth-test
```

테스트는 별도 SQLite DB와 로컬 임시 OIDC 서버를 사용하며 운영 DB를 사용하지 않습니다. 로그인·권한·사용자 간 데이터 격리·CRUD·2FA·기존 계정 이전·실제 RSA 서명 토큰 및 PKCE·정렬·검색 제안 검증을 포함합니다.

프런트는 Node 22.23.4 이상에서 `npm ci`, `npm run lint`, `npm test`, `npm run build` 순서로 검사합니다. 빌드 시 TS와 TSX 파일은 strict TypeScript 검사를 통과해야 합니다. JSX를 포함한 전체 React 소스에 ESLint를 적용합니다. code-server의 `https://code.klore.net/proxy/5173/`에서는 `npm run dev:proxy`를 사용합니다. 프록시가 앞 경로를 제거한 뒤에도 Vite가 스크립트와 HMR 경로를 생성합니다. 프록시 모드에서는 컨테이너의 공유 파일 감시 한도를 고려해 0.5초 간격으로 파일 변경을 확인합니다.

로컬 소스를 Compose로 빌드할 때는 저장소 루트에서 다음을 실행합니다. 새 설치에서만 먼저 `sh scripts/init-env.sh`로 비밀값을 생성합니다. code-server 안에서만 사용할 경우 .env에 `PORTAL_PORT=127.0.0.1:8090`을 지정할 수 있습니다.

```bash
docker compose -f docker-compose.yml -f compose.build.yml up -d --build --wait
docker compose -f docker-compose.yml -f compose.build.yml ps
curl -fsS http://127.0.0.1:8090/api/health
```

빌드된 화면은 code-server의 `/proxy/8090/`에서 열 수 있습니다. 같은 API에 연결해 개발할 때는 `frontend/`에서 `VITE_API_TARGET=http://127.0.0.1:8090 npm run dev:proxy`를 실행합니다. 두 화면은 같은 계정과 DB를 사용합니다.

PostgreSQL 검사는 전용 빈 테스트 DB를 준비하고 `backend/`에서 다음과 같이 실행합니다. 이 DB에서 임의 이름의 스키마를 만들고 해당 스키마만 정리합니다. 일반 앱 연결은 별도 SQLite로 지정합니다.

```bash
DATABASE_URL=sqlite:////tmp/dock-ci.db \
DOCK_TEST_POSTGRES_URL=postgresql+psycopg://localhost/dock_ci \
python -m unittest discover -s tests -v
```

환경변수 `DOCK_TEST_POSTGRES_URL`이 없으면 PostgreSQL 전용 테스트는 건너뜁니다. CI는 별도 네트워크의 임시 PostgreSQL 17에서 이 테스트를 실행합니다. 새 기능은 [모듈 개발 안내](modules.md)를 참고하세요.

### 브라우저 회귀 검사

Docker Compose와 프런트 의존성을 준비하고 프로젝트 루트에서 실행합니다.

```bash
cd frontend
npx --no-install playwright install --with-deps chromium
cd ..
python3 scripts/run_e2e.py
```

전체 실행은 CI와 같은 묶음을 순서대로 검사합니다. 각 묶음마다 별도 데이터베이스와 Garage 볼륨을 만들고 실행 후 삭제합니다. 기본 포트가 사용 중이면 `--port 18091`처럼 비어 있는 포트를 지정하세요. 실행 중인 개발 서버나 운영 서버를 대상으로 삼지 않습니다.

Linux에서 `companion`의 화면 비교와 `portal`의 레이아웃 검사를 재현할 때는 CI와 동일한 Noto Sans CJK와 Liberation 글꼴을 사용하세요. 다음 명령은 Debian 패키지 두 개의 해시를 확인하고 임시 폴더에 풀어 해당 검사에만 적용합니다. `curl`, `sha256sum`, `dpkg-deb`가 필요합니다.

```bash
fonts=$(mktemp -d)
sh scripts/prepare_browser_fonts.sh "$fonts"
FONTCONFIG_FILE="$fonts/fonts.conf" python3 scripts/run_e2e.py --suite companion
FONTCONFIG_FILE="$fonts/fonts.conf" python3 scripts/run_e2e.py --suite portal
```

- `python3 scripts/run_e2e.py --suite enterprise`로 로그인, 세션 전환, 화면 복구, 설정과 앱의 접근성을 점검합니다. 테마별 대비와 화면 크기 검사는 포털 검사에도 포함됩니다.
- 개별 실패는 `python3 scripts/run_e2e.py --suite enterprise --grep "account change"`처럼 묶음과 검사 이름을 함께 지정해 재현할 수 있습니다. `DOCK_SOAK=1 python3 scripts/run_e2e.py --suite companion --grep "continuous playback"`은 외부 재생기를 모의하고 화면 전환 중 메모리와 플레이어 수를 확인합니다.
- `--suite remaining`은 별도 묶음으로 지정하지 않은 모든 브라우저 명세를 실행합니다. 새 파일의 포함 여부는 `scripts/tests/test_browser_suites.py`에서 검증합니다.
- 같은 소스에서 빌드한 로컬 시험 이미지가 있을 때만 `--reuse-images`를 사용하세요. 소스를 수정했다면 다시 빌드해야 합니다.
- CI 실패 시 컨테이너 상태만 첨부합니다. 로컬에서 생성한 화면, 추적 파일, 인증 정보와 테스트 데이터는 공개 이슈에 첨부하기 전에 확인하세요.

작업 흐름은 `feature/*`·`feat/*`·`fix/*` → `main`입니다. 작업 브랜치는 최신 `main`에서 만들고 PR의 대상도 `main`으로 지정합니다. 여러 PR을 `main`에 모은 뒤, 원하는 시점에 버전 태그를 푸시해 출시합니다.

GitHub Actions는 `main` 대상 PR에서 품질·보안·앱·브라우저 검증을 병렬로 실행합니다. 작업 브랜치 푸시만으로는 별도 검사를 실행하지 않으며, 열린 PR의 커밋이 갱신되면 이전 PR 검증을 취소하고 최신 변경을 검사합니다.

PR을 `main`에 머지해도 검사·이미지 게시·릴리즈 생성은 추가 실행하지 않습니다. 출시할 때 `main`의 커밋에 버전 태그를 직접 만들어 푸시합니다. 전체 검증 후 빌드한 두 이미지를 임시 태그로 업로드하고, 같은 이미지 해시로 AMD64·ARM64 기동 검사와 OS·앱 패키지 취약점 검사를 실행합니다. 모두 통과해야 정식 이미지 태그와 GitHub 릴리즈를 게시합니다. **Run workflow**를 `main`이나 작업 브랜치에서 실행하면 검증만 합니다. 태그를 선택해 실행하면 해당 태그의 출시 과정을 재실행합니다. [GitHub 설정 최종 안내](../release/github-actions.md)와 [컨테이너 빌드·배포](../operations/containers.md)를 참고하세요.

API 계약은 [docs/development/api.md](api.md)를 참고하세요. 배포 전에는 DB·`.env`·Garage의 메타데이터/데이터 볼륨을 함께 백업하세요. [스토리지 운영 안내](../operations/storage.md)에 이관·백업 절차가 있습니다. 로컬 백업 디렉터리 `.local-backups/`는 버전 관리에서 제외됩니다.

## 코드 품질 검사

프로젝트 루트에서 실행합니다. 개발용 린터는 앱 런타임 의존성과 분리했습니다.

```bash
python3 -m pip install -r scripts/requirements/requirements-lint.txt
ruff check backend scripts
npm --prefix frontend ci
npm --prefix frontend run lint
```

Python은 [ruff.toml](../../ruff.toml)의 Ruff 규칙으로 문법 오류·정의되지 않은 이름·잘못된 구문·사용하지 않는 import를 검사합니다. React·JavaScript·서비스 워커·프론트 테스트는 [ESLint 설정](../../frontend/eslint.config.js)의 파일 유형별 규칙을 적용합니다. React 목록의 키 누락과 중복도 검사합니다. 의도적으로 사용하지 않는 인자는 `_`로 시작하며, 규칙 예외는 필요한 줄에 이유를 명시합니다.

GitHub Actions 파일은 actionlint와 실행기의 ShellCheck로 구문·표현식·재사용 워크플로 호출·셸 단계를 검사합니다. 로컬에서도 [공식 설치 방법](https://github.com/rhysd/actionlint/blob/main/docs/install.md)에 따라 actionlint 1.7.12와 ShellCheck를 설치한 뒤 실행할 수 있습니다.

```bash
actionlint
```

CI의 [quality.yml](../../.github/workflows/quality.yml)은 세 검사를 병렬로 실행합니다. 하나라도 실패하면 테스트·이미지 게시·릴리즈 단계가 진행되지 않습니다. Ruff는 개발용 요구사항에, ESLint는 npm 잠금 파일에 버전을 고정합니다. actionlint 배포 파일은 고정 버전과 SHA-256을 확인한 후 실행합니다.

## Git에 올리기 전 확인

```bash
python3 scripts/check_publish.py
```

공개할 소스·제외할 실행 데이터와 검사한 소스만 담은 압축본 생성 방법은 [GitHub 공개 준비](../release/publishing.md)에 정리했습니다. 실제 비밀값은 `.env`와 운영 DB에만 보관하며 예시 파일은 빈 비밀값을 사용합니다. 이 검사는 현재 파일을 대상으로 하며 Git 이력이나 외부 서비스의 데이터는 검사하지 않습니다.

자동완성 연동 참고: [DuckDuckGo 공식 Suggest URL](https://duckduckgo.com/duckduckgo-help-pages/get-duckduckgo/deploy-duckduckgo), [SearXNG의 Yandex 연동 코드](https://docs.searxng.org/_modules/searx/autocomplete.html#yandex).


## 로컬 생성 파일

`.editorconfig`는 UTF-8·LF와 파일별 들여쓰기 기준을, `.gitattributes`는 소스 줄바꿈과 바이너리 리소스 구분을 지정합니다. 기존 소스 전체를 일괄 재포맷하지는 않습니다.

`frontend/dist/`, Python의 `__pycache__/`와 `.pyc`, 테스트 리포트·인증 상태 파일·임시 파일은 소스가 아닙니다. 의존성은 `frontend/node_modules/`와 `backend/.venv/`에 로컬로 유지하되 Git/Docker 빌드 컨텍스트에서 제외합니다. 프런트 Docker 컨텍스트에는 소스·공개 리소스·빌드 입력·라이선스만, 백엔드 컨텍스트에는 앱·테스트·빌드 입력만 포함합니다.

평문 `*.sql` 덤프도 기본 제외합니다. SQL 마이그레이션 소스가 필요하면 `backend/app/db/` 아래에 두면 포함됩니다. `.env.example`과 `*.env.example` 템플릿은 포함되지만 실제 `.env`·`production.env`·`.envrc`는 제외합니다. 브라우저 테스트의 인증 상태 JSON·HAR·리포트도 제외합니다. 운영 데이터·로그·백업은 삭제하지 않고 별도 보관합니다.
