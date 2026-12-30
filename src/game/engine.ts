import { BIG_ATOMS, optimize3D, withXYZ } from "./ff3d";
import { draw2D } from "./draw2d";
import { type Atom, type Bond, type Check, type Model, type Substance, type Verdict, VALENCES, composition, compKey, fmt, hill } from "./chem";
import { isMetal } from "./elements";
import { neighborModels } from "./neighbor";
import { hasPolyIon, ionName, ionicPoly } from "./ions";
import { RECIPE_INDEX, REAL_BY_COMP, type Recipe, SUBSTANCES, elementSubstance, recipeKey } from "./data";
import { sharedOf } from "./shared";

export type Item = { id: string; qty: number };
export const MAX_ATOMS = Infinity;

export type Outcome =
  | { type: "fail"; inputs: Item[]; reason: string; code?: string; rule?: string }
  | { type: "real"; recipe: Recipe; products: Substance[]; inputs: Item[] }
  | { type: "virtual"; substance: Substance; inputs: Item[]; fromAtomsOnly: boolean };

/** 서버에 등록된 가상 물질이면 등록된 이름과 만든 사람을 붙인다(구조는 그대로). */
const namedCache = new Map<string, { s: Substance; r: object; out: Substance }>();
const named = (s: Substance): Substance => {
  const r = s.kind === "virtual" ? sharedOf(s.key) : undefined;
  if (!r) return s;
  const hit = namedCache.get(s.id);
  if (hit && hit.s === s && hit.r === r) return hit.out;
  const out = { ...s, name: r.name, shared: { creator: r.creator, at: r.at } };
  namedCache.set(s.id, { s, r, out });
  return out;
};

const rebuilt = new Map<string, Substance | null>();
/** 내 도감에 없어도, 서버에 등록된 가상 물질은 원자 구성에서 구조를 다시 만들어 보여 줄 수 있다(재료로는 쓰지 못한다). */
function fromRegistry(id: string): Substance | undefined {
  if (!id.startsWith("v:") || !sharedOf(id.slice(2))) return undefined;
  if (!rebuilt.has(id)) {
    const c: Record<string, number> = {};
    for (const m of id.slice(2).matchAll(/([A-Z][a-z]?)(\d+)/g)) c[m[1]] = +m[2];
    const v = virtualOf(c);
    rebuilt.set(id, typeof v === "string" ? null : v);
  }
  return rebuilt.get(id) ?? undefined;
}

export const getSubstance = (id: string, virtuals: Record<string, Substance>): Substance | undefined => {
  if (SUBSTANCES[id]) return SUBSTANCES[id];
  const real = id.startsWith("v:") ? REAL_BY_COMP.get(id.slice(2)) : undefined; // 같은 구성이 실제 물질로 알려졌으면 실험대의 옛 가상 물질도 그쪽으로 잇는다
  if (real) return real;
  const v = virtuals[id] ?? fromRegistry(id);
  if (v) return named(v);
  return /^[A-Z][a-z]?$/.test(id) ? elementSubstance(id) : undefined;
};

const hash = (s: string) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Edge = [number, number, number];

const CAP: Record<string, number> = { "C-C": 3, "C-N": 3, "C-O": 2, "C-S": 2, "N-N": 2, "N-O": 2, "O-S": 2, "O-P": 2, "O-Se": 2 };
const cap = (a: string, b: string) => CAP[[a, b].sort().join("-")] ?? 1;
const HH_OK = new Set(["N-O", "O-S", "O-P", "O-Si", "B-O", "O-O", "N-N", "O-Se", "As-O", "Ge-O", "S-S"]);
const HALO = new Set(["F", "Cl", "Br", "I"]);
const centerHalo = (a: string, b: string) => (HALO.has(a) && OXO_CENTER.has(b)) || (HALO.has(b) && OXO_CENTER.has(a));
const OXO_CENTER = new Set(["S", "P", "N", "B", "Si", "Se", "As", "Ge"]);
const het = (e: string) => e !== "C" && e !== "H";

const STRAIN_MAX = 2;
export const RULES = [
  { id: "valence", title: "결합 자리", ok: "모든 원자의 결합 자리가 빈틈없이 채워졌어요." },
  { id: "connected", title: "하나의 덩어리", ok: "모든 원자가 서로 이어진 하나의 분자예요." },
  { id: "bondtype", title: "결합 종류", ok: "이중·삼중 결합이 가능한 원소 짝에서만 쓰였어요 (예: C=O, C≡N)." },
  { id: "hetero", title: "비탄소 결합", ok: "탄소·수소가 아닌 원자끼리의 결합이 허용된 짝(N–O, S–O 등)이고 많지 않아요." },
  { id: "peroxide", title: "산소–산소 결합", ok: "산소–산소(과산화) 결합이 없어요." },
  { id: "cumulated", title: "연속 이중 결합", ok: "한 원자에서 이중 결합이 연달아 이어지는 구조(알렌형)가 없어요." },
  { id: "gemdiol", title: "-OH 중복", ok: "한 탄소에 하이드록시기(-OH)가 둘 이상 붙은 불안정한 배치가 없어요." },
  { id: "ring", title: "고리 크기", ok: "고리가 있다면 5각 이상이라 각도가 크게 뒤틀리지 않아요." },
  { id: "multiple", title: "다중 결합 수", ok: "이중·삼중 결합이 분자 크기에 비해 지나치게 많지 않아요." },
  { id: "rings", title: "고리 개수", ok: "고리가 얽힌 새장·겹고리 구조가 아니에요." },
  { id: "strain", title: "분자 모양 뒤틀림", ok: "간이 힘장으로 3차원 구조를 맞춰 봐도 결합 길이·각도가 크게 뒤틀리지 않아요(검증되지 않은 추정)." },
  { id: "crowd", title: "한 원자 둘레", ok: "한 탄소에 산소·질소 같은 원자가 지나치게 몰려 붙지 않았어요." },
] as const;
type RuleId = (typeof RULES)[number]["id"];
export type Viol = { id: RuleId; why: string };

