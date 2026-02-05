# sns-maker-hub-frontend

SNS Maker Hub 상태 대시보드 프론트엔드입니다. `/api/status`를 통해 허브 상태, 큐, 최근 작업/게시물을 표시합니다.

## 요구사항
- Node.js 18+ (권장)

## 로컬 실행
```powershell
npm install
npm run dev
```
- 기본 주소: `http://localhost:5173`
- API는 `http://localhost:8000`에서 동작해야 합니다.
- Vite 프록시가 `/api`, `/health`, `/naver`, `/posts`, `/auth`, `/profile`, `/jobs`를 API로 전달합니다. (`vite.config.ts`)

## 빌드
```powershell
npm run build
npm run preview
```

## 테스트
```powershell
npm run test
npm run test:run
```

## 배포
- `dist/`를 웹 루트에 배포합니다.
- API는 같은 도메인에서 `/api`로 접근 가능해야 합니다.
- 예시 Nginx 설정: `D:\workspace\sns-maker-hub\deploy\nginx\sns-maker.conf`

## 네이버 연동 UI
- 대시보드 하단에서 `user_id`를 입력해 `/naver/set`을 호출합니다.
- `인증 링크 생성`을 누르면 `/naver/link` 결과를 받아 새 창에서 네이버 인증을 진행합니다.
- 인증이 완료되면 `최신 글 게시`로 `/naver/publish`를 호출할 수 있습니다.
- 최근 게시물 상세에서 특정 글을 선택해 게시할 수도 있습니다.

## 로그인
- 대시보드 진입 시 네이버 로그인 화면이 표시됩니다.
- `/auth/naver/login`으로 이동해 인증을 완료합니다.

## 일일 회고(깃 분석) 작업 등록
- `작업` 화면에서 `repo_path`를 태그처럼 여러 개 추가하고, `author_query`, `since`, `until`, `max_commits`를 입력해 작업을 저장할 수 있습니다.
- 프론트는 `POST /jobs`로 `task=git_author_post` payload를 저장합니다.
- 여러 `repo_path`를 넣으면 경로별로 작업을 각각 생성합니다.
- `sns-maker` 워커가 `/jobs/next`를 폴링해 처리한 뒤, 결과를 Hub `posts`에 저장합니다.

## 프로필 업데이트
- 로그인 후 `프로필/텔레그램 인증` 섹션에서 `/profile` 조회가 가능합니다.
- `텔레그램 인증 챌린지 생성` 버튼은 `POST /profile/telegram/challenge`를 호출합니다.
- 응답의 `start_command`를 텔레그램 봇에 전송하면, 봇이 `POST /telegram/verify/complete`를 호출해 `telegram_id`를 갱신합니다.
- nonce는 5분 유효하며 인증 실패 5회 시 해당 nonce는 폐기되어 다시 발급해야 합니다.


## 트러블슈팅
- `/api/status` 404: 허브 API 미실행 또는 리버스 프록시 경로 오류
- CORS 오류: 서로 다른 도메인에서 호출 시 프록시 또는 동일 도메인 배포 필요
