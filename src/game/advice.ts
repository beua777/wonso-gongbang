// 조합 불발 뒤에 "다음에 무엇을 바꿔 볼지"를 알려 준다.
// tipsFor: 실패 이유별 한두 문장(원자 구성에서 계산한 숫자 포함). nearby: 원자를 한두 개 바꿔 현재 규칙으로 실제 판정해 본 가까운 조합.
import { EL, type Substance, composition, fmt, hill } from "./chem";
import { isMetal } from "./elements";
import { ANIONS, CATIONS, type Item, type Outcome, displayName, realOfComp, sanity, virtualOf } from "./engine";

type Comp = Record<string, number>;
type Fail = Extract<Outcome, { type: "fail" }>;

const HAL = ["F", "Cl", "Br", "I"];
const ORG = ["C", "H", "N", "O", "S", "P", "F", "Cl", "Br"];
const nm = (e: string) => EL[e]?.name ?? e;
const sum = (c: Comp) => Object.values(c).reduce((a, b) => a + b, 0);
const num = (x: number) => x.toLocaleString("ko-KR");

const list = (els: string[]) => els.map(nm).join(", ");

export function totalOfInputs(inputs: Item[], get: (id: string) => Substance | undefined): Comp | null {
  const t: Comp = {};
  for (const it of inputs) {
    const s = get(it.id);
    if (!s) return null;
    for (const [e, n] of Object.entries(composition(s.model))) t[e] = (t[e] ?? 0) + n * it.qty;
  }
  return t;
}

/** 수소 개수를 어떻게 바꾸면 구조를 만들 수 있는지(불포화도가 0 이상의 정수가 되는 값). */
const hydrogenFix = (c: Comp): string => {
  const n = (e: string) => c[e] ?? 0;
  const hal = HAL.reduce((t, e) => t + n(e), 0);
  const base = 2 * n("C") + 2 + n("N") + n("P") - hal;
  const H = n("H");
  const ok = (h: number) => h >= 1 && h <= base && (base - h) % 2 === 0;
  const near = [...new Set([H - 1, H + 1, H - 2, H + 2, base])].filter(ok).sort((a, b) => Math.abs(a - H) - Math.abs(b - H) || a - b).slice(0, 2);
  const head = `지금 원자 구성에서는 수소를 ${num(base)}개까지 붙일 수 있고, 그보다 적게 붙이려면 2개씩 줄인 값(${num(base)}, ${num(base - 2)}, ${num(base - 4)}…)이어야 해요.`;
  if (!near.length) return `${head} 탄소를 더 넣어 보세요.`;
  const to = near.map((x) => `${num(x)}개`).join(" 또는 ");
  return `${head} 지금은 수소가 ${num(H)}개라서 ${to}로 바꿔 보세요.`;
};

const dbeOf = (c: Comp) => {
  const n = (e: string) => c[e] ?? 0;
  return (2 * n("C") + 2 + n("N") + n("P") - n("H") - HAL.reduce((t, e) => t + n(e), 0)) / 2;
};

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const PAIR = ["F", "Cl", "Br", "I", "O", "S"];

