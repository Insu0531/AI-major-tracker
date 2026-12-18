import type { Metadata } from "next";
import PlannerClient from "@/components/planner/PlannerClient";
import "./planner.css";

export const metadata: Metadata = {
  title: "KNU 시간표 마법사",
  description: "경북대 시간표 자동 생성. 전공·교양·교직 과목을 담으면 겹치지 않는 조합을 만듭니다. 타학과 개설 전공 인정 과목 포함.",
};

// 시간표 검색 화면 (구버전 /old는 2026-11-11 삭제, /old 주소는 여기로 연결)
export default function Home() {
  return (
    <>
      {/* 글꼴 CDN 연결을 미리 열어 첫 글자 표시를 앞당김 */}
      <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
      <link
        rel="stylesheet"
        href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        precedence="default"
      />
      <PlannerClient />
    </>
  );
}
