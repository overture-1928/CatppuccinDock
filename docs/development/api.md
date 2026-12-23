# API

인증: `catppuccindock_session` HttpOnly 쿠키. 변경 요청에는 `X-CatppuccinDock: 1` 헤더와 JSON을 사용합니다. GIF 업로드는 JSON 대신 GIF 원본 바이트를 전송합니다. CORS는 허용하지 않습니다. 일반 API 응답은 `Cache-Control: no-store`이며 이미지 응답의 캐시 정책은 아래에 명시합니다.

브라우저는 `GET /api/auth/status`에서 받은 `account_context`를 로그인 후 보호된 API와 로그아웃 요청의 `X-Dock-Context` 헤더로 전달합니다. 다른 탭에서 계정이나 역할이 바뀌면 서버는 해당 작업을 실행하기 전에 HTTP 409와 `X-Dock-Issue: account-changed`를 반환합니다. 이때 세션을 다시 확인하고 사용자가 이전 작업을 검토할 수 있도록 자동 재시도를 중단합니다. 로그인하지 않은 상태의 컨텍스트는 `null`입니다. 헤더를 생략하는 기존 클라이언트는 쿠키 기반 인증과 권한 검사를 그대로 받으며 계정 불일치 검사는 적용되지 않습니다.

| 경로 | 메서드 | 권한·동작 |
|---|---|---|
| `/api/auth/status` | GET | 로그인·최초 설정·2FA 대기·SSO 활성 상태, `password_login_enabled`, `account_context` |
| `/api/auth/setup` | POST | 최초 관리자 생성: `username,password,setup_code` |
| `/api/auth/login` | POST | `username,password`; `mfa_required=true`면 추가 인증 필요 |
| `/api/auth/mfa` | POST | `code`: 인증 앱 코드 또는 일회용 복구 코드 |
| `/api/auth/passkeys` | GET | 내 [패스키](../guides/authentication.md#패스키) 목록과 사용 가능 여부 |
| `/api/auth/passkeys/register`, `/api/auth/passkeys/confirm` | POST | 등록 시작 시 `name`, `password`를 보내고 완료 시 `ticket`, `response`를 전송 |
| `/api/auth/passkeys/challenge`, `/api/auth/passkeys/login` | POST | 기기에서 사용자 확인 후 `ticket`, `response` 제출. 기존 추가 인증 정책 적용 |
| `/api/auth/passkeys/{key}` | DELETE | 현재 `password`로 본인의 등록 한 건 해제 |
| `/api/auth/logout` | POST | 현재 세션 및 대기 중인 2FA 요청 폐기 |
| `/api/auth/oidc/login` | GET | OIDC 인증 서비스로 이동 |
| `/api/auth/oidc/callback` | GET | 설정한 고정 callback; 사용자 지정 이동 주소는 받지 않음 |
| `/api/account` | GET | 본인 계정·2FA·복구 코드 잔여 수 |
| `/api/account/password` | POST | `current_password,new_password`; 다른 세션 폐기 |
| `/api/account/sessions` | GET | 본인 유효 로그인 목록. `offset` 기본 0, `limit` 기본 5·최대 50. `current_session`, 다른 기기 `items`, `total_others,offset,limit` 반환 |
| `/api/account/sessions/{id}` | DELETE | 본인 기기만 로그아웃; 공개 UUID 사용. 없는/다른 사용자/만료 기기는 404. 현재 기기면 쿠키 삭제 후 `current_revoked:true` |
| `/api/account/sessions/revoke-others` | POST | 현재 세션을 보존하고 본인 다른 세션과 진행 중인 2FA 로그인을 폐기. `{ok,revoked}` 반환 |
| `/api/account/2fa/enroll` | POST | `password`; SSO 전용 사용자는 최근 로그인 확인. QR·설정 키 반환 |
| `/api/account/2fa/confirm` | POST | `code`; 등록 완료와 복구 코드 10개 반환 |
| `/api/account/2fa/disable` | POST | `password,code`; 설정·복구 코드 제거 |
| `/api/account/2fa/recovery-codes` | POST | `password,code`; 이전 코드를 폐기하고 새 코드 반환 |
| `/api/portal` | GET | 로그인한 사용자의 DB 기반 탭·카테고리·북마크와 공통 설정 |
| `/api/tabs` | POST | `name,banner,background_id?,position`; background_id는 본인 GIF의 UUID 또는 null |
| `/api/tabs/{id}` | PUT, DELETE | 본인 소유만; 마지막 탭 삭제 불가 |
| `/api/categories` | POST | `tab_id,name,position` |
| `/api/categories/{id}` | PUT, DELETE | 본인 소유 탭·카테고리만 |
| `/api/bookmark-tools/recent` | GET | 계정에서 현재 볼 수 있는 북마크의 최근 사용 목록. 응답의 `as_of`는 조회 기준 시각이고 `items`에는 ID와 마지막 방문 시각, 누적 횟수만 포함합니다. |
| `/api/bookmark-tools/recent/remove` | POST | `visits`에 북마크 ID와 조회한 마지막 방문 시각을 키와 값으로 보냅니다. 1~500개를 한 번에 처리하고 남은 목록을 반환합니다. 변경되거나 접근할 수 없는 항목이 섞이면 전체 요청을 409로 거절합니다. |
| `/api/bookmark-tools/recent` | DELETE | 계정의 방문 기록과 주간 방문 집계를 모두 지웁니다. `before`에 조회 시각을 전달하면 이후 추가 방문이 있을 때 409로 거절합니다. |
| `/api/bookmarks` | POST | `category_id,name,url,icon,icon_color,position` |
| `/api/bookmarks/{id}` | GET, PUT, DELETE | 본인 소유만. PUT은 전체 필드 전달 |
| `/api/admin/me` | GET | 관리자만 |
| `/api/admin/users` | GET, POST | 관리자만; 생성: `username,role,active,login_type`; local은 `password`, oidc는 `oidc_subject` 필수 |
| `/api/admin/users/{id}` | PUT | `username,role,active,password?`; 마지막 관리자 보호 |
| `/api/admin/users/{id}/identities` | POST | `issuer,subject`; 관리자에 의한 명시적 SSO 연결 |
| `/api/admin/users/{id}/identities/{identity_id}` | DELETE | 관리자만; 유일한 로그인 수단 제거 불가 |
| `/api/admin/settings` | GET, PUT | 관리자만; `search_engine(d/g/p/y),search_open_mode(same_tab/new_tab),timezone,clock_format(12h/24h),weather_location,temperature_scale,bookmark_shelf_display(labels/icons)` |
| `/api/admin/sso` | GET, PUT | 관리자만; `enabled,login_mode(both/sso_only),label,issuer,client_id,redirect_uri,client_secret?`; null secret은 기존 값 유지, 응답에 secret 없음 |
| `/api/admin/proxy-sources` | GET, POST | 관리자만; `name,provider(npm/npg/zoraxy/custom),base_url,token,verify_tls,custom_api?` |
| `/api/admin/proxy-sources/{id}` | PUT, DELETE | 관리자만; 수정 시 null token 유지, 주소·종류 변경 시 새 token 필수 |
| `/api/admin/proxy-sources/{id}/preview` | POST | 관리자만; `scheme(auto/http/https),public_port?`; 10분 유효 `preview_id,entries,skipped` 반환 |
| `/api/admin/proxy-sources/{id}/import` | POST | 관리자만; `preview_id,category_id,entry_ids`; 본인 카테고리, 서버 미리 보기 내 링크만 저장; `added,duplicates` 반환 |
| `/api/health` | GET | DB·구성된 파일 저장소 상태 검사, 인증 불필요. 정상 시 `status:ok,database:ok,storage:s3`(또는 database); 저장소 장애는 503 |

`role`: `admin` 또는 `member`. `banner`: `banner_11`, `banner_07`, `banner_15`. `icon_color`: 기본값 `auto`(카테고리 내 순서와 테마에 따른 자동 색상) 또는 `#`와 6자리 16진수(직접 지정). 새 북마크·공개 링크·API 가져오기는 기본 자동 색상이며, `auto`로 수정하면 직접 지정 색상을 해제합니다. URL은 HTTP/HTTPS만 허용합니다. `position`은 0~10000이고 작은 수가 먼저 표시됩니다. 수정 가능한 데이터 모델은 `user_id`, `role` 등의 임의 필드를 거부합니다.

대표 오류: `401` 로그인 또는 추가 인증 필요, `403` 권한·재인증 실패, `404` 본인 소유 항목 없음, `409` 중복·마지막 관리자/탭 보호, `422` 입력 검증 실패, `429` 반복 시도 제한.

## 업로드 GIF 배경

| 경로 | 메서드 | 설명 |
| --- | --- | --- |
| `/api/backgrounds` | GET | `usage`에 허용 여부·일일 횟수/바이트·저장 용량·기준 시간대를 제공. 본인 GIF 메타데이터 `items`와 제한 `limits`; 이름·크기·해상도·프레임 수·사용 중인 탭 수 포함, 이미지 바이트 제외 |
| `/api/backgrounds` | POST | 로그인 사용자 + 변경 헤더; `Content-Type: image/gif`(또는 application/octet-stream), GIF 원본 본문; 선택 헤더 `X-File-Name`은 URL 인코딩한 이름. 원본 100MB·저장 파일 10MB·20개 제한, 큰 GIF 자동 최적화, 같은 사용자 내 동일 저장 파일 재사용 |
| `/api/backgrounds/{id}/content` | GET | 로그인 및 소유권 확인 후 image/gif; `Cache-Control: private, no-cache`, `Vary: Cookie`, ETag 조건부 요청은 304 |
| `/api/backgrounds/{id}` | DELETE | 본인 미사용 GIF 삭제; 사용 중이면 409. 탭을 삭제해도 라이브러리 파일은 보존 |

신규 GIF 본문은 기본 Compose의 비공개 Garage/S3에 저장하며 기존 DB 파일은 이관 전까지 읽을 수 있습니다. 목록·304에는 S3 본문 조회가 없으며 파일 내용은 DB의 길이·SHA-256으로 검증합니다. 저장소 장애는 503이며 DB로 우회 저장하거나 공개 URL로 리다이렉트하지 않습니다. 삭제는 메타데이터 제거와 영속 삭제 예약 후 백그라운드에서 재시도합니다. JSON·암호화 백업 형식은 파일 본문을 포함하여 유지합니다. [스토리지 구성·이관](../operations/storage.md)

`/api/portal`의 탭에 `background_id`가 있으면 해당 이미지 경로를 사용하고 null이면 기존 `banner`를 사용합니다. 탭 생성·수정 시 타인의 이미지나 삭제된 이미지는 404입니다. GIF 업로드의 잘못된 MIME은 415, 크기 초과는 413, 손상된 파일·디코딩 제한 초과는 422입니다. 전체 프레임을 검증합니다. 저장 한도에 맞으면 원본 바이트를 보관하고, 초과하면 해상도·프레임·색상 수를 줄여 애니메이션 GIF로 저장합니다. `limits.max_bytes`는 저장 한도 10MiB, `limits.max_input_bytes`는 원본 한도 100MiB입니다. 최적화 작업은 단일 별도 프로세스에서 메모리 512MiB·최대 60초로 제한하며, 사용 중이면 503을 반환합니다. 검색/업로드/가져오기의 바깥 프록시 제한도 100MiB·180초입니다. `/api/backgrounds/search`에서 제공처가 없는 주제에 404를 반환하면 200의 빈 목록을 반환하며 실제 장애·요청 제한은 오류로 유지합니다.

### GIF 검색·악용 방지 정책

- `GET /api/backgrounds/providers`: 로그인 사용자에게 선택 가능한 제공처만 반환합니다. API 키는 포함하지 않습니다.
- `GET /api/backgrounds/search?provider=all&q=pixel%20art&page=1`: 통합 검색. `gifdb,pixabay,alphacoders,motionbgs,commons,openverse` 개별 선택도 가능하며, 통합 검색의 `unavailable`은 실패한 일부 제공처 이름입니다. 각 결과의 `source.provider`로 가져오세요.
- `POST /api/backgrounds/import`: `{provider,item_id}`. 검증된 캐시를 우선 사용하며 새 다운로드는 DB의 횟수·용량 예약 이후 수행합니다. Pixabay MP4는 최대 처음 20초를 GIF로 변환합니다.
- `GET/PUT /api/admin/backgrounds`: 관리자만 GIF 정책과 Pixabay 키를 관리합니다. `member_import,member_upload,member_per_minute,member_per_day,member_daily_mb,member_storage_mb,server_per_day,server_daily_mb,server_storage_mb`와 선택 `pixabay_key,clear_pixabay_key`. 응답에는 `has_pixabay_key`만 포함합니다. PUT은 변경 헤더가 필요합니다.
- 기본 일반 사용자 한도는 분당 1회·하루 5회·원본 200MiB·저장 200MiB/20개이며, 전체 한도는 하루 100회·원본 2GiB·저장 2GiB입니다. 관리자는 개인 횟수/용량 제한에서 제외되지만 전체 한도를 적용합니다.
- 일일 사용량은 공통 시계 시간대의 자정에 초기화됩니다. 실패·삭제·로그아웃·재시작으로 초기화되지 않습니다. 전송 중에는 최대 수신량을 예약하고 종료 시 실제 수신 바이트로 정산하며, 비정상 종료 예약은 당일 한도에 남습니다. 동시 처리 잠금은 5분 후 만료됩니다.
- 403은 관리자가 일반 사용자 기능을 끈 경우, 409는 저장 공간 부족, 429는 횟수/용량 한도, 503은 다른 작업 진행 중입니다. 탭/카테고리 생성과 이미 저장된 GIF 선택은 계속 가능합니다.
- 공유 캐시는 서버가 실제로 검증한 제공처 키만 사용합니다. 백업의 출처 메타데이터만으로 다른 사용자의 데이터를 재사용하지 않습니다.

## 공개 링크·아이콘

| 경로 | 메서드 | 설명 |
| --- | --- | --- |
| `/api/admin/proxy-sources/providers` | GET | 관리자만; 앱 선택 목록 (NPM/NPG/Zoraxy) |
| `/api/admin/proxy-sources/{id}/import` | POST | `destination=library`와 선택 entry_ids로 공개; 기본 private는 본인 카테고리에 저장 |
| `/api/admin/library` | GET | 관리자만; 공개·비공개 목록 |
| `/api/admin/library/{id}` | PUT | 관리자만; `name,icon,icon_color,published`; 숨김은 개인 구독에도 적용 |
| `/api/library` | GET | 로그인 사용자; 공개된 링크만, 본인 추가 여부 `added` 포함; 연결 주소·토큰은 반환하지 않음 |
| `/api/library/add` | POST | `category_id,link_ids`; 선택한 공개 링크를 원자적으로 본인 카테고리에 추가, 중복은 건너뛰고 `added,duplicates` 반환; 비공개·삭제된 항목 포함 시 409 |
| `/api/library/{id}/add` | POST | `category_id`; 공개 링크를 본인 카테고리에 추가, 중복 409 |
| `/api/icons/collections` | GET | 로그인 사용자; 컬렉션·개수·라이선스 |
| `/api/icons?collection=tabler&q=server&offset=0` | GET | 로그인 사용자; 48개 검색 결과, `total,has_more` |
| `/api/icons/{prefix:name}.svg` | GET | 로그인 사용자; 서버 제공 SVG, private 캐시 24시간 |
| `/api/uploaded-icons?q=` | GET | 본인 업로드 아이콘 목록과 제한. `items`의 `id,icon,name,byte_size,used_by,in_trash`; 파일 바이트·저장 경로 제외 |
| `/api/uploaded-icons` | POST | 로그인 + 변경 헤더. 원본 이미지 바이트, 선택 `X-File-Name` URL 인코딩. 5MiB까지 PNG/JPEG/WebP/SVG/ICO/GIF를 128px 정적 PNG로 변환. `{id,icon:upload:UUID,...}` 반환 |
| `/api/uploaded-icons/{id}/content` | GET | 소유자 또는 허용된 공개 링크 사용자만 PNG 조회. private/no-cache, ETag/304; 권한 검사는 304보다 먼저 수행 |
| `/api/uploaded-icons/{id}` | DELETE | 본인 미사용 아이콘 삭제. 북마크·공개 링크·휴지통 참조 시 409. 실제 S3 삭제는 영속 예약으로 재시도 |

`upload:UUID`는 북마크·다중 편집·공개 링크의 `icon`에 사용할 수 있습니다. 지정할 때도 파일 사용 권한을 확인합니다. 변환은 한 번에 하나의 별도 프로세스에서 메모리 256MiB·최대 10초로 제한하고 SVG의 외부 리소스와 XML 엔티티를 차단합니다. 아이콘은 계정별 100개·파일별 96KiB 이하, 서버 전체 128MiB로 제한하며 계정/IP별 업로드 시도는 15분에 10회입니다. 원본 해상도는 각 변 8192픽셀·총 1677만 픽셀 이하입니다. 백업의 `icons` 목록에는 이름·파일 본문과 참조 키를 보관하며 복원 시 소유 계정에 맞는 ID로 다시 연결합니다. 기존 아이콘 목록과 이전 버전의 백업 가져오기도 유지합니다.

북마크 응답의 `managed=true`는 공개 목록에서 추가한 항목입니다. 공개 해제 시 포털 결과에서 제외하고 개별 조회·수정은 404입니다. 항목 삭제는 가능하며 재공개 시 삭제하지 않은 배치가 복원됩니다. 관리 항목의 URL 변경은 409이고 이름·아이콘·색상·카테고리 편집은 허용합니다. 일반 북마크는 별도로 동작합니다.

## 정렬·검색 제안

| 경로 | 메서드 | 설명 |
| --- | --- | --- |
| `/api/reorder` | POST | 로그인 사용자; `kind=tabs/categories/bookmarks`, `parent_id`(탭 정렬은 null), 전체 visible `ids`; 중복 422, 목록 불일치 409, 타 사용자 부모 404; 한 트랜잭션으로 순서 저장 |
| `/api/search/suggestions` | POST | 로그인 사용자 + 변경 헤더; `query` 최대 120자, `provider=g|d|y`(기본 g); `suggestions,available` 반환. Google·DuckDuckGo·Yandex 중 선택한 고정 제공자만 호출하며 사용자별 예산·짧은 메모리 캐시·연결/전체 타임아웃 적용 |

검색 제안은 사용자가 켠 경우에만 프런트에서 호출합니다. 주소 형식은 외부로 전달하지 않습니다. 외부 장애·응답 형식 오류·요청 예산 초과 시 200과 `available=false`로 로컬 검색을 유지하고 정상 검색이 NPG 실패 코드로 집계되지 않게 합니다. 인증 실패는 기존대로 401입니다. 북마크 검색은 현재 사용자의 `/api/portal` 결과 안에서 수행하므로 별도 외부 조회가 없습니다. 공개 해제된 구독은 정렬에서 제외하고 복원될 때 기존 visible 순서 뒤에 배치합니다.

## 직접 등록 API와 날씨

`provider=custom`이면 `custom_api` 객체를 지정합니다: `endpoint`(같은 서버의 상대 GET 경로), `items_path`(배열 경로, 최상위면 빈 문자열), `url_field`(URL/도메인 필드 또는 문자열 배열이면 빈 문자열), `name_field`(선택), `url_format=url|domain`, `auth_type=bearer|header|none`, `auth_header`(기본 X-API-Key). 필드 경로는 점으로 구분하며 배열 인덱스도 지원합니다. 인증 방식이나 헤더·주소를 바꾸면 토큰을 다시 입력해야 합니다. 인증 없음으로 변경하면 기존 암호화 토큰을 삭제합니다. 코드 실행·자동 로그인·다중 페이지 호출은 지원하지 않습니다.

`GET /api/weather`는 로그인 사용자가 저장된 포털 위치·온도 단위의 현재 기온을 조회합니다. `available,location,scale,provider`와 성공 시 `temperature,resolved_location,observed_at`, 실패 시 `message`를 반환합니다. 공급자 장애도 200과 `available=false`로 반환합니다. 인증 실패와 구분하며 공급자 오류 본문은 노출하지 않습니다. 성공은 10분, 실패는 1분 동안 서버 메모리에 저장합니다.

## 시계·자동완성 제공자

포털 설정의 `clock_format`은 `12h` 또는 `24h`(기본)이며 `/api/portal`의 `clock.format`에 저장됩니다. 날짜·시계에 `clock.timezone`을 함께 사용하고 보조 시계는 표시하지 않습니다. Yandex 검색 엔진 키는 `y`입니다.

`POST /api/search/suggestions`는 `{"query":"한글 검색","provider":"d"}` 형식으로 Google(`g`), DuckDuckGo(`d`), Yandex(`y`) 중 하나의 고정 HTTPS 서비스로 전달합니다. 생략 시 기존처럼 Google을 사용합니다. 제공자 URL 입력은 허용하지 않으며 요청·응답 크기, 시간 제한, 사용자별 공통 요청 한도와 주소 형식 제외를 유지합니다. 캐시는 사용자·제공자·검색어로 분리합니다. 지원하는 JSON 배열을 읽고 공급자 장애·과도한 요청은 200과 `available=false`로 반환합니다. 정상적인 빈 결과는 `available=true,suggestions=[]`입니다.

## 구성 백업·휴지통

앱을 포함해 내보내면 저장한 개인 독 설정이 `workspace.bundle.personal`에 들어갑니다. 미리보기의 `sections.personal`에서 항목 수를 확인합니다. 가져올 때 `sections`에 `personal`을 포함하면 할 일, 북마크와 위젯 ID를 새 항목에 맞춰 연결합니다. 위젯 기록 동기화 여부는 복원 대상 계정의 설정을 따릅니다. [백업 범위](../features/conditional-widgets.md#계정-검색과-보관)

내보내는 문서 v2와 v3는 최상위 `widgets` 배열에 계정별 위젯을 저장합니다. v1 문서의 탭별 위젯도 읽을 수 있습니다. 암호화 봉투의 버전은 1을 유지합니다.

`include_today`를 켜면 v3 문서에 `tasks` 배열과 저장된 링크별 `later_position`이 포함됩니다. API의 기본값은 false이며, 화면에서 내보낼 때는 기본으로 선택합니다. 병합 시 같은 이름, 완료 여부, 중요도, 날짜를 가진 할 일의 개수를 맞추고 기존 저장 표시를 유지합니다. v1과 v2로 덮어쓰면 현재 할 일은 유지하고 북마크에 연결된 나중에 보기 목록은 교체합니다.

모든 변경 요청은 기존과 같이 로그인 세션과 `X-CatppuccinDock: 1`이 필요합니다. 개인 데이터는 세션 사용자에게만 적용됩니다.

- `POST /api/backups/export`: `{ encrypted, password, include_images, include_settings, include_today }` → JSON 첨부 파일. 공통 검색·시계·날씨 설정 포함은 관리자만 가능. 계정·인증정보·공유 원본/권한·모니터링 구성 제외.
- `POST /api/backups/import-preview`: `{ document, password }` → 10분간 유효한 사용자별 `preview_id`와 미리 보기. 응답에는 주소 개수를 비교한 `changes`의 `new`, `kept`, `missing`과 `widgets`, `tasks`, `saved` 개수도 포함됩니다. 할 일 목록이 없는 백업의 `tasks`는 null입니다. 암호 오류는 422.
- `POST /api/backups/import`: `{ preview_id, mode: "merge"|"replace", apply_settings }` → 추가/중복/권한 제외 개수와 `undo_id`. 미리 보기 이후 편집했거나 이미 사용한 ID는 409.
- `POST /api/browser-bookmarks/preview`: `{ html }` → 선택 가능한 항목과 `preview_id`.
- `POST /api/browser-bookmarks/import`: `{ preview_id, selected_ids }` → HTTP/HTTPS 북마크 선택 가져오기.
- `GET /api/browser-bookmarks/export`: 브라우저용 HTML 첨부 파일.
- `GET /api/trash`: 본인의 30일/100건 기록 메타데이터.
- `POST /api/trash/{id}/restore`: 삭제 복원 또는 순서·덮어쓰기 되돌리기. 충돌은 409.
- `DELETE /api/trash/{id}`: 본인 기록 영구 삭제.

## 그룹·공개 링크 접근

- 관리자 `GET/POST /api/admin/groups`, `PUT/DELETE /api/admin/groups/{id}`: `{ name, user_ids }`.
- 관리자 `PUT /api/admin/library/{id}`에 `access_mode: "all"|"restricted"`, `user_ids`, `group_ids`를 지원. 생략한 접근 모드는 기존 권한을 유지. restricted에서 아무도 지정하지 않으면 관리자만 접근 가능.
- 일반 공개 링크·메인·검색·북마크 수정·공유 추가·백업은 현재의 게시 여부와 사용자/그룹 권한을 함께 검사.

## 상태 확인·프록시 변경 감지

- 관리자 `GET/POST /api/admin/monitors`, `PUT/DELETE /api/admin/monitors/{id}`: `{ name, link_url, check_url, allow_private, enabled, interval }`.
- 관리자의 `GET /api/admin/monitors`는 대상별로 최근 검사 최대 30건을 `history`에 오래된 순으로 반환합니다. 각 항목은 Unix 초 `at`, `state`, HTTP 응답 코드 `code`, 검사 소요 시간 `ms`, `detail`로 구성합니다. 확인 주소를 변경하면 초기화됩니다.
- 관리자 `POST /api/admin/monitors/{id}/check`: 명시적 확인. 상태는 `up/down/pending`. 401/403과 로그인 경로 응답은 up이며 이전 auth 기록도 up으로 반환합니다.
- `GET /api/bookmark-status`: 현재 사용자에게 보이는 북마크 ID별 상태만 반환. 내부 상태 확인 URL은 제외.
- 관리자 `GET/PUT /api/admin/proxy-sources/{id}/sync`: `{ enabled, interval, scheme, public_port }`.
- 관리자 `POST /api/admin/proxy-sources/{id}/sync/check`: 최신 인벤토리와 승인 대기 변경 조회.
- 관리자 `POST /api/admin/proxy-sources/{id}/sync/review`: `{ revision, change_ids, action: "apply"|"ignore" }`. 선택한 변경만 반영/확인. 이전 revision은 409.

## 하단바·외부 수치

- `GET /api/footer`: `order`는 개인 순서를 반영한 전체 항목, `hidden`은 공통 설정·모듈 제한과 개인 숨김을 합친 목록, `personal_hidden`은 개인 숨김, `customizable`은 내 화면에서 추가·제거할 수 있는 항목이다. `metrics`에는 허용된 지표만 들어간다.
- `PUT /api/footer/order`: `{ order, hidden? }`으로 개인 구성을 저장한다. `order`는 현재 허용된 모든 기본 항목과 지표 ID를 중복 없이 포함하고 선택 항목 `timer`, `tasks`, `later`, `issues`를 추가할 수 있다. `hidden`에는 개인 숨김만 보낸다. 생략하면 기존 개인 숨김을 유지한다. `settings/logout/edit`은 개인 숨김이 불가능하다.
- `DELETE /api/footer/order`: 개인 하단바 순서와 표시 설정을 초기화한다.
- 관리자 `GET/PUT /api/admin/footer`: `{ order, hidden }` 공통 구성. edit(화면 순서 편집 버튼)도 순서·숨김 설정 가능하며 settings/logout 숨김 및 필수 항목 누락은 422.
- 관리자 `POST /api/admin/footer/metrics`, `PUT/DELETE /api/admin/footer/metrics/{id}`: 모니터링 위젯 등록·수정·삭제.
- 관리자 `POST /api/admin/footer/metrics/{id}/check`: 15초 제한으로 즉시 조회. 새 설정은 이전 응답을 무효화.

위젯 등록 필드: `name`, `provider: prometheus|grafana|kuma`, `base_url`, 선택적 `token/clear_token`, `query`, `datasource_uid`, `slug`, `monitor_id`, `metric: status|latency|uptime`, `display: value|sparkline|status`, `unit`, `interval`(60..86400초), `window`(300..86400초), `allow_private`, `enabled`, `audience: admin|all`(기본 admin). 최대 24개. Grafana는 Prometheus 데이터 소스만 지원. Kuma는 게시된 상태 페이지의 모니터만 지원.

외부 응답은 2MB로 제한하며 DNS 결과를 검증하고 연결 IP를 고정합니다. 내부 주소는 별도 허용, 루프백·링크 로컬·메타데이터 주소 차단, TLS 검증, 리다이렉트 차단을 적용합니다. Bearer 토큰은 암호화하여 서버에만 저장하고 주소 변경 시 제거합니다. 공개 응답은 수치·최대 120개 그래프 점·상태로 제한합니다.

- `POST /api/weather/refresh`: 현재 설정한 위치의 수동 갱신. 10분 캐시를 우회하지만 위치/단위별로 1분 이내 조회가 있으면 재사용.

## 설정 메뉴 개인 순서

- `GET /api/navigation`: 현재 계정의 설정 메뉴 순서. 현재 권한으로 볼 수 없는 메뉴는 제외하고 새 메뉴는 끝에 추가합니다.
- `PUT /api/navigation`: `{ order: [메뉴 ID, ...] }`. 로그인 사용자 본인의 순서만 저장하며 현재 허용된 전체 ID를 중복 없이 포함해야 합니다. 다른 사용자 지정이나 메뉴 숨김은 지원하지 않습니다. 구성 불일치는 409.
- `DELETE /api/navigation`: 본인 메뉴 순서를 기본값으로 복원합니다. 변경 요청에는 기존 변경 헤더가 필요합니다.

### 상태 확인 일괄 작업

- 관리자 `POST /api/admin/monitors/bulk`: `{ bookmark_ids, interval: 300, allow_private: false }`. 본인의 현재 보이는 북마크를 최대 200개 선택해 등록합니다. URL을 확인 주소로 사용하고 현재 공유 URL을 해석합니다. 같은 URL·기존 대상은 건너뛰며 기존의 내부 확인 주소·활성 여부·간격을 덮어쓰지 않습니다. 소유권·공개 권한·URL·최대 대상 수 검증에 실패하면 전체 작업을 취소합니다. 응답은 `{ added, duplicates }`.
- 관리자 `POST /api/admin/monitors/check-all`: 활성 대상의 재확인을 예약하고 서버에서 최대 4개씩 확인합니다. 최근 15초 내 확인한 대상은 제외하며 전체 요청에도 15초 제한이 있습니다. 응답 `{ queued_ids, skipped, requested_at }` 이후 관리자 목록의 `checked_at`으로 진행률을 표시합니다. 비활성 대상은 요청하지 않습니다. 대기 작업의 `next_check=0`은 DB에 저장되므로 재시작 시 주기 작업도 처리할 수 있습니다.
- 401·403 및 로그인 경로 응답은 `up`으로 표시합니다. 401·403 응답의 자동 재확인은 반복 인증 실패 요청을 줄이기 위해 하루 동안 유예하며 관리자 수동 확인으로 다시 확인할 수 있습니다.

웹 검색의 열기 방식은 `search_open_mode`로 저장하며 `/api/portal`의 `search.openMode`로 전달합니다. 기본은 `same_tab`이며 `new_tab`은 웹 검색·검색 엔진 바로가기·자동완성에 적용합니다. 구성 백업에도 포함합니다. 설정 메뉴는 프런트에서 기능별 그룹으로 표시하지만 `/api/navigation`은 각 계정이 접근할 수 있는 세부 화면 ID 순서를 계속 저장합니다. `sso` 화면은 관리자만 사용할 수 있습니다.

## 오늘

`personal` 모듈이 제공하며 로그인한 계정의 할 일과 나중에 볼 북마크를 관리합니다. 변경에는 `X-CatppuccinDock: 1` 헤더가 필요합니다. 모든 성공 응답은 최신 할 일 목록 `tasks`와 저장된 북마크 ID 목록 `saved`를 반환합니다. 접근할 수 없는 공유 북마크는 제외됩니다.

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/api/today` | 계정의 두 목록 조회. `?reading_version=true`를 붙이면 `later_revision`도 반환합니다. |
| POST | `/api/today/tasks` | `{"name":"점검 일정 잡기","due":"2028-02-29","important":true}` 형태로 추가. 기한과 중요 표시는 선택 사항입니다. 1~160자, 계정당 200개까지 |
| PUT | `/api/today/tasks/{id}` | `{"done":true}` 또는 `{"done":false}`로 완료 상태만 변경합니다. 이름과 속성을 수정할 때는 `name`, `important`(기본 false), `due`(YYYY-MM-DD 또는 null)를 보냅니다. |
| DELETE | `/api/today/tasks/{id}` | 한 건을 휴지통으로 이동하고 `undo_id` 반환 |
| DELETE | `/api/today/tasks` | 완료된 항목을 일괄 이동합니다. 옮긴 항목이 있으면 `undo_id`를 반환합니다. |
| PUT | `/api/today/later/{bookmark_id}` | 나중에 보기에 추가 |
| DELETE | `/api/today/later/{bookmark_id}` | 나중에 보기에서만 제거 |
| POST | `/api/today/later/read` | `{"ids":["북마크 ID"],"revision":"later_revision 값"}`으로 1~100개를 읽음 처리합니다. 응답에 `read_count`, `read_undo_id`와 최신 목록 버전이 포함됩니다. |

나중에 보기 개별 PUT·DELETE에도 `?reading_version=true`를 사용할 수 있습니다. 읽음 처리 시 버전이 다르거나 선택한 북마크를 사용할 수 없으면 409로 전체 요청을 거절합니다. 중복된 ID나 잘못된 개수에는 422를 반환합니다. `POST /api/trash/{read_undo_id}/restore`로 기존 저장 순서를 복원할 수 있습니다. 삭제되거나 권한이 없어진 북마크가 있으면 전체 복원을 중단하며, 이미 다시 저장한 항목의 최신 시각은 보존합니다.

## 동적 대시보드

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/api/dashboard/catalog` | 현재 사용자의 위젯 타입별 모듈, 버전, 기본 크기, 설정 JSON Schema, 사용 가능한 연결과 데이터 소스의 ID 및 표시 이름 |
| GET | `/api/dashboard/layout` | 현재 계정의 `revision`과 `widgets` 목록 |
| PUT | `/api/dashboard/layout` | 같은 형식으로 전체 목록을 한 트랜잭션에서 교체하고 갱신된 목록과 버전을 반환 |
| GET | `/api/dashboard/bookmarks` | 현재 계정의 북마크 위젯 배치 `tiles`와 `revision` |
| PUT | `/api/dashboard/bookmarks` | 북마크 배치 전체를 교체하고 선택적으로 위젯도 함께 생성 |

이전 클라이언트의 `/api/dashboard/tabs/{tab_id}` 경로는 탭 소유권을 확인한 뒤 같은 개인 대시보드를 조회하거나 수정합니다. 새 클라이언트는 탭 ID를 보내지 않습니다.

쿠키와 변경 헤더는 다른 API와 같습니다. PUT은 직전 GET의 revision을 보내야 합니다. 기존 ID는 유지하고 신규 및 복제 인스턴스의 ID는 생략하거나 null로 보냅니다. 빠진 ID는 삭제됩니다. 각 항목에는 타입 `widget_type`, 제목 `title`, 설정 버전 `schema_version`, 사용 여부 `enabled`, 연결 `integration_id`와 `source_id`, 설정 `config`, 배치 `layout`이 있습니다. 12열 그리드의 x와 y는 0부터 시작하며 너비 w와 높이 h의 범위는 3~12입니다.

`config.summary_fields`는 대표 정보와 추가 정보의 키를 순서대로 저장하는 선택적 배열입니다. 예를 들어 메모의 `["first","lines"]`는 첫 줄과 줄 수를 표시합니다. 키는 영문 소문자로 시작하며 소문자·숫자·밑줄로 최대 32자까지 씁니다. 최대 두 항목까지 저장합니다. 생략하면 위젯별 기본 요약을 사용합니다.

다른 사람의 탭, 위젯 또는 연결은 404를 반환합니다. 미등록 타입과 허용되지 않는 설정은 422로 거절합니다. 다른 창에서 먼저 저장해 revision이 달라졌다면 409를 반환합니다. 최신 목록을 조회하고 사용자의 의도를 확인한 뒤 다시 저장합니다. 개별 조회 및 제어 API에서도 권한 검사가 적용됩니다.

### 북마크 위젯 배치

`/api/dashboard/bookmarks`는 계정별 공통 배치를 사용합니다. GET과 PUT 모두 `?device=desktop`, `?device=tablet`, `?device=mobile` 중 하나를 선택해 기기별로 읽고 저장할 수 있습니다. 기기별 배치가 없으면 공통 배치와 빈 버전을 반환합니다. 초기 상태는 `{"revision":"","tiles":[]}`입니다. PUT 요청은 이 경로에서 읽은 버전과 전체 배열을 보냅니다. 각 항목은 앱 ID 또는 `widget-{위젯 ID}`를 가리키는 `i`와 12열 좌표 `x`, `y`, 너비 `w`(3~12), 높이 `h`(3~16)를 포함합니다. 중복 항목과 다른 계정의 위젯은 422, 오래된 버전은 409로 거절합니다. 배열에서 빼면 배치만 해제됩니다.

새 위젯도 만들려면 `i`가 `new-widget`인 위치 한 곳을 정하고 요청의 `create`에 ID 없는 위젯 정의를 보냅니다. 서버는 모듈, 연결 소유권과 설정을 확인한 뒤 위젯 생성과 배치 저장을 같은 트랜잭션으로 처리합니다. 성공하면 해당 위치에 발급된 ID와 갱신한 `dashboard`를 반환합니다. 서버 연결 등록은 별도 요청입니다.

### 커스텀 위젯

블록마다 `span`으로 열 너비, `rows`로 차지할 행 수를 지정합니다. 기본값은 각각 1이며 `rows`의 범위는 1~4입니다. 편집기에서 드래그와 방향키로 크기를 바꿀 수 있습니다.

`custom.canvas`는 일반 위젯과 동일한 경로로 저장합니다. `config`는 `columns`(1~3), `refresh_interval`(초), `window`(`instant`, `1h`, `6h`, `24h`), 표시 순서대로 정렬한 `blocks`(1~6개)를 가집니다. 각 항목의 허용 필드와 자료형은 [설정 모델](../../backend/app/modules/custom/module.py)을 참조하세요. 서비스 항목은 `kind`로 공급자를 지정하고 `server`에 해당 공급자의 계정 소유 연결 ID를 넣습니다. `metric`과 `proxy` 항목은 `server`에 각각 `monitoring.metric`과 `proxy.changes`의 데이터 소스 ID를 넣습니다. 서버는 일반 위젯과 동일한 역할과 공개 범위를 확인하며, 복원 시 접근할 수 없는 연결을 비웁니다.

`weather`와 `status`는 계정에 표시되는 날씨와 북마크 상태를 사용합니다. `clock`과 `countdown`은 `content`에 시간대와 목표 날짜를 각각 저장합니다. `app`은 `field`에 앱 ID를, `view`에 표시할 정보 종류를 지정합니다. 기본값은 `status`입니다. `name`과 `description`은 모든 앱에서, `count`와 `updated`는 계정에 기록을 저장하는 앱에서 사용할 수 있습니다. 조회 결과와 브라우저에서 모은 추이는 위젯 설정에 저장하지 않습니다.

`POST /api/integrations/prometheus/{key}/evaluate`는 로그인과 변경 요청 헤더가 필요합니다. 편집 중인 카드와 저장된 카드 모두 연결별로 `{"queries":["sum(up)","avg(node_load1)"],"window":"1h"}` 형식의 본문을 보냅니다. 1~6개 식을 검증하고 중복을 제거해 조회합니다. `metrics` 배열의 각 원소는 요청 순서대로 `values` 또는 `error`를 가집니다. 이 요청은 위젯을 생성하지 않습니다.

## 사용자별 조회 서비스

`{provider}`는 `prometheus`, `kuma`, `adguard`, `jellyfin` 중 활성화한 모듈입니다. 기존 Proxmox 경로는 그대로 사용합니다. 모든 요청은 로그인한 사용자의 연결만 대상으로 하고, POST·PUT·DELETE에는 `X-CatppuccinDock: 1`을 보냅니다.

| 방식 | 경로 | 반환 내용 |
| --- | --- | --- |
| GET | `/api/integrations/{provider}` | 자신의 연결 목록 `integrations` |
| POST | `/api/integrations/{provider}` | 생성한 연결 |
| PUT | `/api/integrations/{provider}/{id}` | 수정한 연결 |
| DELETE | `/api/integrations/{provider}/{id}` | `{"ok":true}`. 위젯의 연결 ID를 비우고 배치와 옵션은 유지 |
| POST | `/api/integrations/{provider}/{id}/refresh` | 접속 확인 및 서비스별 집계 결과 |
| POST | `/api/integrations/{provider}/{id}/refresh?widget_id={widget_id}` | 소유한 활성 위젯에 저장된 조회 조건에 따른 결과 |

등록과 수정에는 `name`, `base_url`, `enabled`(기본 true), `allow_private`(기본 false)를 사용합니다. Prometheus는 `bearer`, AdGuard Home은 `username`, Uptime Kuma는 `slug`를 추가합니다. Jellyfin API 키, AdGuard Home 비밀번호, 선택적인 Prometheus Bearer 토큰은 `token`으로 보냅니다. 응답 필드는 `id`, `config`, `has_token`, `checked_at`(Unix 초 또는 null), `error`입니다. 인증값과 원격 원문은 반환하지 않습니다.

[서비스별 위젯](../guides/integrations.md#개인-서버를-홈에-연결하기)의 옵션은 카탈로그를 사용합니다. 연결 확인 시 Prometheus는 `vector(1)`을 실행합니다. 기본 시계열과 종합 위젯은 저장된 식과 기간을 사용합니다. 커스텀 위젯은 위의 `evaluate` 경로를 사용합니다. 같은 연결에서 동일한 조회 결과와 오류를 8초간 공유합니다. 처리 중인 요청, 비활성화 또는 연결 변경은 409, 동시 조회 한도 초과는 429, 외부 서비스 조회 실패는 502를 반환합니다.

## 독 센터

인증된 세션의 사용자만 접근할 수 있습니다. 쓰기 요청에는 `X-CatppuccinDock: 1` 헤더가 필요합니다. [사용 방법](../guides/dock-center.md)과 [요청 모델](../../backend/app/modules/hub/schemas.py)을 참조하세요.

| 경로 | 동작 |
| --- | --- |
| `GET /api/hub` | 설정, 변경 버전, Discord 연결 여부 |
| `PUT /api/hub` | 읽은 `revision`과 전체 `settings` 저장. 다른 기기에서 이미 수정한 경우 409 |
| `POST /api/hub/library` | 계정별 앱과 페이지 본문 검색. `q`와 `app`으로 범위를 지정하며 최대 500건 |
| `GET /api/hub/pages`, `GET /api/hub/pages/{id}` | 페이지 보관본 목록과 개별 본문·이미지 |
| `POST /api/hub/pages/{id}`, `DELETE /api/hub/pages/{id}` | 개인 북마크 ID로 보관본 저장·교체·삭제. 저장 시 빈 객체로 공개 본문을 가져오거나 `text`와 Base64 `image`를 전송 |
| `GET /api/hub/continue`, `POST /api/hub/continue` | 최근 기기 10개의 앱과 읽던 항목, 스크롤 위치 조회·저장 |
| `GET /api/hub/observations` | 상태 검사 시간별 집계, 연결별 수치 평균과 최근 방문 시각 |
| `POST /api/hub/remote/{id}` | 활성화한 내 연결에서 [허용된 동작](../../backend/app/modules/hub/infrastructure/remote.py)을 실행. 컨테이너 상태 변경에는 관리자 권한, 제어 허용, 인증 및 서버 버전·컨테이너 이름 확인 필요 |
| `GET /api/hub/desk` | [개인 독 설정](../features/quick-entry.md)과 방문 집계, 완료 기록, 최근 운영 이벤트 조회 |
| `PUT /api/hub/desk` | 조회한 `prefs` 전체와 `revision`을 전송. 새 버전을 포함한 설정을 반환하고 버전 충돌은 409로 거절 |
| `POST /api/hub/desk/certificate/{server}` | 소유한 활성 HTTPS 연결의 호스트, 발급자, 만료 시각 및 남은 일수 조회 |
| `POST /api/hub/desk/audio/{server}` | 활성 Jellyfin 연결에 `query`로 오디오 검색. 최대 40곡 |
| `GET /api/hub/desk/audio/{server}/{item}` | 동일 계정의 Jellyfin 원본 오디오를 중계. 단일 바이트 범위 요청 지원 |
| `GET /api/hub/feed` | 로그인 기기에서 볼 수 있는 알림과 활동, 기록 규칙, 서비스와 북마크 상태 |
| `GET /api/hub/stream` | SSE로 변경 시점과 버전을 전달. 데이터는 해당 API에서 갱신 |
| `POST /api/hub/seen`, `DELETE /api/hub/events/{id}` | 모두 읽음, 개별 기록 삭제 |
| `POST /api/hub/send` | `message`, `url`, `recipient` 전송. 수신자는 로그인 세션의 공개 ID이며 빈 문자열이면 내 모든 기기로 전달 |
| `PUT /api/hub/discord` | 알림 주소 설정. 빈 문자열로 해제 |
| `POST /api/hub/probes` | 위젯 ID와 항목을 지정해 기록 시작. 커스텀 카드와 Prometheus는 0부터 시작하는 항목 번호를 문자열로 지정 |
| `GET /api/hub/probes/{id}` | 일·주·월 구간별 시작 시각, 합계, 유효 표본 수, 전체 표본 수 |
| `POST /api/hub/probes/{id}/check`, `DELETE /api/hub/probes/{id}` | 즉시 측정, 규칙 및 이력 삭제 |

추가 서비스는 `/api/integrations/{provider}` 규약과 `{provider}.summary` 형식을 따릅니다. [공급자 ID와 입력 검증](../../backend/app/modules/sources/module.py), [지표 목록](../../backend/app/modules/sources/adapters.py)을 참조하세요. `custom.canvas`의 `formula` 블록은 `content`에 산술식을 저장하며 색상 조건에는 `conditional`, `threshold`, `comparison`, `warning`을 사용합니다.

### 위젯 기록, 측정과 이어보기

[화면에서 사용하기](../features/conditional-widgets.md) · [검증 형식](../../backend/app/modules/hub/workspace/orbit.py)

| 요청 | 범위와 동작 |
| --- | --- |
| `GET /api/hub/orbit/history` | 동기화를 켠 계정의 최근 7일 측정값. 선택 인자 `since`는 Unix 초 |
| `POST /api/hub/orbit/history` | `points`에 서로 다른 측정 원본 최대 120개를 전송. 항목별 `id`, `at`, `values`에 원본 ID, 시각, 수치 최대 18개를 지정 |
| `DELETE /api/hub/orbit/history` | `widget`으로 지정한 위젯의 모든 서버 측 기록을 삭제. 생략하면 내 전체 위젯 기록 삭제 |
| `POST /api/hub/orbit/replay` | `graph`, `series`와 초 단위 `cooldown`으로 최대 2,200개 관측값을 모의 실행 |
| `GET /api/hub/orbit/quality/sample` | 기본 1바이트, `download=true`일 때 1 MiB 응답 |
| `POST /api/hub/orbit/quality/upload` | 정확히 1 MiB의 원본 바이트를 전송하고 수신 크기 확인 |
| `GET`, `POST`, `DELETE /api/hub/orbit/quality` | 측정 이력 최대 120건 조회, 추가, 삭제. 삭제 시 `label`이 없으면 내 모든 위치의 측정값 삭제 |
| `GET /api/hub/orbit/briefing` | 이번 달 지출과 정기결제 예상액, 생활 알림. 일일 브리핑은 `GET /api/hub/briefing` |
| `GET`, `PUT`, `DELETE /api/hub/orbit/continue` | 내 재생 위치 조회와 저장. 개별 삭제는 PUT의 `remove=true`. DELETE는 `kind` 한 종류, 생략하면 전체 삭제 |
| `GET`, `POST /api/hub/orbit/podcasts` | 새 회차 알림 조회와 변경. 등록된 팟캐스트의 `url`, `enabled`를 전송 |
| `POST /api/hub/desk/video/{server}` | 활성 Jellyfin 연결에서 영상 검색. 빈 `query`는 서버 이어보기 목록 조회 |
| `GET /api/hub/desk/video/{server}/{item}` | 브라우저에서 원본 영상 재생 |
| `POST /api/hub/studio/devices`, `POST /api/hub/studio/rooms` | 같은 계정으로 수신을 허용한 기기 등록과 제어. 대상은 최대 16개 |

## 캘린더와 앱

개인 앱 모듈에서 활성화합니다. 로그인한 사용자 본인의 기록만 읽고 변경할 수 있습니다. 변경 요청에는 기존 포털과 동일하게 `X-CatppuccinDock: 1` 헤더가 필요합니다.

| 방식 | 경로 | 기능 |
| --- | --- | --- |
| GET | `/api/workspace` | 앱별 항목 수 `count`와 최근 저장 시각 `updated`(Unix 초). 본문은 제외합니다. |
| GET | `/api/workspace/{app}` | `revision`과 `records`를 반환합니다. 처음에는 빈 문자열과 빈 배열입니다. |
| PUT | `/api/workspace/{app}` | 읽은 버전과 새 배열을 보냅니다. 새 버전과 정규화된 내용을 반환합니다. 이전 버전은 409, 지원하지 않는 앱은 404, 형식 오류는 422, 크기 초과는 413입니다. |
| POST | `/api/workspace/feeds/{key}/refresh` | 자신의 구독에서 선택한 ID의 피드를 조회하고 최대 60개 항목의 식별자, 제목, 주소, 날짜를 반환합니다. |
| GET | `/api/music/youtube` | 이 계정의 검색 키 등록 여부인 `connected`만 반환합니다. |
| PUT · DELETE | `/api/music/youtube` | PUT은 `{"key":"…"}`를 받아 암호화해 저장합니다. DELETE는 등록된 키를 지웁니다. |
| POST | `/api/music/search` | `{"query":"검색어"}`로 외부 재생이 가능한 음악 영상 최대 20개의 `id`, `title`, `artist`를 조회합니다. 검색어는 1~120자이며 분당 최대 15회입니다. |

[기록 모델](../../backend/app/modules/personal/records.py)이 저장 가능한 25개 앱과 입력 필드를 정의합니다. `dock_app_documents`에는 계정과 앱 ID 조합당 JSONB 배열 하나가 저장됩니다. 최대 1,000건, 요청 본문 1 MiB이고 저장 시 기본값까지 포함한 배열 크기도 검사합니다. 다른 5개 앱은 파일을 브라우저에서 처리합니다. 위젯 `personal.app`의 `target_app`은 [앱 목록](../../frontend/src/features/apps/catalog.ts)의 ID 하나입니다. [사용 안내](../guides/apps.md)

## 작업 묶음과 공용 자료

쓰기 요청에는 기존 변경 요청 헤더를 사용한다. 계정과 권한은 서버에서 확인한다. 클라이언트는 마지막으로 읽은 버전으로 저장하고 409 응답을 받으면 최신 내용을 다시 읽어야 한다.

| 메서드 | 경로 | 저장 범위와 동작 |
| --- | --- | --- |
| GET, PUT | `/api/hub/projects` | 계정별 `points` 최대 30개와 `examples` 최대 50개를 버전으로 관리한다. 요청 전체는 1 MiB 이하다. |
| GET, PUT | `/api/admin/library/portal` | 운영자별 공용 구조를 읽거나 배포한다. 공개 링크 ID, 영역별 수신 회원 ID와 편집 허용 여부를 저장한다. |
| GET | `/api/library/portals` | 현재 계정의 수신 권한과 링크 접근 권한을 동시에 적용해 최신본과 적용본을 반환한다. |
| PUT | `/api/library/portals/{owner}` | `revision`과 `current`를 확인해 변경 수락, 구독 해제 또는 개인 별칭과 숨김 목록을 저장한다. |
| POST | `/api/hub/forms/send` | `X-Dock-Form`으로 공개 서식을 제출한다. `tracking`을 켜면 응답에 개별 접수 번호와 일회 표시 조회 토큰을 포함한다. |
| GET | `/api/hub/forms/track` | `X-Dock-Ticket`으로 해당 건의 번호·상태·만료 시각만 조회한다. 만료되거나 철회된 토큰은 404를 반환한다. |
| GET, PUT | `/api/hub/forms/tickets/{key}`, `/api/hub/forms/tickets/{key}/{item}` | 소유자가 앱별 접수 현황을 조회한다. 승인 후 칸반과 선택 일정·자산을 연결하거나 토큰을 철회한다. |
| GET, PUT | `/api/hub/fleet` | `plans.swaps`에 계정별 장비 교체 시나리오를 최대 50개 저장한다. 실제 장비 제어는 실행하지 않는다. |
| GET, PUT | `/api/hub/bulletin/{owner}/{key}` | 공유 공간의 게시판을 조회한다. `edits`의 각 게시물에 개별 버전을 사용한다. 충돌하지 않은 변경을 반영하고 `conflicts`에 검토할 ID를 반환한다. |

위 구조는 기존 `dock_records`의 JSONB 문서와 `dock_app_documents`의 계정별 앱 기록을 사용한다. 외부 요청의 조회 토큰은 해시로만 저장한다. 작업 파일, 읽기 위치, 브라우저에 보관한 암호화 사본 및 책자 출력은 기기에서 처리한다.