/** 현실성 규칙. 어긋난 항목을 모두 돌려준다. */
function violations(els: string[], edges: Edge[]): Viol[] {
  const out: Viol[] = [];
  const n = els.length;
  const adj: [number, number][][] = els.map(() => []);
  for (const [a, b, o] of edges) { adj[a].push([b, o]); adj[b].push([a, o]); }
  const heavy = els.filter((e) => e !== "H").length;
  const hh = edges.filter(([a, b]) => het(els[a]) && het(els[b]));
  for (const [a, b] of hh) if (!centerHalo(els[a], els[b]) && !HH_OK.has([els[a], els[b]].sort().join("-"))) { out.push({ id: "hetero", why: `${els[a]}–${els[b]} 결합은 이 게임에서 허용하지 않아요. 비탄소 원자끼리는 산소와 이어지는 짝 정도만 허용해요.` }); break; }
  if (hh.filter(([a, b]) => els[a] === "O" && els[b] === "O").length > 0) out.push({ id: "peroxide", why: "산소–산소(과산화) 결합이 있어요. 과산화물은 불안정해서 새 가상 물질에는 허용하지 않아요." });
  const counted = hh.filter(([a, b]) => !centerHalo(els[a], els[b]) && !(els[a] === "O" && OXO_CENTER.has(els[b])) && !(els[b] === "O" && OXO_CENTER.has(els[a])));
  if (counted.length > Math.max(1, Math.floor(heavy / 6))) out.push({ id: "hetero", why: "탄소·수소가 아닌 원자끼리의 결합이 너무 많아요. 탄소 뼈대가 더 필요해요." });
  for (let i = 0; i < n; i++) if (els[i] === "O" && adj[i].filter(([j]) => het(els[j])).length >= 2) { out.push({ id: "hetero", why: "산소 하나에 비탄소 원자가 둘 이상 붙은 사슬은 불안정해요." }); break; }
  for (let i = 0; i < n; i++) {
    const dbl = adj[i].filter(([, o]) => o === 2);
    if (dbl.length >= 2 && !(els[i] === "C" && dbl.every(([j]) => het(els[j]) && adj[j].length === 1))) { out.push({ id: "cumulated", why: "이중 결합이 한 원자에서 연달아 이어져요(알렌형). 뒤틀리기 쉬워서 허용하지 않아요." }); break; }
  }
  for (let i = 0; i < n; i++) {
    if (els[i] !== "C") continue;
    const oh = adj[i].filter(([j, o]) => o === 1 && els[j] === "O" && adj[j].length === 2 && adj[j].some(([k]) => els[k] === "H")).length;
    if (oh >= 2 && !adj[i].some(([, o]) => o === 2)) { out.push({ id: "gemdiol", why: "한 탄소에 -OH가 둘 이상 붙으면 물이 빠지면서 쉽게 변해요." }); break; }
  }
  const multi = edges.filter(([, , o]) => o >= 2);
  if (edges.filter(([, , o]) => o === 3).length > 1) out.push({ id: "multiple", why: "삼중 결합이 둘 이상이에요. 삼중 결합은 직선이라 한 분자에 여러 개 넣기 어려워요." });
  else if (multi.length > Math.max(2, Math.floor(heavy / 3))) out.push({ id: "multiple", why: "이중·삼중 결합이 분자 크기에 비해 너무 많아요." });
  if (edges.length - n + 1 > 1 + Math.floor(heavy / 10)) out.push({ id: "rings", why: "고리가 너무 많이 얽혀 있어요. 새장이나 겹고리 구조는 변형이 커서 이 게임에서는 알려진 물질만 만들 수 있어요." });
  for (let i = 0; i < n; i++) {
    if (els[i] !== "C") continue;
    const hetN = adj[i].filter(([j]) => (els[j] === "O" || els[j] === "N" || els[j] === "S" || els[j] === "P")).length;
    if (hetN >= 3) { out.push({ id: "crowd", why: "한 탄소에 산소·질소·황 같은 원자가 셋 이상 붙어 있어요. 이런 배치는 쉽게 쪼개져요." }); break; }
  }
  if (edges.length >= n) {
    for (const [a, b, o] of edges) {
      const dist = new Map<number, number>([[a, 0]]);
      const q = [a];
      for (let h = 0; h < q.length && !dist.has(b); h++)
        for (const [j] of adj[q[h]]) {
          if ((q[h] === a && j === b) || dist.has(j)) continue;
          dist.set(j, dist.get(q[h])! + 1);
          q.push(j);
        }
      const d = dist.get(b);
      if (d === undefined) continue;
      if (d + 1 < 5) { out.push({ id: "ring", why: "3·4각 고리가 있어요. 각도가 너무 뒤틀려서(고리 변형) 불안정해요." }); break; }
      if (o === 3) { out.push({ id: "ring", why: "삼중 결합은 직선이라 고리 안에 들어갈 수 없어요." }); break; }
    }
  }
  return out;
}

