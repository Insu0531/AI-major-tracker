import type { Metadata, Viewport } from "next";
import { Analytics } from "@vercel/analytics/next";
import KakaoInit from "@/components/KakaoInit";
import "./globals.css";

export const metadata: Metadata = {
  // 카톡·SNS 링크 미리보기(og:image는 app/opengraph-image.png)가 절대 주소를 쓰도록
  metadataBase: new URL("https://knuclass.vercel.app"),
  title: "KNU 시간표 마법사",
  description: "경북대학교 학생을 위한 시간표 자동 생성 서비스, KNU 시간표 마법사",
  openGraph: {
    title: "KNU 시간표 마법사",
    description: "경북대 시간표 자동 생성. 전공·교양·교직 과목을 담으면 겹치지 않는 조합을 만듭니다.",
    siteName: "KNU 시간표 마법사",
    locale: "ko_KR",
    type: "website",
  },
};

// 휴대폰 주소창 색을 화면 바탕과 맞춤 (확대는 막지 않음)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f9f6f2",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="h-full">
      <body className="min-h-full flex flex-col">{children}<Analytics /><KakaoInit /></body>
    </html>
  );
}
