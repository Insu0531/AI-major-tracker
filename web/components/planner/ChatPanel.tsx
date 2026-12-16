"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  blockAuthor, CHAT_MAX, CHAT_PAGE, clearBlocks, deleteMessage, getNick, loadMessages, reportMessage, rerollNick, sendMessage,
  subscribeChat, type ChatMessage,
} from "@/lib/chat";
import { signInWithGoogle } from "@/lib/account";
import { track } from "@/lib/analytics";
import { readLocal, writeLocal } from "@/lib/planner/storage";
import Icon from "./Icon";

const RULES_KEY = "knu_chat_rules_ok_v1";
const hm = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });

/** 전체 오픈 채팅 창. 로그인 안 했으면 로그인 안내만. */
export default function ChatPanel({ myId, flash }: { myId: string | null; flash: (m: string) => void }) {
  const [rulesOk, setRulesOk] = useState(() => readLocal<boolean>(RULES_KEY, false));

  if (!myId) {
    return (
      <div className="pl-modal-body pl-chat-gate">
        <p>로그인 후 이용할 수 있습니다. 닉네임은 무작위로 정해집니다.</p>
        <button className="pl-btn primary lg" onClick={() => { track("login_clicked", { from: "chat" }); void signInWithGoogle(); }}>구글로 로그인</button>
      </div>
    );
  }
  if (!rulesOk) {
    return (
      <div className="pl-modal-body pl-chat-gate">
        <b>들어가기 전에</b>
        <ul className="pl-chat-rules">
          <li>닉네임은 무작위로 정해지며 이름·이메일은 공개되지 않습니다.</li>
          <li>욕설, 비하, 광고, 개인정보(연락처·학번) 게시 금지</li>
          <li>신고 3회 시 메시지 삭제, 반복 시 이용 제한</li>
          <li>대화는 7일 후 자동 삭제</li>
        </ul>
        <button className="pl-btn primary lg" onClick={() => { writeLocal(RULES_KEY, true); setRulesOk(true); track("chat_rules_ok"); }}>확인</button>
      </div>
    );
  }
  return <ChatRoom myId={myId} flash={flash} />;
}

