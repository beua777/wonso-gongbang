import { type Atom, type Bond, type Model, type Substance } from "./chem";
import { REAL_BY_COMP } from "./data";

// 가상 물질을 무작위로 이어 붙이지 않고, 원자 구성이 가장 가까운 실제 물질의 구조(고리·작용기·2차원 좌표)를 고쳐서 만든다.

const BASE: Record<string, number> = { H: 1, C: 4, N: 3, O: 2, S: 2, P: 3, F: 1, Cl: 1, Br: 1, I: 1 };
const HEAVY_OK = new Set(Object.keys(BASE));
const ADDABLE = ["C", "N", "O", "S", "P", "F", "Cl", "Br", "I"];
const SWAP: Record<string, string[]> = { O: ["S"], S: ["O"], N: ["P"], P: ["N"], F: ["Cl", "Br", "I"], Cl: ["F", "Br", "I"], Br: ["Cl", "F", "I"], I: ["Cl", "Br", "F"] };

type Entry = { s: Substance; comp: Record<string, number> };
let index: Entry[] = [];
let indexSize = -1;

// 구조 그림(model)은 필요할 때만 만들어지므로, 원자 구성은 키(C9H8O4)에서 읽는다.
function buildIndex() {
  if (REAL_BY_COMP.size === indexSize) return;
  indexSize = REAL_BY_COMP.size;
  index = [];
  for (const [key, s] of REAL_BY_COMP) {
    if (s.kind !== "real" || s.macro || s.ionic || !key.startsWith("C") && !/C\d/.test(key)) continue;
    const comp: Record<string, number> = {};
    let ok = true;
    for (const m of key.matchAll(/([A-Z][a-z]?)(\d+)/g)) { if (!HEAVY_OK.has(m[1])) { ok = false; break; } comp[m[1]] = +m[2]; }
    if (!ok || !comp.C || comp.C + (comp.H ?? 0) > 400) continue;
    index.push({ s, comp });
  }
}

function distance(a: Record<string, number>, b: Record<string, number>) {
  let d = 0;
  for (const e of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = Math.abs((a[e] ?? 0) - (b[e] ?? 0));
    d += e === "H" ? x * 0.3 : x;
  }
  return d;
}

class Mut {
  atoms: Atom[];
  bonds: Bond[];
  seq: number;
  constructor(m: Model) {
    this.atoms = m.atoms.map((a) => ({ ...a }));
    this.bonds = m.bonds.map((b) => ({ ...b }));
    this.seq = this.atoms.length;
  }
  get(id: string) { return this.atoms.find((a) => a.id === id)!; }
  nb(id: string) { return this.bonds.filter((b) => b.a === id || b.b === id).map((b) => ({ b, to: b.a === id ? b.b : b.a })); }
  hs(id: string) { return this.nb(id).filter((n) => this.get(n.to).el === "H"); }
  heavyNb(id: string) { return this.nb(id).filter((n) => this.get(n.to).el !== "H"); }
  count() {
    const c: Record<string, number> = {};
    for (const a of this.atoms) c[a.el] = (c[a.el] ?? 0) + 1;
    return c;
  }
  free(x: number, y: number, skip: string, min = 0.9) {
    let md = 1e9;
    for (const a of this.atoms) if (a.id !== skip) md = Math.min(md, Math.hypot(a.x - x, a.y - y));
    return md >= min;
  }
  /** 중심 원자 둘레에서 가장 한가한 방향에 수소를 하나 붙인다. */
  addH(host: string, len = 1) {
    const p = this.get(host);
    let best = { x: p.x + len, y: p.y, d: -1 };
    for (let k = 0; k < 36; k++) {
      const t = (k / 36) * Math.PI * 2, x = p.x + len * Math.cos(t), y = p.y + len * Math.sin(t);
      let md = 1e9;
      for (const a of this.atoms) if (a.id !== host) md = Math.min(md, Math.hypot(a.x - x, a.y - y));
      if (md > best.d) best = { x, y, d: md };
    }
    const id = `n${this.seq++}`;
    this.atoms.push({ id, el: "H", x: +best.x.toFixed(3), y: +best.y.toFixed(3) });
    this.bonds.push({ a: host, b: id, order: 1 });
    return id;
  }
  drop(id: string) {
    this.atoms = this.atoms.filter((a) => a.id !== id);
    this.bonds = this.bonds.filter((b) => b.a !== id && b.b !== id);
  }
}

const bondSum = (m: Mut, id: string) => m.nb(id).reduce((a, n) => a + n.b.order, 0);

