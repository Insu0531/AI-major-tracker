/**
 * 시간표 조합 엔진 (순수 함수, Web Worker에서 실행)
 *
 * - 필수(must) 과목은 반드시 1개 분반 선택, 후보(maybe) 과목은 선택 또는 미포함
 * - 시간 충돌: 요일별 32비트 마스크 (07:00~23:00, 30분 단위) → AND 한 번으로 검사
 * - 백트래킹 + 가지치기 (학점 상한/하한, 조건 위반 분반 사전 제거)
 * - 결과는 정렬 기준 상위 LIMIT개만 힙으로 유지 (전체 조합을 메모리에 쌓지 않음)
 * - "더 넣을 수 있는데 뺀" 조합은 제외 (후보 과목 중 충돌 없이 추가 가능한 게 남아 있으면 버림)
 */
import type { ComboMetrics, Conditions, EngineGroup, EngineOption, EngineResponse, EngineResult, Slot, SortKey } from "./types";

const BASE_MIN = 7 * 60;
const UNIT = 30;
const UNITS = 32;
export const RESULT_LIMIT = 300;
const NODE_LIMIT = 4_000_000;

export function slotsToMask(slots: Slot[]): number[] {
  const mask = [0, 0, 0, 0, 0, 0, 0];
  for (const [day, start, end] of slots) {
    const a = Math.max(0, Math.floor((start - BASE_MIN) / UNIT));
    const b = Math.min(UNITS, Math.ceil((end - BASE_MIN) / UNIT));
    for (let u = a; u < b; u++) mask[day] |= 1 << u;
  }
  return mask;
}

type PreparedOption = { idx: number; mask: number[]; opt: EngineOption };
type PreparedGroup = { g: EngineGroup; origIdx: number; options: PreparedOption[] };

const LUNCH: [number, number] = [12 * 60, 13 * 60];

function optionPassesConditions(opt: EngineOption, c: Conditions, blocked: number[]): EngineOption | null {
  const m = slotsToMask(opt.slots);
  for (let d = 0; d < 7; d++) if (m[d] & blocked[d]) return null; // 수업 뺄 시간
  for (const [day, start, end] of opt.slots) {
    if (c.daysOff.includes(day)) return null;
    if (c.startAfter && start < c.startAfter) return null;
    if (c.endBefore && end > c.endBefore) return null;
    if (c.lunchFree && start < LUNCH[1] && end > LUNCH[0]) return null;
  }
  const sections = opt.sections.filter((s) =>
    !s.profs.some((p) => c.excludeProfs.includes(p)) && !(c.noRemote && s.remote));
  if (!sections.length) return null;
  return sections.length === opt.sections.length ? opt : { ...opt, sections };
}

/**
 * 하루 단위 규칙 검사 (연강 길이 · 하루 과목 수 · 수업 사이 빈 시간)
 * full=false 이면 과목을 더해도 나아지지 않는 규칙(연강·과목 수)만 본다 → 탐색 중 가지치기용
 */
export function dayRulesOk(lists: Slot[][], c: Conditions, full: boolean): boolean {
  if (!c.maxStreak && !c.maxPerDay && !(full && c.maxGap)) return true;
  const byDay = new Map<number, [number, number][]>();
  const perDay = new Map<number, number>();
  for (const slots of lists) {
    const days = new Set<number>();
    for (const [d, s, e] of slots) {
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d)!.push([s, e]);
      days.add(d);
    }
    for (const d of days) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  if (c.maxPerDay) for (const n of perDay.values()) if (n > c.maxPerDay) return false;
  for (const segs of byDay.values()) {
    segs.sort((a, b) => a[0] - b[0]);
    let runStart = segs[0][0], runEnd = segs[0][1];
    for (let i = 1; i <= segs.length; i++) {
      const next = segs[i];
      if (next && next[0] <= runEnd) { runEnd = Math.max(runEnd, next[1]); continue; }
      if (c.maxStreak && runEnd - runStart > c.maxStreak) return false;
      if (next) {
        if (full && c.maxGap && next[0] - runEnd > c.maxGap) return false;
        runStart = next[0]; runEnd = next[1];
      }
    }
  }
  return true;
}

export function computeMetrics(chosen: { credit: number; opt: EngineOption; major?: boolean }[]): ComboMetrics {
  const byDay = new Map<number, [number, number][]>();
  let credit = 0;
  let majorCredit = 0;
  let ratioSum = 0;
  let ratioN = 0;
  for (const { credit: cr, opt, major } of chosen) {
    credit += cr;
    if (major) majorCredit += cr;
    for (const [d, s, e] of opt.slots) {
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d)!.push([s, e]);
    }
    let applied = 0, cap = 0;
    for (const s of opt.sections) { applied += s.applied ?? 0; cap += s.capacity ?? 0; }
    if (cap > 0) { ratioSum += applied / cap; ratioN++; }
  }
  let startSum = 0, endSum = 0, gap = 0, weekdaysUsed = 0;
  for (const [d, segs] of byDay) {
    if (d <= 4) weekdaysUsed++;
    segs.sort((a, b) => a[0] - b[0]);
    startSum += segs[0][0];
    let last = segs[0][1];
    for (let i = 1; i < segs.length; i++) {
      if (segs[i][0] > last) gap += segs[i][0] - last;
      last = Math.max(last, segs[i][1]);
    }
    endSum += last;
  }
  const n = byDay.size || 1;
  return {
    credit,
    majorCredit,
    freeDays: 5 - weekdaysUsed,
    avgStart: byDay.size ? startSum / n : 0,
    avgEnd: byDay.size ? endSum / n : 0,
    gapMinutes: gap,
    competition: ratioN ? ratioSum / ratioN : 0,
    courseCount: chosen.length,
  };
}

