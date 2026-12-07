# 외부 스킬 (2026-12-07 추가)

Claude Code가 이 레포에서 작업할 때 자동으로 쓰는 스킬. 원본을 그대로 복사했고, 네트워크로 규칙을 받아 오거나 외부로 보내는 코드는 없음을 확인함.

| 스킬 | 출처 | 라이선스 | 쓰임 |
|---|---|---|---|
| frontend-design | anthropics/skills | Apache-2.0 | 화면을 새로 만들거나 고칠 때 디자인 방향 |
| webapp-testing | anthropics/skills | Apache-2.0 | Playwright로 실제 화면 확인 (`scripts/with_server.py`) |
| react-best-practices | vercel-labs/agent-skills | MIT | React/Next.js 성능 규칙 |
| composition-patterns | vercel-labs/agent-skills | MIT | 컴포넌트 구조(큰 컴포넌트 나누기, props 정리) |
| web-design-guidelines | vercel-labs/agent-skills | MIT | 접근성·UX 점검 (규칙은 `references/command.md`에 고정본) |
| accessibility-review | anthropics/knowledge-work-plugins `design/` (Design 플러그인) | Apache-2.0 | WCAG 2.1 AA 점검: 대비·키보드·스크린리더 |
| design-critique | 위와 같음 | Apache-2.0 | 화면별 디자인 비평 |
| ux-copy | 위와 같음 | Apache-2.0 | 버튼·안내·오류 문구 다듬기 |

업데이트: 원본 레포에서 해당 폴더를 다시 복사하고 바뀐 내용을 읽어 본 뒤 커밋.
