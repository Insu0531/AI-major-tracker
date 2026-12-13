# 계정 · 친구 기능 설정 (Supabase + 구글 로그인)

환경변수가 다 들어가기 전에는 상단에 "로그인 · 친구 [준비 중]" 버튼만 보이고(누르면 안내 문구), 나머지는 로그인 없이 지금처럼 동작한다.
아래를 끝내고 Vercel에 환경변수 3개를 넣고 다시 배포하면 실제 로그인으로 바뀐다.

## 1. Supabase 프로젝트 만들기
1. https://supabase.com 가입 → **New project**
2. Region: **Asia-Pacific** (실제 배정: Northeast Asia (Tokyo)) · DB 비밀번호는 아무 강한 값(이후 거의 안 씀)
   - 지역이 바뀌면 `web/app/privacy/page.tsx`의 국외 이전 표도 같이 고칠 것
3. 만들어지면 왼쪽 **SQL Editor** → 이 폴더의 `schema.sql` 내용을 통째로 붙여 넣고 **Run**
   (여러 번 실행해도 안전하다. 표 3개 · 권한 규칙 · 함수 7개가 생긴다)

## 2. 구글 로그인 키 만들기 (Google Cloud Console)
1. https://console.cloud.google.com → 프로젝트 만들기 (예: knu-timetable)
2. **API 및 서비스 → OAuth 동의 화면**: 외부(External), 앱 이름 "KNU 시간표 마법사", 지원 이메일, 개발자 연락처 입력 → 저장
   - 범위(Scopes)는 기본(email, profile, openid)만
   - 게시 상태를 **프로덕션으로 게시**해야 아무 구글 계정이나 로그인 가능 (테스트 상태면 등록한 테스트 사용자만)
3. **사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**
   - 유형: 웹 애플리케이션
   - 승인된 리디렉션 URI: `https://<프로젝트ID>.supabase.co/auth/v1/callback`
     (Supabase → Authentication → Providers → Google 화면에 정확한 주소가 나온다)
4. 만들어진 **클라이언트 ID / 클라이언트 보안 비밀번호**를 복사

## 3. Supabase에 구글 연결
1. Supabase → **Authentication → Providers → Google** → Enable, 위 ID·비밀번호 붙여 넣기 → Save
2. **Authentication → URL Configuration**
   - Site URL: `https://knuclass.vercel.app`
   - Redirect URLs에 추가: `https://knuclass.vercel.app/`, `http://localhost:3000/`, `https://*-insu0531.vercel.app/` (미리보기 배포용)

## 4. Vercel 환경변수
Supabase → **Project Settings → API** 에서 복사해 Vercel → Settings → Environment Variables 에 추가 → Redeploy

| 이름 | 값 |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL (`https://xxxx.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` `public` 키 (공개용 키라 브라우저에 노출돼도 됨. **service_role 키는 절대 넣지 말 것**) |
| `NEXT_PUBLIC_ACCOUNTS_LIVE` | `1` — 이 값을 넣어야 버튼이 "준비 중"에서 실제 로그인으로 바뀐다 (다 확인한 뒤 마지막에) |

로컬에서 시험하려면 `web/.env.local`에 같은 두 줄을 넣고 `npm run dev`.

## 동작 요약
- 로그인은 선택. 로그인하면 보관함이 계정에 저장되고, 이 브라우저 저장본은 "계정으로 옮기기"로 옮긴다.
- 학기마다 **대표 시간표** 하나 → 친구에게 보이는 시간표.
- 친구는 **초대 링크/코드**로만 맺는다 (이메일 검색 없음). 친구에게는 이름 + 대표 시간표(과목명·시간·교수님·학점)만 보이고 강의실·이메일은 안 보인다.
- 권한 검사는 전부 DB에서 한다(RLS + `security definer` 함수). 로컬 PostgreSQL 16에서 다른 사람 데이터 차단, 친구 아닌 사람 차단, 초대 코드 직접 수정 차단, 탈퇴 시 전체 삭제를 확인했다.
- 회원 탈퇴: 메뉴 → 회원 탈퇴 → 계정·시간표·친구 관계 즉시 삭제.

## 오픈 채팅 켜기 (선택)
계정 기능이 켜진 뒤에만 쓸 수 있다.
1. Supabase SQL Editor에 `chat.sql`을 붙여 넣고 **Run** (여러 번 실행해도 안전)
2. **Database → Publications → supabase_realtime**에 `chat_messages`가 켜져 있는지 확인 (chat.sql이 자동으로 추가함)
3. Vercel 환경변수 `NEXT_PUBLIC_CHAT_LIVE` = `1` → Redeploy. 그 전에는 화면에 채팅 버튼이 아예 없다.

### 규칙 (DB에서 강제)
- 로그인한 사람만 읽고 쓴다. 이름은 무작위 닉네임(예: 졸린 다람쥐 0412)만 보이고, 직접 입력은 안 된다. 닉네임 바꾸기는 하루 3번.
- 한 번에 300자, 2초에 1번 · 1분에 10번까지. 간단한 금칙어(욕설·도박 광고)는 보낼 때 막힌다.
- 서로 다른 3명이 신고하면 바로 지워지고 `chat_removed`에 30일 보관된다. "이 사람 숨기기"는 나에게만 적용.
- 대화는 7일 뒤 자동 삭제(새 메시지가 올 때 정리), 회원 탈퇴 시 내 메시지도 즉시 삭제.

### 운영자 할 일 (Table Editor)
- 메시지 지우기: `chat_messages`에서 행 삭제 → 모든 사람 화면에서 바로 사라짐
- 이용 정지: `chat_bans`에 `user_id`, `until`(비우면 영구), `reason` 추가. `user_id`는 `chat_messages`·`chat_removed`의 행에서 확인
- 신고로 지워진 메시지 확인: `chat_removed`
- 금칙어 추가: `chat.sql`의 `chat_before_insert` 안 정규식을 고쳐 다시 Run

로컬 PostgreSQL 16(auth 스키마 흉내)에서 확인: 비로그인 읽기·쓰기 차단, 다른 사람 이름·닉네임 사칭 차단, 남의 메시지 삭제·수정 차단, 도배(2초·1분 10개)·금칙어·빈 글·300자 초과 차단, 3명 신고 시 삭제, 숨기기·되돌리기, 닉네임 하루 3번, 이용 정지, 7일 지난 메시지 정리, 탈퇴 시 메시지·닉네임 삭제.
개인정보처리방침(`web/app/privacy/page.tsx`)에 채팅 항목이 들어가 있다. 규칙(보관 기간 등)을 바꾸면 같이 고칠 것.
