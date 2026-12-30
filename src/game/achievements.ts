// 도전과제 2,000개 이상. 저장하지 않고 '지금 저장값(도감·과제·책갈피…)'에서 그때그때 계산하므로, 이미 가진 기록으로 확인되는 것은 저절로 달성으로 보인다.
// 목록은 앱에 들어 있는 물질 자료에서 만든다: 자료에 실제로 있는 물질·원소·계열만 넣고, 단계(개수)는 자료에 그만큼 있을 때만 만든다.
import { ELEMENTS, EL, type Substance } from "./chem";
import { QUESTS } from "./data";
import { catalog, substanceList } from "./data";
import { CODE_C, CODE_H, plainCount, scan, scanPlain, symbolCodeAt, symbolOfCode } from "./fastkey";
import { afterExtraLoad, pause, startSlice } from "./extra";
import { getSubstance } from "./engine";
import type { Save } from "./store";
import { bookmarkIds } from "./progress";

export type Stats = {
  discovered: number;
  virtual: number;
  unlocked: number;
  quests: number;
  bookmarks: number;
  tutorial: number;
  has: Set<string>;
  byEl: Record<string, number>;
  byCls: Record<string, number>;
  maxKinds: number;
  maxAtoms: number;
};
export type Ach = { id: string; cat: string; title: string; desc: string; goal: number; val: (s: Stats) => number };

