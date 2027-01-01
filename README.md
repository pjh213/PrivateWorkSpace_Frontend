# PrivateWorkSpace_Frontend

[Spring Boot 백엔드](https://github.com/pjh213/PrivateWorkSpace_Backend)의 세션을 사용하는 한국어 개인 대시보드입니다. React 19, TypeScript, Vite, TanStack Query로 만들었습니다.

- Google 로그인과 로그아웃, 승인 대기 신청 ID 복사, 세션 만료 처리
- 권한별 기기 목록 및 상태 조회, 확인 후 Wake-on-LAN 전송, 30초 재요청 제한
- 소유자 전용 회원 검색, 상태 필터, 승인·차단 및 기능별 권한 편집
- 파일 권한은 설정만 가능합니다. 실제 파일 관리와 캘린더는 후속 작업입니다.

## 로컬 실행

Node.js 24와 npm을 사용합니다. Spring Boot는 로그인과 권한 API를 포함한 최신 develop으로 실행합니다. Google 콜백은 `http://localhost:8080/login/oauth2/code/google`로 설정합니다.

1. 서버에서 백엔드를 실행한다면 메인 PC의 기존 8080 SSH 터널을 종료합니다. 아래의 사용자와 서버를 본인 환경에 맞게 바꿔 실행하고 창을 열어 둡니다.

   ```sh
   ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18080:127.0.0.1:8080 사용자@서버
   ```

   메인 PC에서 백엔드도 실행한다면 SSH 없이 Spring Boot의 HTTP 포트만 18080으로 지정합니다.

2. 다른 터미널에서 프론트엔드 저장소 루트로 이동합니다.

   ```sh
   npm ci
   npm run dev
   ```

3. [http://localhost:8080](http://localhost:8080)을 열어 Google로 로그인합니다. 콜백과 로그인 시작 주소가 같은 호스트여야 합니다. 새 사용자는 신청 ID를 소유자에게 전달하고 승인 후 다시 로그인합니다.

## 연결과 권한

- Vite는 기본적으로 `http://127.0.0.1:18080`에 연결합니다. 다른 주소가 필요하면 `.env.example`을 `.env.local`로 복사해 `BACKEND_URL`을 바꿉니다. Google 시크릿, DB 자격 증명, 실제 기기 주소는 프론트엔드에 넣지 않습니다.
- `/api/`와 `/oauth2/`를 프록시하고 Google 콜백에서 세션 쿠키를 전달합니다. 로그인 성공 시 대시보드로, 대기 상태라면 신청 화면으로 돌아갑니다. 접근 권한은 서버에서 검사합니다. 변경 요청 직전 CSRF 토큰을 읽습니다.
- 기기 조회와 켜기 권한은 독립적입니다. 켜기만 허용한 회원은 백엔드의 고정 기기 ID `main`을 사용합니다. 전송 성공 후 실제 전원 상태는 별도로 확인하세요. 기기 목록이 비어 있으면 백엔드의 WOL 설정을 확인합니다.
- Vite dev와 preview는 로컬 확인용입니다. `dist`에 서버 프록시는 포함되지 않습니다. 외부 배포 시 HTTPS 리버스 프록시와 콜백 처리, 세션 쿠키 전달을 별도로 구성합니다.

## 검증

```sh
npm run check
npm run build
npx playwright install chromium
npm test
```

테스트는 로컬 5185와 18085 포트를 사용합니다. Google 로그인과 기기 제어 및 회원 변경은 테스트 응답으로 검증합니다. 실제 로그인이나 패킷 전송은 발생하지 않습니다. 빌드한 화면은 `npm run preview`로 확인합니다.

## 기여 흐름

1. 이슈에 목표와 완료 조건을 기록합니다.
2. 최신 `develop`에서 `<유형>/<이슈번호>-<설명>` 브랜치를 만듭니다. 예시는 `feat/1-workspace-dashboard`입니다.
3. 커밋은 `유형: 변경 요약 (#이슈번호)` 형식을 사용합니다. 기능은 `feat`, 수정은 `fix`, 설정은 `chore`, 문서는 `docs`로 구분합니다.
4. 포맷 검사, 빌드와 테스트를 실행하고 이슈와 검증 결과를 적어 `develop`으로 PR을 보냅니다. 필요하면 `npm run format`으로 코드를 정리합니다.