/** a가 b보다 "좋으면" 음수 */
export function compareMetrics(a: ComboMetrics, b: ComboMetrics, sort: SortKey): number {
  const by = (...diffs: number[]) => { for (const d of diffs) if (d !== 0) return d; return 0; };
  switch (sort) {
    case "freeDays": return by(b.freeDays - a.freeDays, a.gapMinutes - b.gapMinutes, b.credit - a.credit);
    case "gaps": return by(a.gapMinutes - b.gapMinutes, b.freeDays - a.freeDays);
    case "major": return by(b.majorCredit - a.majorCredit, b.credit - a.credit, b.freeDays - a.freeDays, a.gapMinutes - b.gapMinutes);
    case "credit": return by(b.credit - a.credit, b.freeDays - a.freeDays, a.gapMinutes - b.gapMinutes);
    case "recommended":
    default: return by(recommendScore(b) - recommendScore(a));
  }
}

function recommendScore(m: ComboMetrics): number {
  const early = Math.max(0, 9.5 * 60 - m.avgStart) / 30;   // 9시 반 이전 시작 패널티
  const late = Math.max(0, m.avgEnd - 18 * 60) / 30;       // 18시 이후 종료 패널티
  return m.credit * 3 + m.freeDays * 8 - m.gapMinutes / 30 - early * 2 - late * 2;
}

/** 크기 제한 힙: 가장 나쁜 결과가 루트 */
class WorstHeap {
  items: EngineResult[] = [];
  private limit: number;
  private cmp: (a: EngineResult, b: EngineResult) => number;
  constructor(limit: number, cmp: (a: EngineResult, b: EngineResult) => number) {
    this.limit = limit;
    this.cmp = cmp;
  }
  // cmp(a,b) > 0 이면 a가 더 나쁨 → 루트로
  private worse(i: number, j: number) { return this.cmp(this.items[i], this.items[j]) > 0; }
  push(r: EngineResult) {
    if (this.items.length < this.limit) {
      this.items.push(r);
      let i = this.items.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!this.worse(i, p)) break;
        [this.items[i], this.items[p]] = [this.items[p], this.items[i]];
        i = p;
      }
      return;
    }
    if (this.cmp(r, this.items[0]) >= 0) return; // 루트보다 나쁘거나 같으면 버림
    this.items[0] = r;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, rr = l + 1;
      let w = i;
      if (l < this.items.length && this.worse(l, w)) w = l;
      if (rr < this.items.length && this.worse(rr, w)) w = rr;
      if (w === i) break;
      [this.items[i], this.items[w]] = [this.items[w], this.items[i]];
      i = w;
    }
  }
}

