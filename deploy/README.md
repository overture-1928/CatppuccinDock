# 배포 구성

[기본 실행](../README.md#빠른-설치) · [이미지 설치](../docs/operations/containers.md) · [백업과 복구](../docs/operations/storage.md)

저장소 루트에서 `docker-compose.yml`을 첫 파일로 지정하세요. 로컬 소스를 빌드할 때는 그 뒤에 `-f compose.build.yml`을 추가합니다. Compose는 첫 파일을 기준으로 빌드 경로를 해석합니다.

| 선택 파일 | 용도 | 실행 안내 |
| --- | --- | --- |
| [compose.ai.yml](compose/compose.ai.yml) | 벡터 검색용 PostgreSQL | [AI 검색](../docs/features/devices-and-ai.md) |
| [compose.recovery.yml](compose/compose.recovery.yml) | 복구 검증과 보관 서비스 | [복구 서비스 준비](../docs/operations/recovery.md) |
| [compose.replicas.yml](compose/compose.replicas.yml) | API 복수 인스턴스 | [운영 검증](../docs/operations/enterprise.md) |
| [compose.e2e.yml](compose/compose.e2e.yml) | 격리된 브라우저 테스트 | [run_e2e.py](../scripts/run_e2e.py) |
| [compose.release-smoke.yml](compose/compose.release-smoke.yml) | 배포 이미지 기동 검사 | [smoke_release.py](../scripts/smoke_release.py) |

기존 명령과 운영 스크립트에서 위 다섯 파일을 사용한다면 이름 앞에 `deploy/compose/`를 붙이세요. 프로젝트 이름, `.env`, 볼륨 이름과 파일 적용 순서는 유지합니다. 예를 들어 AI 검색을 설정한 소스 설치는 다음과 같이 구성을 확인합니다.

```sh
docker compose -f docker-compose.yml -f compose.build.yml \
  -f deploy/compose/compose.ai.yml config --quiet
```

[nginx](nginx/), [fail2ban](fail2ban/), [Garage](garage/) 디렉터리에 서비스별 설정 예시가 있습니다.
