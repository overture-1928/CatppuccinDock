# CatppuccinDock

북마크, 일정, 음악과 홈 서버 상태를 한 화면에 배치하는 셀프 호스팅 포털입니다. Catppuccin 테마와 독 구성을 계정별로 저장합니다.

[사용 안내](docs/guides/usage.md) · [서비스 연동](docs/guides/integrations.md) · [개발 가이드](docs/development/setup.md) · [전체 문서](docs/README.md)

![북마크와 Proxmox, Prometheus 위젯을 배치한 메인 독](docs/images/dock/home-services.png)

## 빠른 설치

저장소를 복제한 뒤 루트에서 실행하세요. Docker Engine, Docker Compose v2.23.1 이상, OpenSSL이 필요합니다.

```sh
sh scripts/init-env.sh
docker compose -f docker-compose.yml -f compose.build.yml up -d --build --wait
```

[http://localhost:8090](http://localhost:8090)에 접속해 `.env`의 `ADMIN_SETUP_CODE`로 최초 관리자 계정을 만듭니다. 다른 포트를 쓰려면 실행 전에 `PORTAL_PORT`를 변경하세요.

기존 설치는 `.env`와 데이터 볼륨을 유지하세요. 업데이트 전 [데이터 백업](docs/operations/storage.md)과 [이전 절차](docs/history/refactoring.md#업그레이드와-롤백)를 확인하세요. GHCR에 게시된 이미지를 쓸 때는 [이미지 설치 및 업데이트](docs/operations/containers.md)를 참고하세요.

## 첫 화면 꾸미기

- [북마크와 검색](docs/guides/usage.md)에서 탭과 카테고리를 정리하고 `Ctrl/⌘ + K`로 링크를 찾습니다.
- [앱 위젯](docs/guides/apps.md#북마크에서-앱-사용하기)으로 음악 플레이어와 할 일을 북마크 옆에 놓습니다.
- [종합 위젯](docs/guides/integrations.md#종합-위젯-만들기)으로 Prometheus나 Proxmox의 여러 지표를 한 카드에서 확인합니다.
- [독 센터](docs/guides/dock-center.md)에서 배치 프리셋과 자동화, 알림을 설정합니다.

## 코드 찾기

| 경로 | 내용 |
| --- | --- |
| [frontend/src](frontend/src/) | React 화면, 기능별 UI, 위젯 렌더러 |
| [backend/app](backend/app/) | FastAPI, PostgreSQL 모델, 서비스 연동과 작업 처리 |
| [deploy](deploy/) | 선택형 Compose 구성과 nginx, Garage, fail2ban 설정 |
| [scripts](scripts/) | 초기 설정, 테스트, 공개 전 검사와 릴리스 준비 |
| [docs](docs/README.md) | 사용법, 아키텍처, API, 운영과 변경 기록 |
| [.github](.github/) | CI, 이미지 빌드와 릴리스 워크플로 |

선택 구성 파일은 [deploy/compose](deploy/compose/)에 있습니다. 이전에 `-f compose.ai.yml`을 썼다면 `-f deploy/compose/compose.ai.yml`로 바꾸세요. 기본 실행과 소스 빌드 명령은 그대로입니다.

[프로젝트 구조](docs/development/architecture.md) · [모듈 추가](docs/development/modules.md) · [GitHub 공개 준비](docs/release/publishing.md) · [보안 제보](SECURITY.md) · [지원 범위](SUPPORT.md) · [배포 고지](NOTICE.md)
