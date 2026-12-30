// 이온 화합물을 '화학식 단위'와 '이온 비율'로 설명한다. 모형의 원자 전하(q)와 이온 결합 표시(ionic)에서 계산하고, 따로 저장하지 않는다.
import { type Substance, fmt } from "./chem";

const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const sup = (q: number) => `${Math.abs(q) > 1 ? String(Math.abs(q)).replace(/\d/g, (d) => SUP[+d]) : ""}${q > 0 ? "⁺" : "⁻"}`;
const num = (n: number) => (n > 1 ? String(n) : "");
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** 이온 하나의 원자 구성을 관례에 가깝게 적는다: OH, NH4, SO4, HCO3, H2PO4. */
function ionText(c: Record<string, number>): string {
  const els = Object.keys(c);
  const one = (e: string) => `${e}${num(c[e])}`;
  if (els.length === 1) return one(els[0]);
  const core = els.filter((e) => e !== "H" && e !== "O").sort((a, b) => (a === "C" ? -1 : b === "C" ? 1 : a < b ? -1 : a > b ? 1 : 0));
  const hasO = "O" in c, hasH = "H" in c;
  if (!core.length) return hasO && hasH ? (c.H === 1 && c.O === 1 ? "OH" : `${one("H")}${one("O")}`) : els.map(one).join("");
  const body = core.map(one).join("");
  return hasO && hasH ? `${one("H")}${body}${one("O")}` : `${body}${hasO ? one("O") : ""}${hasH ? one("H") : ""}`;
}

export type IonUnit = {
  /** 이온 비율, 예: 1:1 */
  ratio: string;
  /** 이온 종류별 개수, 예: Na⁺ 1 : Cl⁻ 1 */
  detail: string;
  /** 결정수 같은 중성 조각, 예: H₂O 5 (없으면 빈 글자) */
  water: string;
};

/** 이온 모형이면 이온 비율을 돌려주고, 아니면 null. 전하가 없는 모형은 비율을 알 수 없어 null. */
export function ionUnit(s: Substance): IonUnit | null {
  const m = s.model;
  if (!m.atoms.length) return null;
  if (!s.ionic && !m.bonds.some((b) => b.ionic)) return null;
  const idx = new Map(m.atoms.map((a, i) => [a.id, i]));
  const parent = m.atoms.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const b of m.bonds) {
    if (b.ionic) continue;
    const x = idx.get(b.a), y = idx.get(b.b);
    if (x !== undefined && y !== undefined) parent[find(x)] = find(y);
  }
  const parts = new Map<number, { c: Record<string, number>; q: number }>();
  m.atoms.forEach((a, i) => {
    const r = find(i);
    const g = parts.get(r) ?? { c: {}, q: 0 };
    g.c[a.el] = (g.c[a.el] ?? 0) + 1;
    g.q += a.q ?? 0;
    parts.set(r, g);
  });
  const kinds = new Map<string, { text: string; q: number; n: number }>();
  for (const { c, q } of parts.values()) {
    const text = ionText(c);
    const k = `${text}|${q}`;
    const g = kinds.get(k);
    if (g) g.n++;
    else kinds.set(k, { text, q, n: 1 });
  }
  const all = [...kinds.values()];
  const cat = all.filter((g) => g.q > 0).sort((a, b) => a.q - b.q || a.text.localeCompare(b.text));
  const an = all.filter((g) => g.q < 0).sort((a, b) => b.q - a.q || a.text.localeCompare(b.text));
  const neutral = all.filter((g) => g.q === 0);
  if (!cat.length || !an.length) return null;
  if (all.reduce((t, g) => t + g.q * g.n, 0) !== 0) return null;
  const ions = [...cat, ...an];
  const d = ions.map((g) => g.n).reduce(gcd, 0) || 1;
  return {
    ratio: ions.map((g) => g.n / d).join(":"),
    detail: ions.map((g) => `${fmt(g.text)}${sup(g.q)} ${g.n / d}`).join(" : "),
    water: neutral.map((g) => `${fmt(g.text)} ${g.n}`).join(" · "),
  };
}

/** 화학식 단위를 보여 주는 한 줄. 예: 화학식 단위 NaCl · 이온 비율 1:1 */
export function ionLabel(s: Substance, u: IonUnit): string {
  return `화학식 단위 ${fmt(s.formula)} · 이온 비율 ${u.ratio}`;
}