/** 주어진 결합 자리(val)를 모두 채우는 연결된 구조를 찾는다. 같은 입력이면 항상 같은 결과가 나온다. */
function buildGraph(els: string[], val: number[], seed: number): { edges: Edge[]; viol: Viol[] } | { why: string } {
  const n = els.length;
  const sum = val.reduce((a, b) => a + b, 0);
  if (sum % 2) return { why: "결합 자리 합이 홀수라 짝이 맞지 않아요. 원자 하나를 더하거나 빼 보세요." };
  if (sum < 2 * (n - 1)) return { why: "결합 자리가 모자라서 하나의 덩어리로 이어지지 않아요. 두 개 이상 결합하는 원자(탄소·산소 등)를 더해 보세요." };
  const M = els.map((_, i) => i).filter((i) => val[i] >= 2);
  const T = els.map((_, i) => i).filter((i) => val[i] < 2);
  const room = M.reduce((a, i) => a + val[i], 0) - 2 * (M.length - 1);
  if (!M.length || T.length > room)
    return { why: `수소·염소처럼 결합 자리가 하나뿐인 원자가 너무 많아요. 이 구성에서는 최대 ${Math.max(0, room)}개까지 붙일 수 있어요.` };

  const rand = rng(seed);
  let best: { edges: Edge[]; viol: Viol[] } | null = null;
  let left = { n: 1e9, text: "" };
  const tries = Math.max(300, Math.min(2500, Math.floor(70000 / n)));
  for (let attempt = 0; attempt < tries; attempt++) {
    const rem = [...val];
    const bond = new Map<string, number>();
    const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const link = (a: number, b: number) => { bond.set(key(a, b), (bond.get(key(a, b)) ?? 0) + 1); rem[a]--; rem[b]--; };
    const order = attempt < 2 ? M : [...M].sort(() => rand() - 0.5);
    for (let k = 1; k < order.length; k++) {
      const placed = order.slice(0, k).filter((i) => rem[i] >= 1);
      const to = attempt === 0 ? order[k - 1] : attempt === 1 ? placed.reduce((a, b) => (rem[b] > rem[a] ? b : a)) : placed[Math.floor(rand() * placed.length)];
      link(to, order[k]);
    }
    for (const t of T) {
      const open = M.filter((i) => rem[i] >= 1);
      const to = attempt < 2 ? open.reduce((a, b) => (rem[b] > rem[a] ? b : a)) : open[Math.floor(rand() * open.length)];
      link(to, t);
    }
    let ok = true;
    for (;;) {
      let u = -1;
      for (let i = 0; i < n; i++) if (rem[i] > 0 && (u < 0 || rem[i] > rem[u])) u = i;
      if (u < 0) break;
      const cands = [];
      for (let v = 0; v < n; v++) if (v !== u && rem[v] > 0 && (bond.get(key(u, v)) ?? 0) < cap(els[u], els[v])) cands.push(v);
      if (!cands.length) { ok = false; break; }
      cands.sort((a, b) => {
        const adj = (bond.has(key(u, b)) ? 1 : 0) - (bond.has(key(u, a)) ? 1 : 0);
        return (attempt < 2 || rand() < 0.8) && adj ? adj : rem[b] - rem[a] || (attempt < 2 ? a - b : rand() - 0.5);
      });
      link(u, cands[0]);
    }
    if (ok) {
      const edges = [...bond].map(([k, o]) => { const [a, b] = k.split("-").map(Number); return [a, b, o] as Edge; });
      const viol = violations(els, edges);
      if (!viol.length) return { edges, viol };
      if (!best || viol.length < best.viol.length) best = { edges, viol };
      continue;
    }
    const l = rem.reduce((a, b) => a + b, 0);
    if (l < left.n) {
      const by: Record<string, number> = {};
      rem.forEach((r, i) => { if (r > 0) by[els[i]] = (by[els[i]] ?? 0) + r; });
      left = { n: l, text: Object.entries(by).map(([e, r]) => `${e} ${r}자리`).join(", ") };
    }
  }
  if (best) return best;
  return { why: `결합 자리가 남아서 닫힌 구조가 되지 않아요${left.text ? ` (남는 자리: ${left.text})` : ""}. 원자를 바꿔 보세요.` };
}