/** 금속이 든 구성의 실패 안내. 엔진(ionic)이 따지는 순서와 같다. */
function metalTip(c: Comp): string {
  const els = Object.keys(c);
  const metals = els.filter(isMetal);
  const others = els.filter((e) => !isMetal(e));
  if (!others.length) {
    return metals.length === 1
      ? `금속 원자만으로는 새 물질이 안 돼요. 염소·산소·황 같은 비금속을 더해 보세요. 예: ${nm(metals[0])} 1개 + 염소 1개.`
      : "합금은 실험으로 확인된 비율만 만들 수 있어요. 개수 비율을 바꿔 보거나 산소·염소 같은 비금속을 더해 보세요.";
  }
  if (metals.length > 1) return `금속이 ${metals.length}종류(${list(metals)})예요. 금속은 한 종류만 남기고 나머지는 빼 보세요.`;
  const m = metals[0];
  const g = Object.values(c).reduce(gcd, 0) || 1;
  if (els.some((e) => c[e] / g > 3)) return "금속과 비금속을 각각 3개 이하의 간단한 비율로 모아 보세요. 예: 1:1, 1:2, 2:1, 2:3.";
  if (g > 1) return `개수를 가장 간단한 비율로 줄여 보세요: ${els.map((e) => `${nm(e)} ${c[e] / g}개`).join(" + ")}.`;
  if (others.length > 1) return `금속과 짝짓는 비금속은 한 종류만 쓸 수 있어요. ${list(others)} 중에서 하나만 남겨 보세요.`;
  const a = others[0];
  if (!PAIR.includes(a)) return `${nm(m)}에 짝지을 수 있는 비금속은 플루오린·염소·브로민·아이오딘·산소·황이에요. ${nm(a)} 대신 이 중에서 골라 보세요.`;
  if (!CATIONS[m]) return `${nm(m)}의 이온 전하 규칙이 아직 없어요. 다른 금속으로 바꿔 보세요.`;
  const z = ANIONS[a];
  const opts = CATIONS[m].map((q) => { const d = gcd(q, z); return `${nm(m)} ${z / d}개 + ${nm(a)} ${q / d}개`; });
  return `${nm(m)} 이온은 +${CATIONS[m].join(" 또는 +")}, ${nm(a)} 이온은 −${z}라서 전하의 합이 0이 되려면 ${opts.join(" 또는 ")}처럼 맞춰야 해요.`;
}

function structureTip(rule: string | undefined, c: Comp): string {
  const dbe = dbeOf(c);
  const unsat = Number.isInteger(dbe) && dbe > 0 ? ` 이 구성은 고리와 이중·삼중 결합이 합쳐서 ${num(dbe)}개 필요해요. 수소를 2개 더할 때마다 하나씩 줄어요.` : "";
  switch (rule) {
    case "결합 자리": return "결합 자리가 안 맞아요. 수소나 할로젠 개수를 1~2개 바꿔서 다시 모아 보세요.";
    case "하나의 덩어리": return "원자들이 하나의 분자로 이어지지 않아요. 수소·할로젠(결합 자리가 1개뿐)을 줄이고 탄소 같은 뼈대 원자를 더해 보세요.";
    case "결합 종류": return `이중·삼중 결합을 만들 수 없는 짝이 끼어 있어요.${unsat} 수소를 더해 홑결합을 늘려 보세요.`;
    case "비탄소 결합": return "탄소·수소가 아닌 원자(질소·산소·황·인 등)끼리 붙는 결합이 필요한 구성이에요. 탄소를 더하거나 그런 원자를 줄여서 탄소 뼈대가 중심이 되게 해 보세요.";
    case "산소–산소 결합": return "산소끼리 붙어야 하는 구성이에요(과산화물은 허용하지 않아요). 산소를 줄이거나 탄소를 더해 보세요.";
    case "연속 이중 결합": return `이중 결합이 한 원자에서 연달아 생겨요.${unsat} 수소를 2개 더해 보세요.`;
    case "-OH 중복": return "한 탄소에 -OH가 몰려요. 산소를 줄이거나 탄소를 더해서 산소가 여러 탄소에 나뉘게 해 보세요.";
    case "고리 크기": return `3·4각 고리가 생겨요.${unsat} 수소를 2개 더해 보세요.`;
    case "다중 결합 수": return `이중·삼중 결합이 너무 많이 필요해요.${unsat} 수소를 더하거나 탄소를 더해 보세요.`;
    case "고리 개수": return `고리가 서로 얽힌 구조가 필요해요.${unsat} 수소를 2개 더해 보세요.`;
    case "분자 모양 뒤틀림": return `어떻게 이어도 결합이 심하게 뒤틀려요.${unsat} 수소를 더하거나 원자 수를 줄여 보세요.`;
    case "한 원자 둘레": return "한 탄소에 산소·질소가 지나치게 몰려요. 탄소를 더하거나 산소·질소를 줄여 보세요.";
    default: return `구조를 만들 수 없는 구성이에요.${unsat} 수소를 더하거나 원자 수를 줄여 보세요.`;
  }
}