function ChatRoom({ myId, flash }: { myId: string; flash: (m: string) => void }) {
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [more, setMore] = useState(false);
  const [nick, setNick] = useState("");
  const [online, setOnline] = useState(0);
  const [live, setLive] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [unseen, setUnseen] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const keepScroll = useRef<number | null>(null);

  const scrollDown = useCallback(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setUnseen(0);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([loadMessages(), getNick()])
      .then(([m, n]) => { if (!alive) return; setMsgs(m); setMore(m.length >= CHAT_PAGE); setNick(n); })
      .catch((e: Error) => { if (alive) { setMsgs([]); flash(e.message); } });
    const stop = subscribeChat(myId, {
      insert: (m) => {
        setMsgs((prev) => (prev && !prev.some((x) => x.id === m.id) ? [...prev, m] : prev));
        if (!atBottom.current && m.user_id !== myId) setUnseen((n) => n + 1);
      },
      remove: (id) => setMsgs((prev) => prev?.filter((x) => x.id !== id) ?? prev),
      online: setOnline,
      status: setLive,
    });
    track("chat_opened");
    return () => { alive = false; stop(); };
  }, [myId, flash]);

  // 새 메시지: 맨 아래를 보고 있었으면 따라 내려감. 이전 대화를 불러왔으면 보던 자리 유지
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (keepScroll.current !== null) { el.scrollTop = el.scrollHeight - keepScroll.current; keepScroll.current = null; return; }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (atBottom.current) setUnseen(0);
  };

  const loadOlder = async () => {
    if (!msgs?.length) return;
    try {
      const older = await loadMessages(msgs[0].id);
      const el = listRef.current;
      if (el) keepScroll.current = el.scrollHeight - el.scrollTop;
      setMsgs((prev) => [...older, ...(prev ?? [])]);
      setMore(older.length >= CHAT_PAGE);
    } catch (e) { flash((e as Error).message); }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const m = await sendMessage(body);
      setText("");
      atBottom.current = true;
      setMsgs((prev) => (prev && !prev.some((x) => x.id === m.id) ? [...prev, m] : prev));
      track("chat_sent", { len: body.length });
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const act = async (m: ChatMessage, what: "delete" | "report" | "block") => {
    setMenuFor(null);
    try {
      if (what === "delete") {
        await deleteMessage(m.id);
        setMsgs((prev) => prev?.filter((x) => x.id !== m.id) ?? prev);
      } else if (what === "report") {
        const gone = await reportMessage(m.id);
        if (gone) setMsgs((prev) => prev?.filter((x) => x.id !== m.id) ?? prev);
        flash(gone ? "삭제되었습니다" : "신고되었습니다");
      } else {
        if (!window.confirm(`${m.nick}님을 차단하시겠습니까?`)) return;
        await blockAuthor(m.id);
        setMsgs((prev) => prev?.filter((x) => x.user_id !== m.user_id) ?? prev);
        flash("차단되었습니다");
      }
      track(`chat_${what}`);
    } catch (e) { flash((e as Error).message); }
  };

  const left = CHAT_MAX - text.length;

  return (
    <div className="pl-chat">
      <div className="pl-chat-bar">
        <span className="pl-chat-online" data-live={live}>{live ? `지금 ${Math.max(online, 1)}명` : "연결 중…"}</span>
        <span className="pl-chat-me">
          내 닉네임 <b>{nick || "…"}</b>
          <button className="pl-link" onClick={async () => {
            try { setNick(await rerollNick()); track("chat_nick_reroll"); } catch (e) { flash((e as Error).message); }
          }}>바꾸기</button>
        </span>
        <button className="pl-link" onClick={async () => {
          try { await clearBlocks(); const m = await loadMessages(); setMsgs(m); setMore(m.length >= CHAT_PAGE); flash("차단이 해제되었습니다"); }
          catch (e) { flash((e as Error).message); }
        }}>차단 해제</button>
      </div>

      <div className="pl-chat-list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-label="채팅 메시지">
        {msgs === null ? <div className="pl-empty">불러오는 중…</div>
          : msgs.length === 0 ? <div className="pl-empty">메시지 없음</div>
          : (
            <>
              {more && <button className="pl-btn sm pl-chat-older" onClick={loadOlder}>이전 대화 더 보기</button>}
              {msgs.map((m, i) => {
                const mine = m.user_id === myId;
                const newDay = i === 0 || dayOf(msgs[i - 1].created_at) !== dayOf(m.created_at);
                const sameAuthor = !newDay && i > 0 && msgs[i - 1].user_id === m.user_id;
                return (
                  <div key={m.id}>
                    {newDay && <div className="pl-chat-day">{dayOf(m.created_at)}</div>}
                    <div className="pl-chat-msg" data-mine={mine} data-cont={sameAuthor}>
                      {!mine && !sameAuthor && <div className="pl-chat-nick">{m.nick}</div>}
                      <div className="pl-chat-row">
                        <div className="pl-chat-bubble">{m.body}</div>
                        <time dateTime={m.created_at}>{hm(m.created_at)}</time>
                        <button className="pl-chat-more" aria-label="메시지 메뉴" aria-expanded={menuFor === m.id} onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}>⋯</button>
                      </div>
                      {menuFor === m.id && (
                        <div className="pl-chat-acts">
                          {mine
                            ? <button className="pl-btn sm" onClick={() => act(m, "delete")}>삭제</button>
                            : <>
                                <button className="pl-btn sm" onClick={() => act(m, "report")}>신고</button>
                                <button className="pl-btn sm" onClick={() => act(m, "block")}>차단</button>
                              </>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
      </div>
      {unseen > 0 && <button className="pl-btn sm primary pl-chat-new" onClick={scrollDown}>새 메시지 {unseen}개 <Icon name="arrowDown" /></button>}

      <form className="pl-chat-input" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea className="pl-field" rows={1} name="chat-message" aria-label="메시지" placeholder="메시지 입력" autoComplete="off"
          value={text} maxLength={CHAT_MAX} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // 한글 입력 중(조합 중) Enter는 글자 확정이라 보내지 않음
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }} />
        <button className="pl-btn primary" disabled={!text.trim() || sending}>보내기</button>
        {left <= 50 && <span className="pl-chat-left" aria-live="polite">{left}자 남음</span>}
      </form>
    </div>
  );
}
