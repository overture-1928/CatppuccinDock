# 배포 고지와 권리 확인

이 문서는 포함된 자료의 출처와 배포 전 확인할 항목을 정리합니다. 프로젝트 전체에 적용할 이용 허락 및 상용 배포 조건은 권리자의 확정이 필요합니다.

| 구성요소 | 확인 위치 |
| --- | --- |
| Catppuccin Startpage 기반 자료 | [원본 MIT 고지](frontend/CATPPUCCIN-STARTPAGE-LICENSE) |
| 링크 아이콘 | [Paweł Kuna의 MIT 고지](frontend/src/assets/link-icons/LICENSE) |
| Lucide 및 Feather 기반 자료 | [아이콘 고지](frontend/public/lucide-license.txt) |
| 글꼴 | [Nunito](frontend/public/licenses/nunito-OFL.txt), [Roboto](frontend/public/licenses/roboto-OFL.txt), [Raleway](frontend/public/licenses/raleway-OFL.txt) |
| 브라우저 런타임 | [라이브러리와 아이콘 고지](frontend/public/licenses/third-party.txt) |
| FFmpeg, Tesseract, Poppler | Alpine 이미지 안의 `apk info -v`와 `apk info -a`, `ffmpeg -buildconf`, [FFmpeg 배포 지침](https://ffmpeg.org/legal.html) |
| Pillow | [소스 패치](backend/patches/pillow-13.0.0-imagemath.patch)와 [설치 절차](backend/install-dependencies.sh) |
| 기타 구성요소 | 소스의 `frontend/package-lock.json`, `backend/requirements.txt`, 이미지의 패키지 목록 및 배포용 빌드의 SBOM |

프론트엔드에서 `npm ci` 후 `node third-party.mjs --check`로 고지 사본을 대조하세요. 의존성이 바뀌면 `node third-party.mjs`로 다시 생성해 변경 내용을 검토하세요. 글꼴과 라이브러리 고지는 프론트엔드 이미지의 `/usr/share/nginx/html/licenses/`에 포함됩니다.

배포 담당자는 이미지마다 실제 포함된 바이너리와 정적 링크 구성, 대응 소스와 빌드·재링크 자료 제공 조건을 대조하세요. 실제 출하 버전에 해당하는 소스와 패치, 빌드 지침을 확보하고 [배포 승인 기록](docs/release/release-review.md)에 제공 경로를 남기세요. 로컬 Nunito·Roboto·Raleway 글꼴, 기본 이미지, 서비스 로고와 북마크 아이콘의 출처와 재배포 범위도 확인해야 합니다. 제3자 연동은 조직에서 승인된 서비스와 자격 증명으로 별도 시험하세요.