/** 실패 이유에 맞는 다음 시도 안내(문장 1~2개). */
export function tipsFor(o: Fail, c: Comp): string[] {
  const n = (e: string) => c[e] ?? 0;
  const C = n("C"), H = n("H"), O = n("O");
  const hal = HAL.reduce((t, e) => t + n(e), 0);
  const total = sum(c);
  const hetero = total - C - H - O - hal;
  switch (o.code) {
    case "same": return ["원소나 다른 물질을 하나 더 놓고 조합해 보세요. 탄소·수소·산소처럼 처음부터 쓰는 원소로 시작하면 쉬워요."];
    case "unknown": return ["재료함이나 도감에 있는 물질로 다시 놓아 보세요."];
    case "one": return ["원자가 한 개뿐이에요. 다른 원소를 더해 원자를 3개 이상 모아 보세요. 예: 수소 2개 + 산소 1개."];
    case "sanity:backbone": return [`탄소가 없고, 수소·할로젠을 뺀 원자가 ${num(total - H - hal)}개예요. 탄소를 1개 이상 더하거나 그 원자를 4개 이하로 줄여 보세요.`];
    case "sanity:oxygen": {
      const allow = 2 * C + 3 * hetero + 1, needC = Math.ceil((O - 3 * hetero - 1) / 2);
      return [`산소가 ${num(O)}개예요. 이 구성에서는 산소를 ${num(allow)}개 이하로 줄이거나, 탄소를 ${num(needC)}개 이상으로 늘려 보세요.`];
    }
    case "sanity:heavyHalogen": return [`브로민·아이오딘은 부피가 커요. 합쳐서 ${num(Math.ceil((C + hetero) / 3) + 1)}개 이하로 줄이거나 탄소를 더해 보세요.`];
    case "sanity:halogen": return [`할로젠이 ${num(hal)}개예요. ${num(3 * (C + hetero) + 3)}개 이하로 줄이거나 탄소를 더해 보세요.`];
    case "sanity:exotic": {
      const odd = Object.keys(c).filter((e) => !ORG.includes(e));
      return [`가상 물질로 만들 수 있는 원소는 탄소·수소·질소·산소·황·인·플루오린·염소·브로민이에요. ${list(odd)} 원자를 빼 보세요. 금속이라면 염소·산소·황 같은 비금속 한 가지와 짝지어 이온 화합물로 만들어 볼 수 있어요.`];
    }
    case "sanity:noCH": return [`${C === 0 && H === 0 ? "탄소와 수소를" : C === 0 ? "탄소를" : "수소를"} 더해 보세요. 탄소와 수소가 모두 있어야 가상 물질로 만들 수 있어요.`];
    case "sanity:hydrogen": return [hydrogenFix(c)];
    case "sanity:oxygenC": return [`산소가 ${num(O)}개예요. 산소를 ${num(C + 1)}개 이하로 줄이거나 탄소를 ${num(O - 1)}개 이상으로 늘려 보세요.`];
    case "sanity:halogenC": return [`할로젠이 ${num(hal)}개예요. ${num(Math.ceil(C / 2))}개 이하로 줄이거나 탄소를 ${num(2 * hal - 1)}개 이상으로 늘려 보세요.`];
    case "structure": return [structureTip(o.rule, c)];
    case "build": {
      const metals = Object.keys(c).filter(isMetal);
      if (metals.length) return [metalTip(c)];
      if (total < 3) return ["원자를 3개 이상 모아 보세요."];
      if (Object.keys(c).length < 2) return ["서로 다른 원소를 섞어 보세요."];
      return ["결합 규칙이 없는 원소가 들어 있어요. 탄소·수소·산소·질소 같은 기본 원소로 바꿔 보세요."];
    }
    default: return [];
  }
}

