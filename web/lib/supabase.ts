/**
 * Supabase 클라이언트 (구글 로그인 · 보관함 동기화 · 친구).
 * 켜는 조건: NEXT_PUBLIC_SUPABASE_URL · NEXT_PUBLIC_SUPABASE_ANON_KEY 가 있고, NEXT_PUBLIC_ACCOUNTS_LIVE=1 일 때.
 * 그 전에는 로그인·친구 버튼이 "준비 중"으로만 보이고 나머지는 지금처럼 동작한다.
 * 라이브러리(약 50KB gzip)는 계정 기능이 켜졌을 때만 동적으로 불러온다 — 꺼져 있으면 첫 화면 번들에 안 들어감.
 * DB 구조와 권한 규칙은 저장소 루트의 supabase/schema.sql.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const LIVE = process.env.NEXT_PUBLIC_ACCOUNTS_LIVE === "1";

export const accountsEnabled = () => !!(LIVE && URL && KEY && typeof window !== "undefined");

let client: Promise<SupabaseClient> | null = null;

/** 계정 기능이 켜져 있으면 클라이언트(처음 한 번만 불러옴), 아니면 null */
export function getSupabase(): Promise<SupabaseClient> | null {
  if (!accountsEnabled()) return null;
  client ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } }));
  return client;
}
