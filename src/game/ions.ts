import { type Atom, type Bond, type Substance, compKey } from "./chem";

type Order = 1 | 2 | 3;
type TAtom = [el: string, x: number, y: number, q?: number];
type Tpl = { atoms: TAtom[]; bonds: [number, number, Order][] };
type Ion = { text: string; charge: number; el: Record<string, number>; cost: number; poly: boolean; tpl: Tpl };
type Unit = { ion: Ion; n: number };

const SUP = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷"];
const SUBD = "₀₁₂₃₄₅₆₇₈₉";
export const ionName = (i: { text: string; charge: number }) =>
  i.text.replace(/\d/g, (d) => SUBD[+d]) + (i.charge === 0 ? "" : `${Math.abs(i.charge) > 1 ? SUP[Math.abs(i.charge)] : ""}${i.charge > 0 ? "⁺" : "⁻"}`);

const count = (list: string[]) => {
  const t: Record<string, number> = {};
  for (const e of list) t[e] = (t[e] ?? 0) + 1;
  return t;
};
const polar = (r: number, deg: number): [number, number] => [+(r * Math.cos((deg * Math.PI) / 180)).toFixed(2), +(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)];
const rep = (e: string, n: number) => Array<string>(n).fill(e);

/**
 * 가운데 원자 하나를 리간드가 둘러싼 이온. 앞의 dbl개는 겹결합, h에 든 번호의 리간드에는 수소가 하나 붙는다.
 * 나머지 홑결합 리간드가 음전하를 하나씩 나누어 가지고, qc는 가운데 원자의 형식 전하다.
 */
function around(charge: number, center: string, ligs: string[], o: { dbl?: number; h?: number[]; r?: number; qc?: number } = {}): Tpl {
  const { dbl = 0, h = [], r = 1.25, qc = 0 } = o;
  const n = ligs.length;
  const ang = n === 1 ? [0] : n === 2 ? [150, 30] : n === 3 ? [-90, 30, 150] : n === 4 ? [-90, 0, 90, 180] : ligs.map((_, i) => -90 + (360 / n) * i);
  const atoms: TAtom[] = [[center, 0, 0, qc || undefined]];
  const bonds: Tpl["bonds"] = [];
  let need = qc - charge;
  ligs.forEach((e, i) => {
    const [x, y] = polar(r, ang[i]);
    const idx = atoms.length;
    const bears = i >= dbl && !h.includes(i) && need > 0;
    if (bears) need--;
    atoms.push([e, x, y, bears ? -1 : undefined]);
    bonds.push([0, idx, i < dbl ? 2 : 1]);
    if (h.includes(i)) {
      const [hx, hy] = polar(r + 0.95, ang[i]);
      atoms.push(["H", hx, hy]);
      bonds.push([idx, atoms.length - 1, 1]);
    }
  });
  if (need > 0) atoms[0][3] = (atoms[0][3] ?? 0) - need;
  return { atoms, bonds };
}

const single = (el: string, q = 0): Tpl => ({ atoms: [[el, 0, 0, q || undefined]], bonds: [] });
const mk = (text: string, charge: number, tpl: Tpl, cost = 1, poly = true): Ion => ({ text, charge, el: count(tpl.atoms.map((a) => a[0])), cost, poly, tpl });

/**
 * 비용은 '얼마나 흔한 해석인가'를 나타낸다. 같은 원자 구성을 여러 이온 조합으로 설명할 수 있으면 비용 합이 가장 작은 쪽을 고른다.
 * 수소가 붙은 이온(HSO4 등)과 물 분자는 기본 이온보다 비싸게 해서, 황산 구리 5수화물이 'OH + HSO4 + 물 4개'가 아니라 'SO4 + 물 5개'로 읽히게 한다.
 */