export type Try = { change: string; formula: string; kind: "real" | "virtual"; name: string };

const WEIGHT: Record<string, number> = { H: 1, O: 1.2, C: 1.4 };

function describeChange(d: Comp): string {
  const up = Object.entries(d).filter(([, k]) => k > 0).map(([e, k]) => `${nm(e)} ${k}개 더`);
  const down = Object.entries(d).filter(([, k]) => k < 0).map(([e, k]) => `${nm(e)} ${-k}개 덜`);
  return [...up, ...down].join(", ");
}

const shorten = (s: string) => (s.length > 30 ? `${s.slice(0, 28)}…` : s);

/**
 * 원자를 한두 개 바꾼 조합을 현재 판정(알려진 물질 → 가상 물질 규칙)으로 직접 따져 본다.
 * 알려진 물질은 표 조회라 빠르고, 가상 물질은 구조를 만들어 봐야 해서 몇 개만 시도한다.
 */
export function nearby(total: Comp, limit = 3): Try[] {
  if (sum(total) > 60) return [];
  const els = [...new Set(["H", "O", "C", ...Object.keys(total)])].filter((e) => e in total || e === "H" || e === "C");
  const vecs: { d: Comp; dist: number; w: number }[] = [];
  const rec = (i: number, d: Comp, dist: number, w: number) => {
    if (i === els.length) {
      if (dist) vecs.push({ d: { ...d }, dist, w });
      return;
    }
    const e = els[i];
    for (let k = -2; k <= 2; k++) {
      const nd = dist + Math.abs(k);
      if (nd > 3 || (total[e] ?? 0) + k < 0) continue;
      if (k) d[e] = k;
      else delete d[e];
      rec(i + 1, d, nd, w + Math.abs(k) * (WEIGHT[e] ?? 1.6));
    }
    delete d[e];
  };
  rec(0, {}, 0, 0);
  vecs.sort((a, b) => a.dist - b.dist || a.w - b.w);

  const out: (Try & { dist: number })[] = [];
  const seen = new Set<string>();
  const pending: { comp: Comp; d: Comp; dist: number }[] = [];
  for (const v of vecs) {
    const comp: Comp = { ...total };
    for (const [e, k] of Object.entries(v.d)) {
      comp[e] = (comp[e] ?? 0) + k;
      if (comp[e] === 0) delete comp[e];
    }
    if (Object.keys(comp).length < 2 || sum(comp) < 2) continue;
    const real = realOfComp(comp);
    if (real) {
      if (real.k !== 1 || seen.has(real.s.id)) continue;
      seen.add(real.s.id);
      out.push({ change: describeChange(v.d), formula: fmt(hill(comp)), kind: "real", name: shorten(displayName(real.s)), dist: v.dist });
      continue;
    }
    if (Object.keys(comp).some(isMetal) || !sanity(comp)) pending.push({ comp, d: v.d, dist: v.dist });
  }

  const t0 = performance.now();
  let tried = 0;
  const closest = out.length ? out[Math.min(out.length, limit) - 1].dist : 4;
  for (const p of pending) {
    if (tried >= 4 || performance.now() - t0 > 900 || p.dist > closest) break;
    tried++;
    const v = virtualOf(p.comp);
    if (typeof v === "string" || v.assess?.verdict === "unstable") continue;
    out.push({ change: describeChange(p.d), formula: fmt(hill(p.comp)), kind: "virtual", name: `가상 물질 ${fmt(hill(p.comp))}`, dist: p.dist });
  }
  const hangul = (t: Try) => (/[가-힣]/.test(t.name) ? 0 : 1);
  out.sort((a, b) => a.dist - b.dist || (a.kind === b.kind ? 0 : a.kind === "real" ? -1 : 1) || hangul(a) - hangul(b));
  return out.slice(0, limit).map(({ dist: _d, ...t }) => t);
}

export const countText = (c: Comp) => fmt(hill(c));