/** 스프링으로 결합 길이를 맞추고 원자끼리 밀어내는 2차원 배치. */
function layout(els: string[], edges: Edge[]): Model {
  const n = els.length;
  if (n > BIG_ATOMS) {
    // 원자가 많으면 2차원 배치를 계산하지 않는다: 좌표는 withXYZ 가 3차원으로 정한다.
    const atoms: Atom[] = els.map((el, i) => ({ id: `a${i}`, el, x: 0, y: 0 }));
    return { atoms, bonds: edges.map(([a, b, o]) => ({ a: `a${a}`, b: `a${b}`, order: o as 1 | 2 | 3 })) };
  }
  const pos = els.map((_, i) => { const a = i * 2.39996, r = 1.1 * Math.sqrt(i + 0.5); return [r * Math.cos(a), r * Math.sin(a)]; });
  for (let it = 0; it < 500; it++) {
    const f = pos.map(() => [0, 0]);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i][0] - pos[j][0], dy = pos[i][1] - pos[j][1];
        const d2 = dx * dx + dy * dy + 0.01;
        const push = 1.1 / d2;
        f[i][0] += dx * push; f[i][1] += dy * push; f[j][0] -= dx * push; f[j][1] -= dy * push;
      }
    for (const [a, b] of edges) {
      const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1];
      const d = Math.sqrt(dx * dx + dy * dy) + 1e-6;
      const pull = (0.9 * (d - 1.2)) / d;
      f[a][0] += dx * pull; f[a][1] += dy * pull; f[b][0] -= dx * pull; f[b][1] -= dy * pull;
    }
    const step = 0.12 * (1 - it / 520);
    for (let i = 0; i < n; i++) { pos[i][0] += Math.max(-0.3, Math.min(0.3, f[i][0] * step)); pos[i][1] += Math.max(-0.3, Math.min(0.3, f[i][1] * step)); }
  }
  const cx = pos.reduce((a, p) => a + p[0], 0) / n, cy = pos.reduce((a, p) => a + p[1], 0) / n;
  const atoms: Atom[] = els.map((el, i) => ({ id: `a${i}`, el, x: +(pos[i][0] - cx).toFixed(3), y: +(pos[i][1] - cy).toFixed(3) }));
  const bonds: Bond[] = edges.map(([a, b, o]) => ({ a: `a${a}`, b: `a${b}`, order: o as 1 | 2 | 3 }));
  return { atoms, bonds };
}

function valenceChoices(c: Record<string, number>): Record<string, number[]>[] {
  let combos: Record<string, number[]>[] = [{}];
  for (const [el, n] of Object.entries(c)) {
    const opts = VALENCES[el];
    const splits: number[][] = [];
    const rec = (i: number, left: number, cur: number[]) => {
      if (i === opts.length - 1) { splits.push([...cur, left]); return; }
      for (let k = left; k >= 0; k--) rec(i + 1, left - k, [...cur, k]);
    };
    rec(0, n, []);
    combos = combos.flatMap((cb) => splits.map((sp) => ({ ...cb, [el]: opts.flatMap((v, i) => Array<number>(sp[i]).fill(v)) })));
    if (combos.length > 40) combos = combos.slice(0, 40);
  }
  return combos;
}

function checksFor(viol: Viol[], multi: boolean): Check[] {
  const checks: Check[] = RULES.map((r) => {
    const v = viol.filter((x) => x.id === r.id);
    return v.length ? { ok: false, title: r.title, why: v[0].why } : { ok: true, title: r.title, why: r.ok };
  });
  if (multi) checks[0] = { ok: true, title: "결합 자리", why: "황·인처럼 결합 자리가 여러 값일 수 있는 원소는 모든 원자의 자리가 채워지는 값으로 골랐어요." };
  return checks;
}

const flatten = (model: Model): Model => draw2D(model);

