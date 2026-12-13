/**
 * 전체 오픈 채팅. 권한·도배·금칙어·신고 처리는 전부 DB에서 한다 — supabase/chat.sql 참고.
 * 켜는 조건: 계정 기능(accountsEnabled) + NEXT_PUBLIC_CHAT_LIVE=1. 꺼져 있으면 화면에 채팅이 아예 안 보인다.
 */
import { accountsEnabled, getSupabase } from "./supabase";

export type ChatMessage = { id: number; user_id: string; nick: string; body: string; created_at: string };

export const chatEnabled = () => accountsEnabled() && process.env.NEXT_PUBLIC_CHAT_LIVE === "1";
export const CHAT_MAX = 300;
const PAGE = 50;
const COLS = "id, user_id, nick, body, created_at";

const need = async () => {
  const c = getSupabase();
  if (!c) throw new Error("채팅이 꺼져 있어요");
  return c;
};
const check = <T,>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

/** 최근 메시지 (오래된 것 → 새것 순). before를 주면 그보다 앞의 메시지 */
export async function loadMessages(before?: number): Promise<ChatMessage[]> {
  let q = (await need()).from("chat_messages").select(COLS).order("id", { ascending: false }).limit(PAGE);
  if (before) q = q.lt("id", before);
  return (check(await q) as ChatMessage[]).reverse();
}
export const CHAT_PAGE = PAGE;

export async function sendMessage(body: string): Promise<ChatMessage> {
  return check(await (await need()).from("chat_messages").insert({ body }).select(COLS).single()) as ChatMessage;
}

export async function deleteMessage(id: number) { check(await (await need()).from("chat_messages").delete().eq("id", id)); }
/** 신고. 3명이 신고해서 지워졌으면 true */
export async function reportMessage(id: number): Promise<boolean> { return check(await (await need()).rpc("report_chat_message", { p_id: id })) as boolean; }
export async function blockAuthor(id: number) { check(await (await need()).rpc("block_chat_author", { p_id: id })); }
export async function clearBlocks() { check(await (await need()).rpc("clear_chat_blocks")); }
export async function getNick(): Promise<string> { return check(await (await need()).rpc("get_chat_nick")) as string; }
export async function rerollNick(): Promise<string> { return check(await (await need()).rpc("reroll_chat_nick")) as string; }

/**
 * 실시간 구독: 새 메시지·지워진 메시지 + 지금 접속한 사람 수(presence).
 * 돌려준 함수를 부르면 구독을 끊는다.
 */
export function subscribeChat(
  myId: string,
  on: { insert: (m: ChatMessage) => void; remove: (id: number) => void; online: (n: number) => void; status: (ok: boolean) => void },
): () => void {
  let stop = () => {};
  let alive = true;
  need().then((sb) => {
    if (!alive) return;
    const ch = sb.channel("open-chat", { config: { presence: { key: myId } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, (p) => on.insert(p.new as ChatMessage))
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_messages" }, (p) => {
        const id = (p.old as { id?: number }).id;
        if (id) on.remove(id);
      })
      .on("presence", { event: "sync" }, () => on.online(Object.keys(ch.presenceState()).length))
      .subscribe((s) => {
        on.status(s === "SUBSCRIBED");
        if (s === "SUBSCRIBED") void ch.track({ at: Date.now() });
      });
    stop = () => { void sb.removeChannel(ch); };
  });
  return () => { alive = false; stop(); };
}