export function runEngine(groups: EngineGroup[], cond: Conditions, nodeLimit = NODE_LIMIT) {
  const t0 = Date.now();
  const emptyMust: string[] = [];

  const blocked = slotsToMask(cond.blockedSlots ?? []);
  // 수업 넣을 시간: 같은 요일에서 이어 칠한 칸 묶음(시간대)마다 수업이 하나라도 걸치면 통과 (2026-11-11: 칸을 다 채워야 하던 건 너무 엄격)
  const requiredRuns: { day: number; mask: number }[] = [];
  {
    const req = slotsToMask(cond.requiredSlots ?? []);
    for (let d = 0; d < 7; d++) {
      let run = 0;
      for (let u = 0; u <= UNITS; u++) {
        const on = u < UNITS && (req[d] >>> u) & 1;
        if (on) run |= 1 << u;
        else if (run) { requiredRuns.push({ day: d, mask: run }); run = 0; }
      }
    }
  }
  const prepared: PreparedGroup[] = groups.map((g, origIdx) => {
    const options: PreparedOption[] = [];
    g.options.forEach((o, idx) => {
      const ok = optionPassesConditions(o, cond, blocked);
      if (ok) options.push({ idx, mask: slotsToMask(ok.slots), opt: ok });
    });
    return { g, origIdx, options };
  });
  for (const p of prepared) if (p.g.must && p.options.length === 0) emptyMust.push(p.g.name);
  if (emptyMust.length) return { results: [], total: 0, truncated: false, ms: Date.now() - t0, emptyMust };

  // 필수 먼저(선택지 적은 순), 후보는 뒤에
  const order = prepared
    .filter((p) => p.options.length > 0)
    .sort((a, b) => (a.g.must === b.g.must ? a.options.length - b.options.length : a.g.must ? -1 : 1));
  const n = order.length;
  const maxC = cond.maxCredit > 0 ? cond.maxCredit : Infinity;
  const minC = cond.minCredit > 0 ? cond.minCredit : 0;
  const suffixCredit = new Array(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) suffixCredit[i] = suffixCredit[i + 1] + order[i].g.credit;

  const heap = new WorstHeap(RESULT_LIMIT, (a, b) => -compareMetrics(a.metrics, b.metrics, cond.sort));
  const mask = [0, 0, 0, 0, 0, 0, 0];
  const chosen: (PreparedOption | null)[] = new Array(n).fill(null);
  let total = 0;
  let nodes = 0;
  let truncated = false;

  const fits = (m: number[]) => {
    for (let d = 0; d < 7; d++) if (mask[d] & m[d]) return false;
    return true;
  };

  const includeProfs = cond.includeProfs ?? [];
  const leaf = (credit: number) => {
    for (const r of requiredRuns) if (!(mask[r.day] & r.mask)) return;
    // 꼭 들어야 하는 교수님: 고른 분반 중 그 교수님 수업이 있어야 함
    for (const prof of includeProfs) {
      let found = false;
      for (let i = 0; i < n && !found; i++) found = !!chosen[i]?.opt.sections.some((s) => s.profs.includes(prof));
      if (!found) return;
    }
    const chosenSlots = chosen.filter((c): c is PreparedOption => !!c).map((c) => c.opt.slots);
    if (!dayRulesOk(chosenSlots, cond, true)) return;
    // 최대성: 빠진 후보 과목 중 학점·시간·하루 규칙을 모두 지키며 더 넣을 수 있는 게 있으면 버림
    for (let i = 0; i < n; i++) {
      if (chosen[i] || order[i].g.must) continue;
      if (credit + order[i].g.credit > maxC) continue;
      if (order[i].options.some((o) => fits(o.mask) && dayRulesOk([...chosenSlots, o.opt.slots], cond, true))) return;
    }
    total++;
    const picks = new Array(groups.length).fill(-1);
    const list: { credit: number; opt: EngineOption; major?: boolean }[] = [];
    for (let i = 0; i < n; i++) {
      const c = chosen[i];
      if (!c) continue;
      picks[order[i].origIdx] = c.idx;
      list.push({ credit: order[i].g.credit, opt: c.opt, major: order[i].g.major });
    }
    heap.push({ picks, metrics: computeMetrics(list) });
  };

  const rec = (i: number, credit: number) => {
    if (truncated) return;
    if (++nodes > nodeLimit) { truncated = true; return; }
    if (credit > maxC) return;
    if (credit + suffixCredit[i] < minC) return;
    if (i === n) { leaf(credit); return; }
    const p = order[i];
    const pruneDays = !!(cond.maxStreak || cond.maxPerDay);
    for (const o of p.options) {
      if (!fits(o.mask)) continue;
      if (pruneDays) {
        const lists = chosen.filter((c): c is PreparedOption => !!c).map((c) => c.opt.slots);
        if (!dayRulesOk([...lists, o.opt.slots], cond, false)) continue;
      }
      for (let d = 0; d < 7; d++) mask[d] |= o.mask[d];
      chosen[i] = o;
      rec(i + 1, credit + p.g.credit);
      for (let d = 0; d < 7; d++) mask[d] &= ~o.mask[d];
      chosen[i] = null;
    }
    if (!p.g.must) rec(i + 1, credit);
  };
  rec(0, 0);

  const results = heap.items.sort((a, b) => compareMetrics(a.metrics, b.metrics, cond.sort));
  return { results, total, truncated, ms: Date.now() - t0, emptyMust };
}

/**
 * '항상 넣을 과목'끼리 겹쳐 결과가 0개면, 그 과목들을 후보로 바꿔 다시 계산한다 (2026-12-18 사용자 요청).
 * 엔진은 더 넣을 수 있는 과목이 남은 조합을 버리므로, 겹치는 과목 중 하나씩만 들어간 경우가 전부 나온다.
 * 항상 넣을 과목이 많이 들어간 시간표가 앞에, 같으면 원래 정렬 순.
 */
export function runEngineWithFallback(groups: EngineGroup[], cond: Conditions, nodeLimit?: number): Omit<EngineResponse, "id"> {
  const res = runEngine(groups, cond, nodeLimit);
  if (res.results.length || res.emptyMust.length || !groups.some((g) => g.must)) return res;
  const alt = runEngine(groups.map((g) => ({ ...g, must: false })), cond, nodeLimit);
  if (!alt.results.length) return res;
  const mustCount = (picks: number[]) => picks.reduce((n, p, i) => n + (p >= 0 && groups[i].must ? 1 : 0), 0);
  const results = alt.results.map((r, i) => ({ r, i, m: mustCount(r.picks) })).sort((a, b) => b.m - a.m || a.i - b.i).map((x) => x.r);
  return { ...alt, results, ms: res.ms + alt.ms, mustFallback: true };
}
