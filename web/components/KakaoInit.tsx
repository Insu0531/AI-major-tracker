"use client";

import Script from "next/script";
import { KAKAO_JS_KEY } from "@/lib/kakaoShare";

// 카카오 SDK는 공유 버튼을 누를 때만 쓰니, 첫 화면이 다 뜬 뒤 한가할 때 불러옴 (lazyOnload)
export default function KakaoInit() {
  return (
    <Script
      src="https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js"
      strategy="lazyOnload"
      onLoad={() => {
        if (!window.Kakao?.isInitialized?.()) {
          window.Kakao?.init(KAKAO_JS_KEY);
        }
      }}
    />
  );
}