/** 원소 수를 맞추도록 구조를 고친다. 실패하면 null. */
function edit(src: Model, target: Record<string, number>, attempt: number): Model | null {
  const m = new Mut(src);
  const heavyEls = Object.keys({ ...m.count(), ...target }).filter((e) => e !== "H");
  for (let guard = 0; guard < 40; guard++) {
    const cur = m.count();
    const d = (e: string) => (target[e] ?? 0) - (cur[e] ?? 0);
    const over = heavyEls.filter((e) => d(e) < 0), under = heavyEls.filter((e) => d(e) > 0);
    if (!over.length && !under.length) break;
    // 1) 같은 결합 수의 원소끼리 바꾸기(O↔S 등): 곁가지 쪽 원자를 우선
    let done = false;
    for (const o of over) {
      const to = under.find((u) => SWAP[o]?.includes(u));
      if (!to) continue;
      const cand = m.atoms.filter((a) => a.el === o).sort((a, b) => m.heavyNb(a.id).length - m.heavyNb(b.id).length);
      if (!cand.length) continue;
      cand[attempt % cand.length].el = to;
      done = true;
      break;
    }
    if (done) continue;
    // 2) 넘치는 원소는 끝에 달린 원자를 떼어 내기
    if (over.length) {
      const o = over[0];
      const ends = m.atoms.filter((a) => a.el === o && m.heavyNb(a.id).length === 1 && m.nb(a.id).every((n) => m.get(n.to).el === "H" || n.to === m.heavyNb(a.id)[0].to));
      if (!ends.length) return null;
      const a = ends[attempt % ends.length];
      const link = m.heavyNb(a.id)[0];
      for (const h of m.hs(a.id)) m.drop(h.to);
      const order = link.b.order;
      const parent = link.to;
      const at = { x: a.x, y: a.y };
      m.drop(a.id);
      for (let k = 0; k < order; k++) m.addH(parent);
      void at;
      continue;
    }
    // 3) 모자란 원소는 수소 하나를 그 원자로 바꿔 달기
    const u = under[0];
    if (!ADDABLE.includes(u)) return null;
    const parents = m.atoms
      .filter((a) => a.el === "C" && m.hs(a.id).length >= 1 && (u === "C" || m.heavyNb(a.id).every((n) => m.get(n.to).el === "C" || m.get(n.to).el === "H")))
      .sort((a, b) => m.hs(b.id).length - m.hs(a.id).length || m.heavyNb(a.id).length - m.heavyNb(b.id).length);
    if (!parents.length) return null;
    const p = parents[(attempt * 3) % Math.min(parents.length, 6)];
    const h = m.hs(p.id)[0];
    const ha = m.get(h.to);
    const dx = ha.x - p.x, dy = ha.y - p.y, L = Math.hypot(dx, dy) || 1;
    ha.el = u;
    ha.x = +(p.x + (dx / L) * 1.2).toFixed(3);
    ha.y = +(p.y + (dy / L) * 1.2).toFixed(3);
    for (let k = 0; k < BASE[u] - 1; k++) m.addH(ha.id);
  }
  const cur = m.count();
  if (heavyEls.some((e) => (cur[e] ?? 0) !== (target[e] ?? 0))) return null;
  // 수소 수 맞추기: 이중 결합을 단일 결합으로(수소 추가) 또는 이웃한 두 원자 사이를 이중 결합으로(수소 제거)
  let diff = (target.H ?? 0) - (cur.H ?? 0);
  if (diff % 2) return null;
  for (let guard = 0; diff !== 0 && guard < 60; guard++) {
    if (diff > 0) {
      const cand = m.bonds
        .filter((b) => b.order > 1 && ["C", "N", "O"].includes(m.get(b.a).el) && ["C", "N", "O"].includes(m.get(b.b).el))
        .sort((x, y) => (m.get(x.a).el === "C" && m.get(x.b).el === "C" ? 0 : 1) - (m.get(y.a).el === "C" && m.get(y.b).el === "C" ? 0 : 1));
      if (!cand.length) return null;
      const b = cand[attempt % Math.min(cand.length, 3)];
      b.order = (b.order - 1) as 1 | 2;
      m.addH(b.a); m.addH(b.b);
      diff -= 2;
    } else {
      const cand = m.bonds.filter((b) => b.order === 1 && m.get(b.a).el !== "H" && m.get(b.b).el !== "H" && BASE[m.get(b.a).el] === bondSum(m, b.a) && BASE[m.get(b.b).el] === bondSum(m, b.b) && m.hs(b.a).length && m.hs(b.b).length && ["C", "N"].includes(m.get(b.a).el) && ["C", "N"].includes(m.get(b.b).el));
      if (!cand.length) return null;
      const b = cand[(attempt * 5) % cand.length];
      b.order = 2;
      m.drop(m.hs(b.a)[0].to); m.drop(m.hs(b.b)[0].to);
      diff += 2;
    }
  }
  if (diff !== 0) return null;
  const ids = new Map(m.atoms.map((a, i) => [a.id, `a${i}`]));
  return {
    atoms: m.atoms.map((a) => ({ id: ids.get(a.id)!, el: a.el, x: a.x, y: a.y })),
    bonds: m.bonds.map((b) => ({ a: ids.get(b.a)!, b: ids.get(b.b)!, order: b.order })),
  };
}

export type Neighbor = { model: Model; from: Substance };

/** 가까운 실제 물질들을 고쳐 만든 후보를 하나씩 내어 준다(검사는 부르는 쪽이 한다). */
export function* neighborModels(target: Record<string, number>): Generator<Neighbor> {
  buildIndex();
  const heavyT = Object.entries(target).reduce((a, [e, n]) => a + (e === "H" ? 0 : n), 0);
  const limit = Math.max(4, Math.min(14, heavyT * 0.4));
  const near = index
    .map((e) => ({ e, d: distance(e.comp, target) }))
    .filter((x) => x.d <= limit)
    .sort((a, b) => a.d - b.d);
  let used = 0;
  for (const { e } of near) {
    if (used >= 8) break;
    const m = e.s.model;
    if (!m || m.atoms.length < 3 || m.comp || m.tag || m.atoms.some((a) => a.q) || m.bonds.some((b) => b.ionic)) continue;
    used++;
    for (let attempt = 0; attempt < 3; attempt++) {
      const model = edit(m, target, attempt);
      if (model) yield { model, from: e.s };
    }
  }
}