const POLY: Ion[] = [
  mk("OH", -1, { atoms: [["O", 0, 0, -1], ["H", 1, 0]], bonds: [[0, 1, 1]] }),
  mk("CO3", -2, around(-2, "C", rep("O", 3), { dbl: 1 })),
  mk("HCO3", -1, around(-1, "C", rep("O", 3), { dbl: 1, h: [2] }), 2.2),
  mk("SO4", -2, around(-2, "S", rep("O", 4), { dbl: 2, r: 1.3 })),
  mk("HSO4", -1, around(-1, "S", rep("O", 4), { dbl: 2, h: [3], r: 1.3 }), 2.2),
  mk("SO3", -2, around(-2, "S", rep("O", 3), { dbl: 1, r: 1.3 }), 1.3),
  mk("HSO3", -1, around(-1, "S", rep("O", 3), { dbl: 1, h: [2], r: 1.3 }), 2.4),
  mk("NO3", -1, around(-1, "N", rep("O", 3), { dbl: 1, qc: 1 })),
  mk("NO2", -1, around(-1, "N", rep("O", 2), { dbl: 1 }), 1.3),
  mk("PO4", -3, around(-3, "P", rep("O", 4), { dbl: 1, r: 1.3 })),
  mk("HPO4", -2, around(-2, "P", rep("O", 4), { dbl: 1, h: [3], r: 1.3 }), 2.2),
  mk("H2PO4", -1, around(-1, "P", rep("O", 4), { dbl: 1, h: [2, 3], r: 1.3 }), 3.2),
  mk("ClO", -1, around(-1, "Cl", rep("O", 1), { r: 1.5 }), 1.1),
  mk("ClO2", -1, around(-1, "Cl", rep("O", 2), { dbl: 1, r: 1.4 }), 1.2),
  mk("ClO3", -1, around(-1, "Cl", rep("O", 3), { dbl: 2, r: 1.4 })),
  mk("ClO4", -1, around(-1, "Cl", rep("O", 4), { dbl: 3, r: 1.4 })),
  mk("BrO3", -1, around(-1, "Br", rep("O", 3), { dbl: 2, r: 1.5 })),
  mk("IO3", -1, around(-1, "I", rep("O", 3), { dbl: 2, r: 1.6 })),
  mk("IO4", -1, around(-1, "I", rep("O", 4), { dbl: 3, r: 1.6 })),
  mk("MnO4", -1, around(-1, "Mn", rep("O", 4), { dbl: 3, r: 1.4 })),
  mk("CrO4", -2, around(-2, "Cr", rep("O", 4), { dbl: 2, r: 1.4 })),
  mk("MoO4", -2, around(-2, "Mo", rep("O", 4), { dbl: 2, r: 1.5 })),
  mk("WO4", -2, around(-2, "W", rep("O", 4), { dbl: 2, r: 1.5 })),
  mk("VO4", -3, around(-3, "V", rep("O", 4), { dbl: 1, r: 1.4 })),
  mk("SeO4", -2, around(-2, "Se", rep("O", 4), { dbl: 2, r: 1.4 })),
  mk("AsO4", -3, around(-3, "As", rep("O", 4), { dbl: 1, r: 1.4 })),
  mk("SiO3", -2, around(-2, "Si", rep("O", 3), { dbl: 1, r: 1.4 })),
  mk("SiO4", -4, around(-4, "Si", rep("O", 4), { r: 1.4 }), 1.2),
  mk("BO3", -3, around(-3, "B", rep("O", 3), { r: 1.3 })),
  mk("BF4", -1, around(-1, "B", rep("F", 4), { r: 1.4, qc: -1 })),
  mk("PF6", -1, around(-1, "P", rep("F", 6), { r: 1.5, qc: -1 })),
  mk("SiF6", -2, around(-2, "Si", rep("F", 6), { r: 1.5, qc: -2 })),
  mk("BH4", -1, around(-1, "B", rep("H", 4), { r: 1.2, qc: -1 }), 1.5),
  mk("AlH4", -1, around(-1, "Al", rep("H", 4), { r: 1.5, qc: -1 }), 1.5),
  mk("CN", -1, { atoms: [["C", 0, 0, -1], ["N", 1.2, 0]], bonds: [[0, 1, 3]] }),
  mk("SCN", -1, { atoms: [["S", -1.6, 0, -1], ["C", 0, 0], ["N", 1.2, 0]], bonds: [[0, 1, 1], [1, 2, 3]] }),
  mk("OCN", -1, { atoms: [["O", -1.2, 0], ["C", 0, 0], ["N", 1.25, 0, -1]], bonds: [[0, 1, 2], [1, 2, 2]] }),
  mk("N3", -1, { atoms: [["N", -1.2, 0, -1], ["N", 0, 0, 1], ["N", 1.2, 0, -1]], bonds: [[0, 1, 2], [1, 2, 2]] }, 1.5),
  mk("NH2", -1, { atoms: [["N", 0, 0, -1], ["H", 0.9, -0.6], ["H", -0.9, -0.6]], bonds: [[0, 1, 1], [0, 2, 1]] }, 2),
  mk("HS", -1, { atoms: [["S", 0, 0, -1], ["H", 1.3, 0]], bonds: [[0, 1, 1]] }, 2.2),
  mk("HCOO", -1, { atoms: [["C", 0, 0], ["H", 0, -1.1], ["O", 1.04, 0.6], ["O", -1.04, 0.6, -1]], bonds: [[0, 1, 1], [0, 2, 2], [0, 3, 1]] }),
  mk("CH3COO", -1, { atoms: [["C", -1.3, 0], ["H", -1.3, -1.1], ["H", -2.25, 0.55], ["H", -2.25, -0.55], ["C", 0, 0], ["O", 0.65, -1.05], ["O", 0.65, 1.05, -1]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1], [4, 5, 2], [4, 6, 1]] }),
  mk("C2O4", -2, { atoms: [["C", -0.75, 0], ["C", 0.75, 0], ["O", -1.5, -1.05], ["O", -1.5, 1.05, -1], ["O", 1.5, -1.05], ["O", 1.5, 1.05, -1]], bonds: [[0, 1, 1], [0, 2, 2], [0, 3, 1], [1, 4, 2], [1, 5, 1]] }),
  mk("O2", -2, { atoms: [["O", 0, 0, -1], ["O", 1.3, 0, -1]], bonds: [[0, 1, 1]] }, 4),
  mk("S2", -2, { atoms: [["S", 0, 0, -1], ["S", 1.6, 0, -1]], bonds: [[0, 1, 1]] }, 4),
  mk("C2", -2, { atoms: [["C", 0, 0, -1], ["C", 1.25, 0, -1]], bonds: [[0, 1, 3]] }, 2.2),
  mk("S2O3", -2, { atoms: [["S", 0, 0], ["S", 0, -1.7, -1], ["O", 1.3, 0.7], ["O", -1.3, 0.7, -1], ["O", 0, 1.4]], bonds: [[0, 1, 1], [0, 2, 2], [0, 3, 1], [0, 4, 2]] }, 1.2),
  mk("Cr2O7", -2, { atoms: [["Cr", -1.3, 0], ["O", 0, 0], ["Cr", 1.3, 0], ["O", -1.9, -1.1], ["O", -2, 1], ["O", -1.3, 1.4, -1], ["O", 1.9, -1.1], ["O", 2, 1], ["O", 1.3, 1.4, -1]], bonds: [[0, 1, 1], [1, 2, 1], [0, 3, 2], [0, 4, 2], [0, 5, 1], [2, 6, 2], [2, 7, 2], [2, 8, 1]] }, 1.2),
  mk("NH4", 1, { atoms: [["N", 0, 0, 1], ["H", 0, -1.05], ["H", 1.05, 0], ["H", 0, 1.05], ["H", -1.05, 0]], bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]] }),
  mk("H2O", 0, { atoms: [["O", 0, 0], ["H", 0.95, -0.55], ["H", -0.95, -0.55]], bonds: [[0, 1, 1], [0, 2, 1]] }, 1),
  mk("H", -1, single("H", -1), 2.5, false),
];
const MONO_AN: Record<string, [number, number]> = {
  F: [1, 1], Cl: [1, 1], Br: [1, 1], I: [1, 1], O: [2, 1.6], S: [2, 1.6], Se: [2, 1.8], Te: [2, 2],
  N: [3, 2], P: [3, 2], As: [3, 2.2], C: [4, 2.8],
};

