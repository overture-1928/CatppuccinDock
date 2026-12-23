# CatppuccinDock 문서

[처음 실행하기](../README.md#빠른-설치) · [코드 구조](development/architecture.md) · [이미지로 설치하기](operations/containers.md)

## 사용하기

| 하려는 일 | 안내 |
| --- | --- |
| 홈과 탭 구성, 검색, 캘린더 | [포털 사용 안내](guides/usage.md) · [기능별 화면 예시](guides/features.md) |
| 독 배치와 자동화 | [독 센터](guides/dock-center.md) · [빠른 입력과 일정](features/quick-entry.md) |
| 앱 위젯, 개인 기록, 음악 재생 | [앱 목록과 사용법](guides/apps.md) · [음악 플레이어](guides/apps.md#음악-듣기) |
| 서비스 연결과 상태 확인 | [연동과 모니터링](guides/integrations.md) · [Proxmox 설정](guides/proxmox.md) |
| 로그인과 접근 제어 | [계정, 2단계 인증과 OIDC](guides/authentication.md) · [보안 제보](../SECURITY.md) |

## 개발과 운영

- **개발** · [구조와 파일 배치](development/architecture.md) · [개발 환경과 테스트](development/setup.md) · [API](development/api.md) · [모듈과 위젯 추가](development/modules.md)
- **운영** · [컨테이너 설치와 업데이트](operations/containers.md) · [시크릿](operations/secrets.md) · [DB와 Garage 백업](operations/storage.md) · [복구](operations/recovery.md) · [기업 환경 검증](operations/enterprise.md)
- **릴리스** · [공개 전 점검](release/publishing.md) · [GitHub Actions 설정](release/github-actions.md) · [배포 승인 기록](release/release-review.md) · [버전 태그와 이미지 게시](operations/containers.md#버전-릴리즈-만들기)

## 기능별 상세 안내

여러 기능을 함께 다루는 문서는 주요 작업에 따라 묶었습니다.

| 주제 | 상세 안내 |
| --- | --- |
| 독과 위젯 | [배치와 표시 조건](features/conditional-widgets.md) · [탭과 종합 위젯](features/combined-widgets.md) · [위젯 편집기](features/widget-editor.md) · [차트와 VM](features/widget-charts.md) |
| 음악과 작업 환경 | [오른쪽 위젯과 음악](features/side-widgets.md) · [공동 재생과 알림](features/shared-playback.md) · [재생목록과 하단바](features/playlists-and-footer.md) |
| 앱 제작과 데이터 | [앱 제작과 자동화](features/app-builder.md) · [대시보드와 백업](features/dashboard-backup.md) · [AI와 자료 보관함](features/connected-dock.md) · [기기 간 작업](features/devices-and-ai.md) |
| 서비스와 홈 서버 | [서버 위젯과 공유](features/server-widgets.md) · [북마크 실행과 운영](features/bookmarks-and-homelab.md) · [통합 서비스와 승인](features/operations-tools.md) |
| 개인화 | [스마트 분류와 오프라인 메모](features/smart-folders.md) · [바로가기와 위젯 디자인](features/dock-shortcuts.md) |

## 개발 기록

[개선 이력](history/iterations.md) · [데이터 이전과 롤백](history/refactoring.md) · [기능 구현 현황](history/feature-progress.md) · [초기 제안](history/feature-proposals.md) · [제안 검색용 HTML](history/feature-explorer.html)
