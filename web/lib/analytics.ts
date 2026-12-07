/**
 * 사용 패턴 분석: PostHog + Google Analytics 4. 둘 다 환경변수가 있을 때만 켜진다.
 *
 * - NEXT_PUBLIC_POSTHOG_KEY 가 없으면 PostHog는 아무것도 보내지 않는다 (로컬 개발 · 키 발급 전).
 *   익명 ID만 사용, 세션 녹화 끔, 쿠키 대신 localStorage. IP 저장은 PostHog 프로젝트 설정
 *   "Discard client IP data"로 막는다.
 * - NEXT_PUBLIC_GA_ID (G-XXXXXXX) 가 있으면 GA4도 켠다. 방문자 수·유입 경로·기기 같은 기본 통계용.
 *   GA4는 방문자 구분에 자사 쿠키(_ga)를 쓴다. 광고 신호·광고 개인화는 끈다.
 *   track()으로 보내는 이벤트는 GA4에도 같은 이름으로 보낸다 (값은 GA 제한에 맞게 잘라서).
 * - 사용자가 메뉴에서 "사용 통계 보내지 않기"를 켜면 둘 다 멈춘다 (localStorage `knu_analytics_optout`).
 */
import type { PostHog } from "posthog-js";

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";
const GA_ID = process.env.NEXT_PUBLIC_GA_ID;
const OPTOUT_KEY = "knu_analytics_optout";

type Gtag = (...args: unknown[]) => void;
declare global { interface Window { dataLayer?: unknown[]; gtag?: Gtag; [k: `ga-disable-${string}`]: boolean } }

let ph: PostHog | null = null;
let starting: Promise<void> | null = null;
let gaStarted = false;
const queue: [string, Record<string, unknown> | undefined][] = [];

export const analyticsEnabled = () => !!(KEY || GA_ID);

export function isOptedOut(): boolean {
  try { return localStorage.getItem(OPTOUT_KEY) === "1"; } catch { return false; }
}

export function setOptOut(optOut: boolean) {
  try { localStorage.setItem(OPTOUT_KEY, optOut ? "1" : "0"); } catch { /* 무시 */ }
  if (GA_ID && typeof window !== "undefined") window[`ga-disable-${GA_ID}`] = optOut;
  if (!optOut) void initAnalytics();
  if (ph) { if (optOut) ph.opt_out_capturing(); else ph.opt_in_capturing(); }
}

function initGA() {
  if (!GA_ID || gaStarted) return;
  gaStarted = true;
  window[`ga-disable-${GA_ID}`] = false;
  window.dataLayer = window.dataLayer || [];
  // gtag.js는 arguments 객체를 그대로 dataLayer에 넣어야 동작한다.
  window.gtag = function gtag() { // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag("config", GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
  document.head.appendChild(s);
}

/** GA4 이벤트 값 제한: 이름 40자, 문자열 값 100자, 원시값만. */
function gaEvent(event: string, props?: Record<string, unknown>) {
  if (!window.gtag) return;
  const params: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(props ?? {}).slice(0, 25)) {
    if (typeof v === "number" || typeof v === "boolean") params[k.slice(0, 40)] = v;
    else if (typeof v === "string") params[k.slice(0, 40)] = v.slice(0, 100);
    else if (Array.isArray(v)) params[k.slice(0, 40)] = v.join(",").slice(0, 100);
  }
  window.gtag("event", event.slice(0, 40), params);
}

export function initAnalytics(): Promise<void> {
  if (!analyticsEnabled() || typeof window === "undefined" || isOptedOut()) return Promise.resolve();
  initGA();
  if (!KEY) return Promise.resolve();
  if (starting) return starting;
  starting = import("posthog-js").then(({ default: posthog }) => {
    posthog.init(KEY, {
      api_host: HOST,
      person_profiles: "identified_only", // 익명 이벤트만 (개인 프로필 만들지 않음)
      persistence: "localStorage",        // 쿠키 사용 안 함
      autocapture: true,                  // 클릭·입력 등 기본 상호작용
      capture_pageview: true,
      capture_pageleave: true,
      disable_session_recording: true,
      mask_all_text: false,
      mask_all_element_attributes: false,
    });
    ph = posthog;
    for (const [e, p] of queue.splice(0)) ph.capture(e, p);
  });
  return starting;
}

/** 이벤트 기록. PostHog 초기화 전에 들어온 이벤트는 모아 두었다가 보낸다. */
export function track(event: string, props?: Record<string, unknown>) {
  if (!analyticsEnabled() || typeof window === "undefined" || isOptedOut()) return;
  if (GA_ID) { initGA(); gaEvent(event, props); }
  if (!KEY) return;
  if (ph) ph.capture(event, props);
  else { queue.push([event, props]); void initAnalytics(); }
}