const LIMIT = 300000;

/** 알려진 여러 원자 이온이 하나라도 이 원자 구성에 쓰일 수 있는지(물은 빼고). */
export const hasPolyIon = (c: Record<string, number>) => POLY.some((i) => i.poly && i.text !== "H2O" && Object.keys(i.el).every((e) => e in c));

/**
 * 금속 양이온과 여러 원자로 된 이온(수산화·황산·질산 등)으로 원자 구성을 설명할 수 있는지 찾는다.
 * 같은 금속이 서로 다른 전하로 함께 들어갈 수 있다(Fe3O4 = Fe²⁺ 1개 + Fe³⁺ 2개 + O²⁻ 4개).
 * needNH4면 암모늄이 들어갈 때만 결과를 낸다(금속이 없는 원자 구성에서 암모늄염인지 볼 때).
 */
export function ionicPoly(c: Record<string, number>, cations: Record<string, number[]>, isMetal: (e: string) => boolean, needNH4 = false): Substance | string | null {
  const els = Object.keys(c);
  const metals = els.filter(isMetal).sort();
  const types: Ion[] = [];
  for (const m of metals) (cations[m] ?? []).forEach((q, rank) => types.push(mk(m, q, single(m, q), 1 + rank * 0.05, false)));
  for (const i of POLY) if (Object.keys(i.el).every((e) => e in c)) types.push(i);
  for (const [e, [q, cost]] of Object.entries(MONO_AN)) if (e in c) types.push(mk(e, -q, single(e, -q), cost, false));

  const need = types.map((t) => els.map((e) => t.el[e] ?? 0));
  const cover: Set<number>[] = Array.from({ length: types.length + 1 }, () => new Set<number>());
  for (let k = types.length - 1; k >= 0; k--) {
    cover[k] = new Set(cover[k + 1]);
    need[k].forEach((n, ei) => { if (n) cover[k].add(ei); });
  }
  let tried = 0;
  const memo = new Map<string, { cost: number; cnt: number[] } | null>();
  const solve = (k: number, rem: number[], ch: number): { cost: number; cnt: number[] } | null => {
    if (++tried > LIMIT) return null;
    if (k === types.length) return rem.every((r) => !r) && ch === 0 ? { cost: 0, cnt: [] } : null;
    if (rem.some((r, ei) => r && !cover[k].has(ei))) return null;
    const key = `${k}|${rem.join(",")}|${ch}`;
    if (memo.has(key)) return memo.get(key)!;
    let max = Infinity;
    need[k].forEach((n, ei) => { if (n) max = Math.min(max, Math.floor(rem[ei] / n)); });
    let out: { cost: number; cnt: number[] } | null = null;
    for (let m = 0; m <= (max === Infinity ? 0 : max); m++) {
      const r = solve(k + 1, rem.map((x, ei) => x - need[k][ei] * m), ch + types[k].charge * m);
      if (r && (!out || r.cost + types[k].cost * m < out.cost)) out = { cost: r.cost + types[k].cost * m, cnt: [m, ...r.cnt] };
    }
    memo.set(key, out);
    return out;
  };
  const r = solve(0, els.map((e) => c[e]), 0);
  if (!r) {
    if (needNH4) return null;
    return tried > LIMIT
      ? "이온 조합이 너무 복잡해서 찾지 못했어요. 개수를 줄여 보세요."
      : "알려진 이온(수산화·탄산·황산·질산·인산·암모늄 등)을 어떻게 묶어도 양이온과 음이온의 전하를 맞출 수 없어요. 개수를 바꾸거나 다른 재료를 섞어 보세요.";
  }
  const units: Unit[] = types.map((t, k) => ({ ion: t, n: r.cnt[k] })).filter((u) => u.n > 0);
  if (needNH4 && !units.some((u) => u.ion.text === "NH4")) return null;

  const cat = units.filter((u) => u.ion.charge > 0), an = units.filter((u) => u.ion.charge < 0), neu = units.filter((u) => u.ion.charge === 0);
  const expand = (us: Unit[]) => us.flatMap((u) => Array<Ion>(u.n).fill(u.ion));
  const C = expand(cat), A = expand(an);
  // 적은 쪽 이온이 가운데에 오도록 자리 비율대로 늘어놓는다(Ca(OH)2 → OH Ca OH).
  const slots = [...C.map((ion, i) => ({ ion, pos: (i + 0.5) / C.length, side: 0 })), ...A.map((ion, i) => ({ ion, pos: (i + 0.5) / A.length, side: 1 }))];
  slots.sort((a, b) => a.pos - b.pos || a.side - b.side);
  const seq: Ion[] = [...slots.map((s) => s.ion), ...expand(neu)];

  const box = (t: Tpl) => {
    const xs = t.atoms.map((a) => a[1]), ys = t.atoms.map((a) => a[2]);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2 };
  };
  const bx = seq.map((i) => box(i.tpl));
  const cw = Math.max(...bx.map((b) => b.w)) + 1.9, chh = Math.max(...bx.map((b) => b.h)) + 1.9;
  const cols = seq.length <= 3 ? seq.length : Math.ceil(Math.sqrt(seq.length));
  const atoms: Atom[] = [], bonds: Bond[] = [];
  const anchor: string[] = [];
  seq.forEach((ion, u) => {
    const row = Math.floor(u / cols), col = row % 2 ? cols - 1 - (u % cols) : u % cols;
    const ox = col * cw - bx[u].cx, oy = row * chh - bx[u].cy;
    ion.tpl.atoms.forEach(([el, x, y, q], k) => {
      const a: Atom = { id: `u${u}_${k}`, el, x: +(x + ox).toFixed(3), y: +(y + oy).toFixed(3) };
      if (q) a.q = q;
      atoms.push(a);
    });
    ion.tpl.bonds.forEach(([a, b, order]) => bonds.push({ a: `u${u}_${a}`, b: `u${u}_${b}`, order }));
    const k = ion.tpl.atoms.findIndex((a) => a[3]);
    anchor.push(`u${u}_${k < 0 ? 0 : k}`);
  });
  seq.forEach((ion, u) => {
    if (u && ion.charge && seq[u - 1].charge && Math.sign(ion.charge) !== Math.sign(seq[u - 1].charge)) bonds.push({ a: anchor[u - 1], b: anchor[u], order: 1, ionic: true });
  });

  const byCharge = (sign: number) => (a: Unit, b: Unit) => sign * (a.ion.charge - b.ion.charge) || a.ion.text.localeCompare(b.ion.text);
  // 같은 이온은 전하가 달라도 한 덩어리로 적는다(Fe3O4). 여러 원자 이온은 개수가 둘 이상이거나 같은 쪽에 이온이 둘 이상이면 괄호로 묶는다.
  const side = (us: Unit[]) => {
    const g = new Map<string, { ion: Ion; n: number }>();
    for (const u of us) { const e = g.get(u.ion.text); if (e) e.n += u.n; else g.set(u.ion.text, { ion: u.ion, n: u.n }); }
    const all = [...g.values()];
    return all.map(({ ion, n }, i) => {
      const wrap = ion.poly && ion.tpl.atoms.length > 1 && (n > 1 || (all.length > 1 && (ion.charge > 0 || i < all.length - 1)));
      return `${wrap ? "(" : ""}${ion.text}${wrap ? ")" : ""}${n > 1 ? n : ""}`;
    }).join("");
  };
  const water = neu.map((u) => `·${u.n > 1 ? u.n : ""}${u.ion.text}`).join("");
  const formula = side([...cat].sort(byCharge(1))) + side([...an].sort(byCharge(-1))) + water;
  const list = (us: Unit[]) => us.map((u) => `${ionName(u.ion)} ${u.n}개`).join(", ");
  return {
    id: `v:${compKey(c)}`, name: "", formula, kind: "virtual", ionic: true, model: { atoms, bonds }, key: compKey(c),
    assess: { verdict: "candidate", checks: [
      { ok: true, title: "이온 구성", why: `원자 구성을 이온으로 나누어 설명했어요. 양이온: ${cat.length ? list(cat) : "없음"} / 음이온: ${an.length ? list(an) : "없음"}${neu.length ? ` / 결정수: ${list(neu)}` : ""}.` },
      { ok: true, title: "전하 균형", why: "양이온의 전하 합과 음이온의 전하 합이 같아서 전체가 중성이에요." },
      { ok: true, title: "그림 안내", why: "이온 안의 결합 모양은 한 가지 구조만 단순하게 그렸고, 이온 사이는 점선으로 이었어요. 실제 결정 구조(이온이 규칙적으로 쌓인 모양)와는 달라요." },
    ] },
  };
}