const TIERS = [1, 3, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const parse = (f: string): Record<string, number> => {
  const c: Record<string, number> = {};
  for (const m of f.replace(/[^A-Za-z0-9]/g, "").matchAll(/([A-Z][a-z]?)(\d*)/g)) c[m[1]] = (c[m[1]] ?? 0) + (m[2] ? +m[2] : 1);
  return c;
};
const HANGUL = /[가-힣]/;
/** 번호(글자 부호 순서)가 앞선 물질 limit개를 번호 순으로. 번호는 겹치지 않으므로 전체를 정렬한 앞부분과 같고, 전부 정렬하지 않으려고 기준 번호만 먼저 찾는다. */
function firstById(subs: Substance[], limit: number): Substance[] {
  const byId = (a: Substance, b: Substance) => (a.id < b.id ? -1 : 1);
  if (subs.length <= limit) return subs.sort(byId);
  const edge = subs.map((x) => x.id).sort()[limit - 1];
  return subs.filter((x) => x.id <= edge).sort(byId);
}
const KIND_TIERS = [3, 4, 5, 6, 7, 8];
const SIZE_TIERS = [10, 20, 30, 50, 100, 200, 500];

/** 번호의 머리글자와 탄소·수소 유무로 가른 계열 이름 하나(구조(model)는 물질마다 필요할 때 만들어져 느려서 쓰지 않는다) */
function classOf(id: string, organic: boolean): string {
  const d = id.charCodeAt(1);
  if (d >= 48 && d <= 57) {
    const a = id.charCodeAt(0);
    if (a === 107) return "광물";
    if (a === 121) return "합금";
    if (a === 109) return "거대 분자";
  }
  return organic ? "유기 화합물" : "무기 화합물";
}

/** 물질 하나가 속한 계열 이름들 */
export function classesOf(s: Substance, c: Record<string, number>): string[] {
  const out = [classOf(s.id, !!(c.C && c.H))];
  if (s.kind === "virtual") out.push("가상 물질");
  return out;
}

let cache: { list: Ach[]; total: number } | null = null;
let cacheN = -1;

/** 물질 목록을 훑으며 센 값(계열·원소 종류·원자 수·원소별 물질 수). 나눠서 훑을 수 있게 어디까지 봤는지(i)도 들고 있다. */
type Agg = {
  items: readonly Substance[];
  total: number;
  i: number;
  clsCount: Record<string, number>;
  kindCount: Record<number, number>;
  sizeCount: Record<number, number>;
  named: Substance[];
  fast: Int32Array;
  slow: Record<string, number>;
};
function newAgg(): Agg {
  const items = substanceList();
  return {
    items,
    total: items.length,
    i: 0,
    clsCount: {},
    kindCount: {},
    sizeCount: {},
    named: [],
    // 원소별 물질 수: 기호 부호(대문자<<7 | 소문자)로 세고(빠른 길), 영문·숫자 아닌 글자가 섞인 식만 기호 글자로 센다(느린 길)
    fast: new Int32Array(1 << 14),
    slow: {},
  };
}

/** 물질을 1,024개씩 훑다가 until(performance.now 기준)을 넘기면 멈추고 false, 끝까지 훑었으면 true. 다시 부르면 이어서 훑는다. */
function scanItems(g: Agg, until: number): boolean {
  const { items, total, clsCount, kindCount, sizeCount, named, fast, slow } = g;
  let i = g.i;
  while (i < total) {
    const end = Math.min(total, i + 1024);
    for (; i < end; i++) {
      const s = items[i];
      if (s.kind === "element") continue;
      let kinds: number, atoms: number, organic: boolean;
      if (scanPlain(s.formula)) {
        kinds = scan.n;
        atoms = scan.total;
        for (let a = 0; a < kinds; a++) fast[symbolCodeAt(a)]++;
        organic = plainCount(CODE_C) !== 0 && plainCount(CODE_H) !== 0;
      } else {
        const c = parse(s.formula);
        const els = Object.keys(c);
        kinds = els.length;
        for (const e of els) slow[e] = (slow[e] ?? 0) + 1;
        atoms = Object.values(c).reduce((a, b) => a + b, 0);
        organic = !!(c.C && c.H);
      }
      const k0 = classOf(s.id, organic);
      clsCount[k0] = (clsCount[k0] ?? 0) + 1;
      if (s.kind === "virtual") clsCount["가상 물질"] = (clsCount["가상 물질"] ?? 0) + 1;
      for (const k of KIND_TIERS) if (kinds >= k) kindCount[k] = (kindCount[k] ?? 0) + 1;
      for (const k of SIZE_TIERS) if (atoms >= k) sizeCount[k] = (sizeCount[k] ?? 0) + 1;
      if (HANGUL.test(s.name)) named.push(s);
    }
    if (i < total && performance.now() >= until) break;
  }
  g.i = i;
  return i >= total;
}

/** 물질 자료를 다 불러온 뒤에 만든다(자료 수가 달라지면 다시 만든다). */
export function achievements(): Ach[] {
  const n = catalog.version;
  if (cache && cacheN === n) return cache.list;
  const g = newAgg();
  scanItems(g, Infinity);
  return build(g, n);
}

/** 자료를 다 불러온 직후에 목록을 미리 만든다. 물질 수십만 개를 훑는 일을 10밀리초씩 나눠서 해 화면이 멈추지 않고, 만든 목록은 achievements()와 똑같다. */
export async function prepareAchievements(): Promise<void> {
  const n = catalog.version;
  if (cache && cacheN === n) return;
  const g = newAgg();
  startSlice();
  while (!scanItems(g, performance.now() + 10)) await pause();
  // 훑는 사이에 물질이 더해졌으면 이 결과는 버리고, 필요할 때 achievements()가 다시 만든다.
  if (catalog.version === n) build(g, n);
}

function build(g: Agg, n: number): Ach[] {
  const { clsCount, kindCount, sizeCount, named, fast, slow, total } = g;
  const list: Ach[] = [];
  const add = (a: Ach) => list.push(a);
  const elCount: Record<string, number> = { ...slow };
  for (let c = 0; c < fast.length; c++) if (fast[c]) { const e = symbolOfCode(c); elCount[e] = (elCount[e] ?? 0) + fast[c]; }

  add({ id: "tut", cat: "시작", title: "첫 걸음", desc: "처음 안내(튜토리얼)를 끝까지 마쳐요.", goal: 1, val: (s) => s.tutorial });
  for (const t of TIERS.filter((t) => t <= Math.min(10000, total)))
    add({ id: `disc-${t}`, cat: "발견", title: t === 1 ? "물질 1개 발견" : `물질 ${t.toLocaleString("ko-KR")}개 발견`, desc: `내 도감에 물질을 ${t.toLocaleString("ko-KR")}개 모아요.`, goal: t, val: (s) => s.discovered });
  for (const t of [1, 3, 5, 10, 20, 30, 50, 75, 100, 150, 200])
    add({ id: `virt-${t}`, cat: "가상 물질", title: t === 1 ? "가상물질 1개 생성" : `가상 물질 ${t}개 생성`, desc: `가상 물질을 ${t}개 만들어요.`, goal: t, val: (s) => s.virtual });
  for (const t of [1, 5, 10, 25, 50, 100]) add({ id: `bm-${t}`, cat: "도감", title: `책갈피 ${t}개`, desc: `관심 있는 물질을 책갈피에 ${t}개 담아요.`, goal: t, val: (s) => s.bookmarks });
  for (const t of [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 118].filter((t) => t <= ELEMENTS.length))
    add({ id: `unl-${t}`, cat: "원소", title: `원소 ${t}개 해금`, desc: `원소를 ${t}개 사용할 수 있게 열어요.`, goal: t, val: (s) => s.unlocked });
  for (const q of QUESTS) add({ id: `q-${q.id}`, cat: "원소 해금 과제", title: q.name, desc: `${q.name} 만들어보기`, goal: 1, val: (s) => (s.has.has(`quest:${q.id}`) ? 1 : 0) });
  for (const e of ELEMENTS)
    for (const t of TIERS.filter((t) => t >= 5 && t <= (elCount[e.sym] ?? 0) && t <= 2500))
      add({ id: `el-${e.sym}-${t}`, cat: "원소별", title: `${EL[e.sym].name}(${e.sym}) 물질 ${t}종`, desc: `${EL[e.sym].name}(${e.sym})이 들어간 물질을 ${t}종 발견해요.`, goal: t, val: (s) => s.byEl[e.sym] ?? 0 });
  for (const k of Object.keys(clsCount))
    for (const t of TIERS.filter((t) => t >= 5 && t <= clsCount[k] && t <= 2500))
      add({ id: `cls-${k}-${t}`, cat: "계열별", title: `${k} ${t}종`, desc: `${k}을(를) ${t}종 발견해요.`, goal: t, val: (s) => s.byCls[k] ?? 0 });
  for (const k of KIND_TIERS) if ((kindCount[k] ?? 0) >= 1) add({ id: `kinds-${k}`, cat: "구성", title: `원소 ${k}종으로 된 물질`, desc: `서로 다른 원소 ${k}종 이상으로 이뤄진 물질을 발견해요.`, goal: 1, val: (s) => (s.maxKinds >= k ? 1 : 0) });
  for (const k of SIZE_TIERS) if ((sizeCount[k] ?? 0) >= 1) add({ id: `size-${k}`, cat: "구성", title: `원자 ${k}개 이상인 물질`, desc: `원자가 ${k}개 이상 들어 있는 물질을 발견해요.`, goal: 1, val: (s) => (s.maxAtoms >= k ? 1 : 0) });
  const picks = firstById(named, 1500);
  for (const s of picks) add({ id: `sub-${s.id}`, cat: "물질", title: `${s.name} 발견`, desc: `${s.name}${/[가-힣]$/.test(s.name) ? "을(를)" : ""} 만들어 도감에 올려요.`, goal: 1, val: (st) => (st.has.has(s.id) ? 1 : 0) });
  const base = list.length;
  for (const t of [5, 10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000].filter((t) => t < base))
    add({ id: `meta-${t}`, cat: "도전과제", title: `도전과제 ${t.toLocaleString("ko-KR")}개 달성`, desc: `도전과제를 ${t.toLocaleString("ko-KR")}개 달성해요.`, goal: t, val: (s) => s.byCls["__ach"] ?? 0 });
  cache = { list, total: list.length };
  cacheN = n;
  return list;
}

export function statsOf(save: Save): Stats {
  const has = new Set(save.discovered);
  for (const q of save.completed) has.add(`quest:${q}`);
  const byEl: Record<string, number> = {};
  const byCls: Record<string, number> = {};
  let virtual = 0, maxKinds = 0, maxAtoms = 0;
  for (const id of save.discovered) {
    const s = getSubstance(id, save.virtuals);
    if (!s || s.kind === "element") continue;
    if (s.kind === "virtual") virtual++;
    const c = parse(s.formula);
    const els = Object.keys(c);
    for (const e of els) byEl[e] = (byEl[e] ?? 0) + 1;
    for (const k of classesOf(s, c)) byCls[k] = (byCls[k] ?? 0) + 1;
    maxKinds = Math.max(maxKinds, els.length);
    maxAtoms = Math.max(maxAtoms, Object.values(c).reduce((a, b) => a + b, 0));
  }
  return { discovered: save.discovered.length, virtual, unlocked: save.unlocked.length, quests: save.completed.length, bookmarks: bookmarkIds(save.bm ?? {}).length, tutorial: save.tut?.done && save.tut.step >= 5 ? 1 : 0, has, byEl, byCls, maxKinds, maxAtoms };
}

export type Progress = { a: Ach; val: number; done: boolean };
export function progressOf(save: Save): { rows: Progress[]; done: number } {
  const list = achievements();
  const st = statsOf(save);
  const rows: Progress[] = [];
  let done = 0;
  const meta: Ach[] = [];
  for (const a of list) {
    if (a.id.startsWith("meta-")) { meta.push(a); continue; }
    const val = Math.min(a.goal, a.val(st));
    const d = val >= a.goal;
    if (d) done++;
    rows.push({ a, val, done: d });
  }
  st.byCls["__ach"] = done;
  for (const a of meta) {
    const val = Math.min(a.goal, done);
    rows.push({ a, val, done: val >= a.goal });
  }
  const all = rows.filter((r) => r.done).length;
  return { rows, done: all };
}

afterExtraLoad(prepareAchievements);
