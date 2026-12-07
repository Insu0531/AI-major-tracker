import type { Slot } from "@/lib/planner/types";

/**
 * 다른 시간표 비교용 작은 그림 (결과 머리 띠). 글자 없이 색 블록만 — 공강 요일·몰린 시간대를 모양으로 비교.
 * 월~금 9~18시가 기본, 그 밖의 수업이 있으면 범위를 넓힌다. 장식이라 aria-hidden (뜻은 버튼 글자로).
 */
export default function MiniTimetable({ items }: { items: { slots: Slot[]; color: string }[] }) {
  const all = items.flatMap((i) => i.slots);
  const days = all.some(([d]) => d === 5) ? 6 : 5;
  const h0 = Math.min(9 * 60, ...all.map(([, s]) => s));
  const h1 = Math.max(18 * 60, ...all.map(([, , e]) => e));
  const span = h1 - h0;
  return (
    <span className="pl-mini" aria-hidden>
      {items.flatMap((it, k) => it.slots.filter(([d]) => d < days).map(([d, s, e], j) => (
        <i key={`${k}-${j}`} style={{
          left: `${(d / days) * 100}%`, width: `calc(${100 / days}% - 1px)`,
          top: `${((s - h0) / span) * 100}%`, height: `${((e - s) / span) * 100}%`, background: it.color,
        }} />
      )))}
    </span>
  );
}