/** 원자 구성만으로 결정되는 가상 물질 후보. 이름과 입력 순서는 영향을 주지 않는다. 안 되면 이유를 돌려준다. */
export function virtualFromComposition(c: Record<string, number>): Substance | string {
  const unknown = Object.keys(c).filter((e) => !VALENCES[e]);
  if (unknown.length) return `${unknown.join(", ")}은(는) 이 게임에서 아직 결합 규칙이 없어서 분자를 만들 수 없어요.`;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  if (Object.keys(c).length < 2) return "같은 원소만 모아서는 새 물질이 만들어지지 않아요. 다른 원소를 섞어 보세요.";
  if (total < 3) return "원자가 너무 적어요. 세 개 이상 모아 보세요.";
  if (total > MAX_ATOMS) return `원자가 ${total}개예요. 한 덩어리는 ${MAX_ATOMS}개까지만 판정해요.`;
  const key = compKey(c);
  // 먼저 원자 구성이 가장 가까운 실제 물질의 구조를 고쳐서 만들어 본다(고리·작용기·그림이 실제 모양 그대로 남는다).
  {
    let pick: { model: Model; name: string; strain: number } | null = null;
    const t0 = Date.now();
    for (const nb of neighborModels(c)) {
      if (Date.now() - t0 > 2500) break;
      const idx = new Map(nb.model.atoms.map((a, i) => [a.id, i]));
      const els = nb.model.atoms.map((a) => a.el);
      const edges: Edge[] = nb.model.bonds.map((b) => [idx.get(b.a)!, idx.get(b.b)!, b.order]);
      if (violations(els, edges).length) continue;
      const geo = optimize3D(nb.model);
      const strain = geo ? geo.strainPerHeavy : 0;
      if (strain > STRAIN_MAX) continue;
      if (!pick || strain < pick.strain) pick = { model: nb.model, name: displayName(nb.from), strain };
      if (strain <= STRAIN_MAX * 0.5) break;
    }
    if (pick) {
      const checks = checksFor([], false);
      checks.push({ ok: true, title: "구조의 바탕", why: `원자 구성이 가장 가까운 실제 물질 '${pick.name}'의 구조를 고쳐서 만든 후보예요(원자를 바꾸거나 더하고 뺐어요).` });
      return { id: `v:${key}`, name: "", formula: hill(c), kind: "virtual", model: pick.model, key, assess: { verdict: "candidate", checks } };
    }
  }
  const choices = valenceChoices(c);
  // 첫 구조가 규칙을 어기거나 뒤틀려도 바로 포기하지 않고, 연결 방식을 바꿔 가며 가장 안정적인 구조를 고른다.
  const TRIES = total <= 60 ? 8 : total <= 150 ? 4 : 2;
  type Cand = { els: string[]; g: { edges: Edge[]; viol: Viol[] }; multi: boolean; model: ReturnType<typeof layout>; strain: number };
  let best: Cand | null = null;
  let why = "";
  const multi = Object.keys(c).some((e) => VALENCES[e].length > 1);
  outer: for (let attempt = 0; attempt < TRIES; attempt++) {
    for (let ci = 0; ci < choices.length; ci++) {
      const pairs = Object.entries(choices[ci]).flatMap(([e, vs]) => vs.map((v) => [e, v] as const)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const els = pairs.map((p) => p[0]), val = pairs.map((p) => p[1]);
      const g = buildGraph(els, val, hash(key) + ci + attempt * 7919);
      if ("why" in g) { why ||= g.why; continue; }
      if (best && g.viol.length > best.g.viol.length) continue;
      const model = layout(els, g.edges);
      let strain = 0;
      if (!g.viol.length && total <= BIG_ATOMS) {
        let geo = optimize3D(model);
        for (const sp of [0, 4]) {
          if (!geo || geo.strainPerHeavy <= STRAIN_MAX) break;
          const g2 = sp === 0 ? optimize3D(model, 1.2, 4, true) : optimize3D(model, sp, 3);
          if (g2 && g2.strainPerHeavy < geo.strainPerHeavy) geo = g2;
        }
        strain = geo ? geo.strainPerHeavy : 0;
      }
      if (!best || g.viol.length < best.g.viol.length || (g.viol.length === best.g.viol.length && strain < best.strain)) best = { els, g, multi, model, strain };
      if (!best.g.viol.length && best.strain <= STRAIN_MAX * 0.5) break outer;
    }
  }
  if (!best) return why;
  const model = total > BIG_ATOMS ? withXYZ(best.model) : flatten(best.model);
  const viol = [...best.g.viol];
  if (!viol.length && best.strain > STRAIN_MAX) {
    viol.push({ id: "strain", why: `연결 방식을 여러 가지로 바꿔 3차원으로 맞춰 봤지만 가장 나은 구조도 결합이 심하게 뒤틀려요(무거운 원자당 변형 ${best.strain.toFixed(1)}). 이 원자 구성으로는 안정한 구조를 만들기 어려워요.` });
  }
  const verdict: Verdict = viol.length ? "unstable" : "candidate";
  const sub: Substance = {
    id: `v:${key}`, name: "", formula: hill(c), kind: "virtual", model, key,
    assess: { verdict, checks: checksFor(viol, best.multi) },
  };
  return sub;
}

export const CATIONS: Record<string, number[]> = {
  Li: [1], Na: [1], K: [1], Rb: [1], Cs: [1], Fr: [1], Ag: [1],
  Be: [2], Mg: [2], Ca: [2], Sr: [2], Ba: [2], Ra: [2], Zn: [2], Cd: [2], Ni: [2],
  Al: [3], Ga: [3], In: [3], Sc: [3], Y: [3], Bi: [3], Ac: [3],
  Cu: [1, 2], Fe: [2, 3], Co: [2, 3], Mn: [2, 3, 4], Cr: [2, 3], V: [2, 3, 4], Ti: [3, 4], Zr: [4], Hf: [4],
  Hg: [1, 2], Pb: [2, 4], Sn: [2, 4], Tl: [1, 3], Au: [1, 3], Pd: [2, 4], Pt: [2, 4], Ru: [3, 4], Rh: [3], Ir: [3, 4],
  La: [3], Ce: [3, 4], Pr: [3, 4], Nd: [3], Pm: [3], Sm: [2, 3], Eu: [2, 3], Gd: [3], Tb: [3, 4], Dy: [3], Ho: [3], Er: [3], Tm: [3], Yb: [2, 3], Lu: [3],
  Th: [4], U: [4], Np: [3, 4], Pu: [3, 4], Am: [3], Cm: [3],
};
export const ANIONS: Record<string, number> = { F: 1, Cl: 1, Br: 1, I: 1, O: 2, S: 2, N: 3 };

function ionic(c: Record<string, number>): Substance | string | null {
  const els = Object.keys(c);
  const metals = els.filter(isMetal);
  if (!metals.length) {
    return null;
  }
  if (els.length === metals.length) {
    return els.length === 1
      ? "같은 금속 원자만 모아서는 새 물질이 되지 않아요. 다른 원소를 더해 보세요."
      : "이 비율의 합금은 아직 자료에 없어요. 실험으로 확인된 합금(금속 간 화합물)의 원자 구성만 만들 수 있어요. 비율을 바꾸거나 비금속을 섞어 보세요.";
  }
  const others = els.filter((e) => !isMetal(e));
  if (metals.length > 1) return "금속이 둘 이상 섞인 염은 알려진 물질 목록에 있는 것만 만들 수 있어요.";
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = Object.values(c).reduce(gcd, 0) || 1;
  if (Object.values(c).some((x) => x / g > 3 || g > 1)) return "이온 화합물은 금속과 음이온이 간단한 비율로 만나야 해요. 이 비율은 알려진 물질 목록에 없어요.";
  if (others.length === 1 && !["F", "Cl", "Br", "I", "O", "S"].includes(others[0])) return "이 원소는 금속과 짝을 이루는 단순한 음이온이 되기 어려워요.";
  if (others.length > 1) return "금속 하나에 음이온 원소가 셋 이상 섞인 염은 알려진 물질 목록에 있는 것만 만들 수 있어요.";
  if (metals.length === 2 && others.filter((e) => e !== "O" && e !== "H").length > 1) return "금속 둘과 서로 다른 음이온 여러 종류가 한꺼번에 섞인 염은 만들어지기 어려워요.";
  if (metals.length === 2 && others.includes("C") && others.length > 2) return "금속 둘에 탄산 이온과 다른 음이온이 함께 섞인 구성은 만들어지기 어려워요.";
  const bad = metals.filter((m) => !CATIONS[m]);
  const simple = !bad.length && others.every((e) => ANIONS[e]);
  const neg = simple ? others.reduce((t, e) => t + ANIONS[e] * c[e], 0) : 0;
  let charges: Record<string, number> | null = null;
  const rec = (i: number, cur: Record<string, number>, pos: number) => {
    if (charges) return;
    if (i === metals.length) { if (pos === neg) charges = { ...cur }; return; }
    for (const q of CATIONS[metals[i]]) rec(i + 1, { ...cur, [metals[i]]: q }, pos + q * c[metals[i]]);
  };
  if (simple) rec(0, {}, 0);
  if (!charges) {
    // 원자 하나짜리 이온만으로 안 맞으면 수산화·황산·질산 같은 여러 원자 이온으로 나누어 본다.
    const p = ionicPoly(c, CATIONS, isMetal);
    if (typeof p !== "string" && hasPolyIon(c) && others.length > 1) return p;
    if (bad.length) return `${bad.join(", ")}의 이온 전하 규칙은 아직 준비되지 않았어요.`;
    if (simple && !hasPolyIon(c)) {
      const lo = metals.reduce((t, m) => t + Math.min(...CATIONS[m]) * c[m], 0), hi = metals.reduce((t, m) => t + Math.max(...CATIONS[m]) * c[m], 0);
      return `전하가 맞지 않아요. 양이온 전하 합은 +${lo === hi ? lo : `${lo}~${hi}`}, 음이온 전하 합은 −${neg}예요. 이온 개수를 바꿔 보세요.`;
    }
    return typeof p === "string" ? p : "과산화·이황화 같은 특수한 이온은 알려진 물질 목록에 있는 것만 만들 수 있어요.";
  }
  const ch = charges as Record<string, number>;
  const cat = metals.flatMap((m) => Array<string>(c[m]).fill(m)), an = others.flatMap((e) => Array<string>(c[e]).fill(e));
  const seq: string[] = [];
  let ci = 0, ai = 0;
  while (ci < cat.length || ai < an.length) {
    const takeCat = ai >= an.length || (ci < cat.length && ci / cat.length <= ai / an.length);
    seq.push(takeCat ? cat[ci++] : an[ai++]);
  }
  const star = cat.length === 1 || an.length === 1;
  const center = cat.length === 1 ? cat[0] : an.length === 1 ? an[0] : "";
  const atoms: Atom[] = [], bonds: Bond[] = [];
  const chargeOf = (e: string) => (CATIONS[e] ? ch[e] : -ANIONS[e]);
  if (star) {
    const rest = seq.filter((e, i) => !(e === center && i === seq.indexOf(center)));
    atoms.push({ id: "a0", el: center, x: 0, y: 0, q: chargeOf(center) });
    rest.forEach((e, i) => {
      const ang = (i / rest.length) * 2 * Math.PI - Math.PI / 2;
      atoms.push({ id: `a${i + 1}`, el: e, x: +(1.9 * Math.cos(ang)).toFixed(3), y: +(1.9 * Math.sin(ang)).toFixed(3), q: chargeOf(e) });
      bonds.push({ a: "a0", b: `a${i + 1}`, order: 1, ionic: true });
    });
  } else {
    seq.forEach((e, i) => {
      atoms.push({ id: `a${i}`, el: e, x: i * 1.5, y: (i % 2) * 0.9, q: chargeOf(e) });
      if (i && Math.sign(chargeOf(e)) !== Math.sign(chargeOf(seq[i - 1]))) bonds.push({ a: `a${i - 1}`, b: `a${i}`, order: 1, ionic: true });
    });
  }
  const formula = [...metals.sort(), ...others.sort()].map((e) => e + (c[e] > 1 ? c[e] : "")).join("");
  const sub: Substance = {
    id: `v:${compKey(c)}`, name: "", formula, kind: "virtual", ionic: true, model: { atoms, bonds }, key: compKey(c),
    assess: { verdict: "candidate", checks: [
      { ok: true, title: "전하 균형", why: `양이온 ${metals.map((m) => ionName({ text: m, charge: ch[m] })).join(", ")}와 음이온의 전하 합이 0이에요.` },
      { ok: true, title: "이온 결합 조건", why: "금속과 전기 음성도가 큰 비금속(할로젠·산소·황·질소)의 조합이에요." },
    ] },
  };
  return sub;
}

/** 알려진 이온 화합물을 그릴 때 쓰는 이온 모형. 이온으로 나뉘지 않으면 null. */
export function ionModel(c: Record<string, number>): Model | null {
  const r = ionic(c);
  return r && typeof r !== "string" ? r.model : null;
}

/** 이 원자 구성이 알려진 실제 물질인지: 같은 구성이거나 그 정수배(12배까지). 조합 판정과 가상 물질 교체가 같은 기준을 쓴다. */
export function realOfComp(total: Record<string, number>): { s: Substance; k: number } | null {
  const exact = REAL_BY_COMP.get(compKey(total));
  if (exact) return { s: exact, k: 1 };
  for (let k = 2; k <= 12; k++) {
    if (Object.values(total).some((n) => n % k)) continue;
    const part = Object.fromEntries(Object.entries(total).map(([e, n]) => [e, n / k]));
    const s = REAL_BY_COMP.get(compKey(part));
    if (s) return { s, k };
  }
  return null;
}

/** 구성 키(C1H4)를 원소별 개수로 읽는다. */
export function countsOfKey(key: string): Record<string, number> {
  const c: Record<string, number> = {};
  for (const m of key.matchAll(/([A-Z][a-z]?)(\d+)/g)) c[m[1]] = +m[2];
  return c;
}

/** 가상 물질의 구성 키(C1H4)가 지금은 실제 물질이면 그 물질. */
export function realOfKey(key: string): { s: Substance; k: number } | null {
  const c = countsOfKey(key);
  return Object.keys(c).length ? realOfComp(c) : null;
}

/** 덩어리에 놓인 재료들을 한 번에 판정한다. */
export type Ctx = { discovered: readonly string[]; hints: boolean };
export function combine(items: Item[], virtuals: Record<string, Substance>, _ctx?: Ctx): Outcome {
  const merged: Record<string, number> = {};
  for (const s of items) merged[s.id] = (merged[s.id] ?? 0) + s.qty;
  const inputs = Object.entries(merged).map(([id, qty]) => ({ id, qty }));
  const fail = (reason: string, code?: string, rule?: string): Outcome => ({ type: "fail", inputs, reason, code, rule });
  const recipe = RECIPE_INDEX.get(recipeKey(merged));
  if (recipe) return { type: "real", recipe, inputs, products: recipe.products.map((p) => SUBSTANCES[p.id]) };
  if (inputs.length === 1 && inputs[0].id.length > 2) return fail("같은 물질만 모았어요. 다른 재료를 더해 보세요.", "same");
  const total: Record<string, number> = {};
  for (const [id, qty] of Object.entries(merged)) {
    const s = getSubstance(id, virtuals);
    if (!s) return fail("알 수 없는 재료가 있어요.", "unknown");
    for (const [el, n] of Object.entries(composition(s.model))) total[el] = (total[el] ?? 0) + n * qty;
  }
  const atoms = Object.values(total).reduce((a, b) => a + b, 0);

  const asReal = (s: Substance, k: number): Outcome => ({
    type: "real", inputs, products: [s],
    recipe: { id: `asm-${s.id}`, kind: "assembly", inputs: merged, products: [{ id: s.id, qty: k }] },
  });
  if (atoms === 1) return fail("원자 1개는 새 물질이 되지 않아요. 원소는 재료함에 이미 있어요. 다른 원자를 더해 보세요.", "one");
  const real = realOfComp(total);
  if (real) return asReal(real.s, real.k);
  if (atoms > MAX_ATOMS) return fail(`원자가 ${atoms}개예요. 알려진 물질이 아닌 새 구조는 한 덩어리 ${MAX_ATOMS}개까지만 판정해요. 알려진 물질의 원자 구성과 같으면 개수에 상관없이 알아봐요.`);
  const odd = sanityIssue(total);
  if (odd) {
    const ion = ionic(total);
    if (typeof ion === "string") return fail(ion, "build");
    if (!ion) return fail(`이 원자 구성으로는 현실적인 분자를 만들 수 없어요: ${odd.why}`, `sanity:${odd.code}`);
  }
  const v = virtualOf(total);
  if (typeof v === "string") return fail(v, "build");
  const fromAtomsOnly = inputs.every((i) => /^[A-Z][a-z]?$/.test(i.id));
  const known = virtuals[v.id];
  if (v.assess?.verdict === "unstable") {
    const bad = v.assess.checks.find((x) => !x.ok);
    return fail(`이 원자 구성으로는 현실적인 분자를 만들 수 없어요${bad?.why ? `: ${bad.why}` : "."}`, "structure", bad?.title);
  }
  return { type: "virtual", substance: named(known ? { ...known, assess: v.assess } : v), inputs, fromAtomsOnly };
}

const HALOGENS = ["F", "Cl", "Br", "I"];
export type SanityCode = "backbone" | "oxygen" | "heavyHalogen" | "halogen" | "exotic" | "noCH" | "hydrogen" | "oxygenC" | "halogenC";
/** 구조를 찾기 전에 원자 구성만으로 걸러내는 상식 검사. 어긋나면 종류와 이유 문장, 괜찮으면 null. */
export function sanityIssue(c: Record<string, number>): { code: SanityCode; why: string } | null {
  const n = (e: string) => c[e] ?? 0;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const nC = n("C"), nH = n("H"), nO = n("O");
  const hal = HALOGENS.reduce((a, e) => a + n(e), 0);
  const hetero = total - nC - nH - nO - hal;
  const no = (code: SanityCode, why: string) => ({ code, why });
  if (nC === 0 && total - nH - hal > 4) return no("backbone", "탄소 뼈대 없이 비탄소 원자가 너무 많이 모였어요. 이런 분자는 만들어지기 어려워요.");
  if (nO > 2 * nC + 3 * hetero + 1) return no("oxygen", "산소가 너무 많아요. 산소는 탄소나 다른 중심 원자에 붙어야 하는데 붙을 곳이 모자라요.");
  if (n("Br") + n("I") > Math.ceil((nC + hetero) / 3) + 1) return no("heavyHalogen", "브로민·아이오딘은 부피가 커서 이만큼 많이 붙일 수 없어요.");
  if (hal > 3 * (nC + hetero) + 3) return no("halogen", "할로젠 원자가 너무 많아요. 붙을 중심 원자가 모자라요.");
  const ORG = ["C", "H", "N", "O", "S", "P", "F", "Cl", "Br"];
  if (Object.keys(c).some((e) => !ORG.includes(e))) return no("exotic", "알려진 물질 목록에 없는 무기·희귀 원소 조합은 가상 물질로 인정하지 않아요.");
  if (nC === 0 || nH === 0) return no("noCH", "탄소와 수소가 모두 있는 유기물 구성만 가상 물질로 만들 수 있어요.");
  const X = hal, dbe = (2 * nC + 2 + n("N") + n("P") - nH - X) / 2;
  if (!Number.isInteger(dbe) || dbe < 0) return no("hydrogen", "수소 수가 탄소 수에 비해 맞지 않아요(수소가 너무 많거나 짝이 안 맞아요).");
  if (nO > nC + 1) return no("oxygenC", "산소가 탄소보다 너무 많아요.");
  if (hal > Math.ceil(nC / 2)) return no("halogenC", "할로젠이 탄소 수에 비해 너무 많이 붙었어요.");
  return null;
}
export const sanity = (c: Record<string, number>): string | null => sanityIssue(c)?.why ?? null;

/** 원자 구성으로 만드는 가상 물질 후보(이온 화합물 먼저). 안 되면 이유 문장. */
export function virtualOf(c: Record<string, number>): Substance | string {
  const v = ionic(c) ?? virtualFromComposition(c);
  return v;
}

/** 가상 물질 구성이 지금 규칙을 통과하는지 다시 따져 본다. 통과하면 null, 아니면 이유 문장. */
export function recheckVirtual(c: Record<string, number>): string | null {
  const odd = sanity(c);
  if (odd) {
    const ion = ionic(c);
    if (!ion || typeof ion === "string") return odd;
  }
  const v = virtualOf(c);
  if (typeof v === "string") return v;
  if (v.assess?.verdict === "unstable") return "구조 검사를 통과하지 못했어요.";
  return null;
}

/** 놓인 재료의 원자 구성 합. 알 수 없는 재료가 있으면 null. */
export function totalOf(items: Item[], virtuals: Record<string, Substance>): Record<string, number> | null {
  const total: Record<string, number> = {};
  for (const it of items) {
    const s = getSubstance(it.id, virtuals);
    if (!s) return null;
    for (const [el, n] of Object.entries(composition(s.model))) total[el] = (total[el] ?? 0) + n * it.qty;
  }
  return total;
}

export const displayName = (s: Substance) => s.name || `가상 물질 ${fmt(s.formula)}`;
