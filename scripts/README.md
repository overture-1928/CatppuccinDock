# 관리 스크립트

모든 명령은 저장소 루트에서 실행합니다. 운영 환경 설정과 분리해서 검사하려면 [개발과 테스트](../docs/development/setup.md)를 참고하세요.

| 작업 | 시작점 |
| --- | --- |
| 새 설치의 환경변수 준비 | [init-env.sh](init-env.sh)로 `.env`의 빈 시크릿을 채웁니다. |
| 저장소와 복구 설정 | [setup_storage.py](setup_storage.py)는 Garage 키를 보완하고 [init_recovery.py](init_recovery.py)는 별도 복구 계정을 준비합니다. |
| 브라우저 검증 | [run_e2e.py](run_e2e.py)는 임시 Compose 환경을 생성하고 종료 시 정리합니다. [browser_platform_checks.mjs](browser_platform_checks.mjs)는 설치형 앱과 브라우저 확장을 검사합니다. |
| GitHub 공개 전 확인 | [check_publish.py](check_publish.py)는 Git 후보 파일과 로컬 환경변수의 중복을 확인하고 선택적으로 소스 압축본을 만듭니다. |
| 배포 준비 | [prepare_release.py](prepare_release.py)가 버전별 설정과 안내문, 체크섬을 생성합니다. [release_images.py](release_images.py)는 이미지 다이제스트를 검증합니다. |
| 배포 검증 | [smoke_release.py](smoke_release.py)는 컨테이너 기동을, [rehearse_release.py](rehearse_release.py)와 [rehearse_site.py](rehearse_site.py)는 임시 환경의 복구를 시험합니다. |

## 로컬 검사

```sh
python3 -m unittest discover -s scripts/tests -v
python3 scripts/check_publish.py
```

첫 명령은 문서의 내부 링크와 목차, 초기화·배포 스크립트를 검사합니다. 두 번째 명령은 현재 공개 후보를 검사합니다. Git 이력은 검사 범위 밖입니다.

린트와 의존성 검사 도구의 버전은 [requirements](requirements/)에서 관리합니다. 서버 런타임 의존성은 [backend/requirements.in](../backend/requirements.in)에 있습니다.
