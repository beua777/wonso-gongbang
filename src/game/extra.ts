import { useSyncExternalStore } from "react";
import { declutter } from "./declutter";
import type { Art, Atom, Bond, Model, Substance } from "./chem";
import { EL, compKey } from "./chem";
import { applyKoNames } from "./ko-names";
import { REAL_BY_COMP, SUBSTANCES, putSubstance, substanceList } from "./data";
import { ionModel } from "./engine";
import { parseFormula as readFormula } from "./formula";
import { compOfScan, formulaKey, hillIfAlphabetical, scan } from "./fastkey";

/**
 * extra.tsv: 위키데이터에서 모은 화학 자료 중 구조와 분자식이 서로 맞는 중성 분자.
 * 한 줄이 물질 하나: 위키데이터 번호, 이름, 분자식, 설명, 원자(기호,x,y,수소 수,전하), 결합(a-b, a=b, a#b).
 * 수소 좌표는 저장하지 않고 몸체 원자 둘레의 빈 각도에 나눠 놓는다. 첫 화면을 막지 않으려고 따로 불러온다.
 */
const BOND_LEN = 1.2;
const HANGUL = /[가-힣]/;
const NOTE = "공개 화학 자료에서 구조와 분자식을 맞춰 본 물질이에요. 같은 원자 구성의 다른 구조(이성질체)도 있을 수 있어요.";

function parseFormula(f: string): Record<string, number> {
  const c: Record<string, number> = {};
  for (const m of f.matchAll(/([A-Z][a-z]?)(\d*)/g)) c[m[1]] = (c[m[1]] ?? 0) + (m[2] ? +m[2] : 1);
  return c;
}

/** 큰 목록을 합치는 동안 화면이 멈추지 않게, 일정 시간마다 브라우저에 차례를 돌려준다(합치는 순서와 결과는 그대로). */
const SLICE_MS = 10;
let sliceEnd = 0;
let rows = 0;
/** 128줄마다 한 번 시계를 보고, 정한 시간이 지났으면 true. 그러면 `await pause()`로 쉬어 간다. */
export const tired = () => (++rows & 127) === 0 && performance.now() >= sliceEnd;
function yieldMain(): Promise<void> {
  if (typeof MessageChannel !== "function") return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
    ch.port2.postMessage(0);
  });
}
export async function pause() {
  await yieldMain();
  sliceEnd = performance.now() + SLICE_MS;
}
/** 다음 `tired()`가 지금부터 SLICE_MS 동안은 false를 돌려주도록 시계를 맞춘다. */
export const startSlice = () => { sliceEnd = performance.now() + SLICE_MS; };

/** 이미 있는 물질 이름(소문자). 이름이 겹치면 번호를 붙여 구분하는 목록들이 한 벌을 이어 쓰고, 다 불러오면 버린다. */
let usedSet: Set<string> | null = null;
async function usedNames(): Promise<Set<string>> {
  if (!usedSet) {
    const set = new Set<string>();
    const all = substanceList();
    const count = all.length;
    startSlice();
    for (let i = 0; i < count; i++) {
      set.add(all[i].name.toLowerCase());
      if (tired()) await pause();
    }
    usedSet = set;
  }
  return usedSet;
}

function decode(atomsS: string, bondsS: string): { atoms: Atom[]; bonds: Bond[] } {
  const atoms: Atom[] = [];
  const hs: number[] = [];
  atomsS.split(" ").forEach((t, i) => {
    const [el, x, y, h, q] = t.split(",");
    atoms.push({ id: `a${i}`, el, x: +x, y: +y, ...(q ? { q: +q } : {}) });
    hs.push(h ? +h : 0);
  });
  const bonds: Bond[] = bondsS
    ? bondsS.split(" ").map((t) => {
        const m = /^(\d+)([-=#])(\d+)$/.exec(t)!;
        return { a: `a${m[1]}`, b: `a${m[3]}`, order: (m[2] === "#" ? 3 : m[2] === "=" ? 2 : 1) as 1 | 2 | 3 };
      })
    : [];

  const nbr: number[][] = atoms.map(() => []);
  for (const b of bonds) {
    const i = +b.a.slice(1), j = +b.b.slice(1);
    nbr[i].push(j);
    nbr[j].push(i);
  }
  const heavy = atoms.length;
  for (let i = 0; i < heavy; i++) {
    const k = hs[i];
    if (!k) continue;
    const a = atoms[i];
    const angs = nbr[i].map((j) => Math.atan2(atoms[j].y - a.y, atoms[j].x - a.x)).sort((p, q) => p - q);
    const at: number[] = [];
    if (angs.length === 0) {
      for (let t = 0; t < k; t++) at.push(-Math.PI / 2 + (2 * Math.PI * t) / k);
    } else {
      const gaps = angs.map((from, g) => ({ from, size: (g + 1 < angs.length ? angs[g + 1] : angs[0] + 2 * Math.PI) - from, n: 0 }));
      for (let t = 0; t < k; t++) {
        let best = 0;
        for (let g = 1; g < gaps.length; g++) if (gaps[g].size / (gaps[g].n + 2) > gaps[best].size / (gaps[best].n + 2)) best = g;
        gaps[best].n++;
      }
      for (const g of gaps) for (let t = 1; t <= g.n; t++) at.push(g.from + (g.size * t) / (g.n + 1));
    }
    at.forEach((th, t) => {
      const id = `h${i}_${t}`;
      atoms.push({ id, el: "H", x: a.x + BOND_LEN * Math.cos(th), y: a.y + BOND_LEN * Math.sin(th) });
      bonds.push({ a: a.id, b: id, order: 1 });
    });
  }
  return { atoms: declutter(atoms, bonds), bonds };
}

function lazy(row: string[]): Substance {
  const [qid, name, formula, note, atomsS, bondsS] = row;
  const korean = HANGUL.test(name);
  const own = note && !/[.!?]$/.test(note) ? `${note}.` : note;
  const blurb = [own, NOTE, korean ? "" : "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요."].filter(Boolean).join(" ");
  return build(`w${qid}`, name, formula, blurb, atomsS, bondsS);
}

function build(id: string, name: string, formula: string, blurb: string, atomsS: string, bondsS: string): Substance {
  const s = { id, name, formula, kind: "real", blurb } as Substance;
  let built: { atoms: Atom[]; bonds: Bond[] } | undefined;
  const get = () => (built ??= decode(atomsS, bondsS));
  Object.defineProperty(s, "model", { get, enumerable: true });
  Object.defineProperty(s, "cardIds", {
    get: () => (get().atoms.length > 30 ? get().atoms.filter((a) => a.el !== "H").map((a) => a.id) : undefined),
    enumerable: true,
  });
  return s;
}

function macroOf(id: string, name: string, formula: string, blurb: string): Substance {
  return { id, name, formula, kind: "real", macro: true, blurb, model: { atoms: [], bonds: [], comp: parseFormula(formula) } };
}

const INORG_NOTE: Record<string, string> = {
  i: "공개 화학 자료(위키데이터·PubChem)에서 분자식을 확인한 실제 물질이에요. 그림은 원자를 이온으로 나누어 놓은 단순 모형이고, 실제 결정 구조와는 달라요.",
  c: "공개 화학 자료(위키데이터·PubChem)에서 분자식을 확인한 실제 물질이에요. 이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요.",
  s: "공개 화학 자료(위키데이터·PubChem)에서 구조와 분자식을 확인한 실제 물질이에요. 같은 원자 구성의 다른 구조(이성질체)도 있을 수 있어요.",
  x: "이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요.",
};

/**
 * inorg.tsv: 위키데이터·위키백과에서 모은 물질 중 PubChem으로 분자식을 확인한 것(구조 자료가 없거나 염·수화물이라 extra.tsv에 못 들어간 물질).
 * 한 줄: 번호, 이름, 화학식(표시용, 괄호·점 가능), 설명, 방식(i 이온 모형 / c 원자 구성만 / s 구조 / x 직접 쓴 항목), 원자, 결합, 알아 둘 점.
 * i는 그릴 때 원자 구성을 이온으로 나누어 모형을 만든다(가상 물질 판정과 같은 규칙).
 */
function inorgOf(row: string[], notes: Record<string, string> = INORG_NOTE): { s: Substance; comp: Record<string, number> } | null {
  const [id, name, formula, note, mode, atomsS = "", bondsS = "", caveat = ""] = row;
  const comp = readFormula(formula);
  if (typeof comp === "string") return null;
  const own = note && !/[.!?]$/.test(note) ? `${note}.` : note;
  const blurb = [own, notes[mode], HANGUL.test(name) ? "" : "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요."].filter(Boolean).join(" ");
  if (mode === "s") {
    const s = build(id, name, formula, blurb, atomsS, bondsS);
    if (caveat) s.caveat = caveat;
    return { s, comp };
  }
  if (mode === "x") return { s: { id, name, formula, kind: "real", macro: true, blurb, ...(caveat ? { caveat } : {}), model: { atoms: [], bonds: [], comp } }, comp };
  if (mode === "i") {
    const s = { id, name, formula, kind: "real", ionic: true, blurb } as Substance;
    let built: Model | undefined;
    Object.defineProperty(s, "model", { get: () => (built ??= { ...(ionModel(comp) ?? { atoms: [], bonds: [] }), comp }), enumerable: true });
    return { s, comp };
  }
  return { s: { id, name, formula, kind: "real", macro: true, blurb, model: { atoms: [], bonds: [], comp } }, comp };
}

async function mergeInorg(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = inorgOf(line.split("\t"));
    if (!r) continue;
    const key = compKey(r.comp);
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(key)) continue;
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(key, r.s);
  }
}

const PUBCHEM_NOTE: Record<string, string> = {
  s: "PubChem에서 구조와 분자식을 확인한 실제 물질이에요. 같은 원자 구성의 다른 구조(이성질체)도 있을 수 있어요.",
  i: "PubChem에서 분자식을 확인한 실제 물질이에요. 그림은 원자를 이온으로 나누어 놓은 단순 모형이고, 실제 결정 구조와는 달라요.",
  c: "PubChem에서 분자식을 확인한 실제 물질이에요. 염이나 착물이라서 이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요.",
};

/**
 * pubchem.tsv: 연구실에서 자주 쓰는 시약·전해질·염료 등. 이름으로 PubChem을 찾아 이름과 분자식이 맞는 것만 넣었고,
 * ChEBI에 같은 물질이 있으면 분자식을 한 번 더 맞춰 봤다(마지막 칸에 ChEBI 번호).
 * 한 줄: PubChem 번호, 이름, 화학식(표시용), 설명, 방식(s 구조 / i 이온 모형 / c 원자 구성만), 원자, 결합, 알아 둘 점, ChEBI 번호.
 */
function pubchemOf(row: string[]): { s: Substance; comp: Record<string, number> } | null {
  const [cid, name, formula, note, mode, atomsS = "", bondsS = "", caveat = "", chebi = ""] = row;
  const own = [note, chebi ? `ChEBI(CHEBI:${chebi})에 올라 있는 같은 물질과도 분자식을 맞춰 봤고, 같았어요.` : ""].filter(Boolean).join(" ");
  const r = inorgOf([`u${cid}`, name, formula, own, mode, atomsS, bondsS, caveat], PUBCHEM_NOTE);
  if (r) r.s.source = { label: `PubChem CID ${cid}`, url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}` };
  return r;
}

async function mergePubchem(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = pubchemOf(line.split("\t"));
    if (!r) continue;
    const key = compKey(r.comp);
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(key)) continue;
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(key, r.s);
  }
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const MINERAL_CAVEAT = "광물의 화학식은 이상적인 조성식이에요. 실제 광물에는 철·망가니즈·플루오린 같은 원소가 조금씩 섞여 있어서 시료마다 조성이 달라요.";
const MINERAL_SRC: Record<string, string> = {
  w: "위키데이터에 적힌 화학식을 웹미네랄(Webmineral) 광물 자료와 맞춰 봤고, 조성이 같았어요.",
  a: "웹미네랄(Webmineral) 광물 자료는 원소가 서로 바뀔 수 있는 자리를 여러 가지로 적어 두는데, 위키데이터에 적힌 화학식이 그중 한 가지 조성과 같았어요.",
  p: "웹미네랄(Webmineral) 광물 자료의 화학식과 PubChem의 분자식이 서로 같아요.",
  k: "웹미네랄(Webmineral) 광물 자료의 화학식과 영어 위키백과 문서의 화학식이 같은 조성이에요.",
  i: "위키데이터에 ‘IMA 광물 목록’을 출처로 적어 둔 화학식이에요. 다른 자료와는 맞춰 보지 못했어요.",
  r: "위키데이터에 ‘RRUFF’ 광물 자료를 출처로 적어 둔 화학식이에요. 다른 자료와는 맞춰 보지 못했어요.",
  e: "이 화학식은 2025년 유럽광물학저널(EJM)의 엘바이트 신기준표본 논문에 실린 이상 화학식, PubChem(번호 172866797)의 분자식과 같아요.",
};

/**
 * mineral.tsv: 광물. 한 줄: 번호, 이름, 화학식(표시용), 영어 이름, 확인한 자료(w 위키데이터=웹미네랄 / a 웹미네랄의 여러 조성 중 하나와 일치 / p 웹미네랄=PubChem / k 웹미네랄=영어 위키백과 / i IMA 광물 목록 / r RRUFF / e 직접 확인), 같은 조성식의 다른 광물('|'로 구분), 알아 둘 점(없으면 기본 문구), 설명.
 * 구조 그림 없이 원자 구성만 쓴다. 소수 개수는 정수로 맞춘 뒤 가장 작은 정수비로 줄여 둔다(그래야 몇 배로 적어도 알아본다).
 * 화학식은 위키데이터의 값을 웹미네랄 자료(조성 일치) 또는 IMA 광물 목록 출처 표시와 전하 균형 검사로 거른 것만 넣었다.
 */
function mineralOf(row: string[]): { s: Substance; comp: Record<string, number> } | null {
  const [id, name, formula, english, source, others = "", caveat = "", desc = ""] = row;
  const comp = readFormula(formula);
  if (typeof comp === "string") return null;
  const g = Object.values(comp).reduce(gcd, 0);
  const red = Object.fromEntries(Object.entries(comp).map(([e, n]) => [e, n / g]));
  const blurb = [
    "광물이에요. 구조 그림 없이 이상적인 조성식(원자 구성)만 알려져 있어요.",
    desc,
    `영어 이름: ${english}.`,
    MINERAL_SRC[source],
    others ? `같은 조성식으로 적히는 다른 광물(${others.split("|").join(", ")})은 구분하지 않고 하나만 보여 줘요.` : "",
    HANGUL.test(name) ? "" : "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요.",
  ].filter(Boolean).join(" ");
  return { s: { id, name, formula, kind: "real", macro: true, blurb, caveat: caveat || MINERAL_CAVEAT, model: { atoms: [], bonds: [], comp: red, tag: "광물" } }, comp: red };
}

async function mergeMineral(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = mineralOf(line.split("\t"));
    if (!r) continue;
    const key = compKey(r.comp);
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(key)) continue;
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(key, r.s);
  }
}

/**
 * alloy.tsv: 합금(금속 간 화합물 포함). Materials Project(CC BY 4.0) 2025-09-25 자료 중 실험으로 밝혀진 결정 구조(ICSD)와 맞춘 조성으로,
 * 금속끼리 또는 금속에 규소·저마늄·안티모니가 섞인 것. 한 줄: MP 번호, 화학식(MP 표기대로 전기 음성도가 낮은 원소부터, 이름도 같은 순서), 공간군, ICSD 건수, Pauling File 건수,
 * 에너지 위 거리(meV/원자), 같은 조성에서 공간군이 다른 항목 수. 구조 그림 없이 원자 구성만 쓴다(광물과 같은 방식).
 * 파일은 영문·숫자만 쓰고 이름·설명은 여기서 만든다. 계산상 안정성이 낮거나(0.2 eV/원자 초과) GNoME 유래뿐인 조성은 넣지 않았다.
 */
const ALLOY_LICENSE = { label: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };
const ALLOY_CHANGES = "조성만 가져와 가장 작은 정수비로 적었어요. 인용: Jain 외, APL Materials 1, 011002 (2013)";
const ALLOY_CAVEAT = "실제 합금은 이 비율 근처에서 조성이 연속으로 달라질 수 있어요(고용체). 이 조성식은 결정 구조가 실험으로 보고된 이상적인 비율이고, 같은 조성이어도 온도·압력에 따라 결정 구조가 달라질 수 있어요.";
const SUBDIGIT = "₀₁₂₃₄₅₆₇₈₉";
const sgText = (sg: string) => sg.replace(/_(\d)/g, (_, d: string) => SUBDIGIT[+d]);

function alloyOf(row: string[]): { s: Substance; comp: Record<string, number> } | null {
  const [num, formula, sg, icsd, pf, mev, others] = row;
  if (!/^(?:[A-Z][a-z]?\d*)+$/.test(formula)) return null;
  const comp = parseFormula(formula);
  const name = `${Object.keys(comp).map((e) => EL[e]?.name ?? e).join("-")} 합금`;
  const s: Substance = { id: `y${num}`, name, formula, kind: "real", macro: true, model: { atoms: [], bonds: [], comp, tag: "합금" } };
  Object.defineProperty(s, "blurb", {
    get: () => [
      "금속끼리(또는 금속에 규소·저마늄·안티모니가 섞여) 일정한 비율로 결정을 이루는 합금, 곧 금속 간 화합물의 조성식이에요. 이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요.",
      `Materials Project에서 실험으로 밝혀진 결정 구조(ICSD ${icsd}건${+pf ? `, Pauling File ${pf}건` : ""})와 맞춘 조성이고, 공간군은 ${sgText(sg)}이에요.`,
      +others ? `같은 조성에서 공간군이 다른 결정 구조가 ${others}가지 더 보고돼 있지만 구분하지 않고 하나만 보여 줘요.` : "",
      `계산상 안정성 지표(에너지 위 거리)는 ${mev} meV/원자이고, 0에 가까울수록 계산상 안정해요.`,
      "한국어 이름이 따로 없어서 원소 이름으로 붙였어요.",
    ].filter(Boolean).join(" "),
    enumerable: true,
  });
  Object.defineProperty(s, "caveat", {
    get: () => (+mev > 100 ? `${ALLOY_CAVEAT} 계산에서는 같은 원소로 만들 수 있는 더 안정한 조합보다 에너지가 ${mev} meV/원자 높게 나와서, 고온·고압에서 얻는 상이거나 계산 오차일 수 있어요.` : ALLOY_CAVEAT),
    enumerable: true,
  });
  Object.defineProperty(s, "source", {
    get: () => ({ label: `Materials Project mp-${num}`, url: `https://next-gen.materialsproject.org/materials/mp-${num}`, license: ALLOY_LICENSE, changes: ALLOY_CHANGES }),
    enumerable: true,
  });
  return { s, comp };
}

async function mergeAlloy(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = alloyOf(line.split("\t"));
    if (!r) continue;
    const key = compKey(r.comp);
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(key)) continue;
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(key, r.s);
  }
}

/**
 * chebi.tsv: ChEBI(EMBL-EBI, CC BY 4.0)의 별 3개(담당자 확인) 항목 중, 구조에서 센 원자 구성 = ChEBI 분자식 = PubChem 분자식이 모두 맞는 중성 단일 물질.
 * 한 줄: ChEBI 번호, 영어 이름, 분자식, PubChem 번호, 원자(기호,x,y,수소 수,전하), 결합. 같은 원자 구성은 대표 하나만 넣었다.
 * 큰 글자 집합을 한 글자열에 섞지 않으려고 파일은 영문·숫자만 쓰고, 한국어 이름은 아래 표에 따로 둔다(위키데이터 한국어 이름).
 */
const CHEBI_KO: Record<string, string> = {
  "5959": "이르베사르탄", "6827": "메티실린", "9434": "텔미사르탄", "28134": "아멜라이드", "28646": "아멜린", "30621": "삼산화 이비소", "30857": "셀레노펜", "31701": "이오비트리돌",
  "31905": "니코란딜", "37173": "실란올", "38053": "헵타진", "53218": "메틸렌 디페닐 디이소시아네이트", "64355": "포사코나졸", "82720": "엠파글리플로진", "142784": "피리플루퀴나존", "167204": "모사프리드",
  // chebi2.tsv: 위키데이터에 같은 ChEBI 번호로 한국어 이름이 있는 것
  "3306": "칼시토닌", "9195": "소만", "31717": "이오버솔", "55346": "아니둘라펀진", "75431": "그렐린", "94810": "프란루카스트", "134731": "제미글립틴", "135793": "바니디핀", "136044": "피마사르탄", "230936": "하이프로멜로스",
};
const KEEP_LOWER = new Set(["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "theta", "iota", "kappa", "lambda", "sigma", "omega", "trans", "meso", "endo", "exo", "anti", "syn", "allo", "scyllo", "chiro", "tert", "threo", "erythro"]);
/** ChEBI 이름은 모두 소문자로 시작한다. 보통 낱말이면 첫 글자를 대문자로, 접두 기호(alpha-, tert-, p- 등)나 dTDP 같은 표기는 그대로 둔다. */
function cap(n: string): string {
  const w = /^[a-z]+/.exec(n)?.[0];
  return !w || w.length < 4 || KEEP_LOWER.has(w) ? n : n[0].toUpperCase() + n.slice(1);
}
const CHEBI_NOTE =
  "ChEBI(유럽 생물정보학 연구소의 화학 사전)에서 담당자가 직접 확인한 항목이에요. ChEBI에는 이름을 붙이려고 정리한 이론상 화합물도 들어 있어서, 실제로 쉽게 구할 수 있는 물질이라는 뜻은 아니에요. 같은 원자 구성의 ChEBI 항목이 여럿이면 위키백과·DrugBank·KEGG 같은 다른 자료와 더 많이 연결된 하나만 골랐고, 다른 구조(이성질체)도 있을 수 있어요.";

const CHEBI_LICENSE = { label: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/" };
const CHEBI_CHANGES = "원자 좌표와 수소 위치는 이 앱에서 다시 배치했어요.";
const chebiFull = (num: string, en: string) => CHEBI_KO[num] ?? cap(en);

const SHORT_SPLITS: [number, number][] = [[28, 17], [20, 25], [34, 11], [14, 31], [40, 5]];
const shortUsed = new Set<string>();
/** 긴 이름은 앞뒤만 남긴다. 서로 다른 물질의 줄인 이름이 같아지면 자르는 위치를 바꿔서 구분되게 한다. */
function shorten(full: string, num: string): string {
  if (full.length <= 48) return full;
  for (const [a, b] of SHORT_SPLITS) {
    const t = `${full.slice(0, a)}…${full.slice(-b)}`;
    if (!shortUsed.has(t.toLowerCase())) { shortUsed.add(t.toLowerCase()); return t; }
  }
  return `${full.slice(0, 22)}…${full.slice(-14)} (${num})`;
}

/** 설명 글과 출처는 8천 개가 넘어서 미리 만들어 두지 않고, 화면에서 열 때 만든다. */
function chebiOf(row: string[]): { s: Substance; key: string } {
  const [num, en, formula, cid, atomsS, bondsS] = row;
  const full = chebiFull(num, en);
  const s = build(`c${num}`, shorten(full, num), formula, "", atomsS, bondsS);
  Object.defineProperty(s, "blurb", {
    get: () => {
      const f = chebiFull(num, en);
      return [
        `ChEBI 번호 CHEBI:${num}의 구조와 분자식을 PubChem(번호 ${cid})의 분자식과 맞춰 봤고, 같았어요.`,
        CHEBI_NOTE,
        CHEBI_KO[num] ? `영어 이름: ${en}.` : f.length > 48 ? `전체 이름: ${f}.` : "",
        CHEBI_KO[num] ? "" : "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요.",
      ].filter(Boolean).join(" ");
    },
    enumerable: true,
  });
  Object.defineProperty(s, "source", {
    get: () => ({ label: `ChEBI CHEBI:${num}`, url: `https://www.ebi.ac.uk/chebi/CHEBI:${num}`, license: CHEBI_LICENSE, changes: CHEBI_CHANGES }),
    enumerable: true,
  });
  return { s, key: compKey(parseFormula(formula)) };
}

async function mergeChebi(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = chebiOf(line.split("\t"));
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(r.key)) continue;
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(r.key, r.s);
  }
}

/**
 * chebi2.tsv: ChEBI 전체(별 2·3개) 중 chebi.tsv에 없는 원자 구성의 중성 단일 물질. 구조에서 센 원자 구성 = ChEBI 분자식 = PubChem 분자식이 모두 맞는 것만 넣었고,
 * 같은 원자 구성은 대표 하나만(별 3개·다른 자료와 연결이 많은 것 우선) 넣었다. 구조 그림 없이 원자 구성만 쓴다(광물·합금과 같은 방식).
 * 한 줄: ChEBI 번호, 영어 이름, 분자식, PubChem 번호, 분류(ChEBI 상위 항목, | 로 구분), 역할(ChEBI의 has role, | 로 구분), 별 수. 파일은 영문·숫자만 쓴다.
 * 설명에는 ChEBI에 적힌 분류와 역할만 영어 그대로 옮기고, 그 밖의 성질(녹는점·독성 등)은 쓰지 않는다.
 */
const CHEBI2_NOTE = "이름을 붙이려고 정리한 이론상 화합물도 ChEBI에는 들어 있어서, 실제로 쉽게 구할 수 있는 물질이라는 뜻은 아니에요. 같은 원자 구성의 다른 구조(이성질체)는 구분하지 않아요.";
const CHEBI2_CHANGES = "분자식과 분류·역할을 가져와 이 앱의 원자 구성 판정에 맞게 정리했어요(구조 그림은 쓰지 않아요).";
function chebi2Of(row: string[]): { s: Substance; key: string } {
  const [num, en, formula, cid, cls = "", rol = "", star = ""] = row;
  const comp = parseFormula(formula);
  const full = chebiFull(num, en);
  const s: Substance = { id: `c${num}`, name: shorten(full, num), formula, kind: "real", macro: true, model: { atoms: [], bonds: [], comp, tag: "ChEBI 화합물" } };
  Object.defineProperty(s, "blurb", {
    get: () => [
      `ChEBI 번호 CHEBI:${num}에 올라 있는 화합물이에요. ChEBI에 실린 구조에서 센 원자 구성과 ChEBI·PubChem(번호 ${cid})의 분자식이 모두 같아요. 이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요.`,
      cls ? `ChEBI 분류: ${cls.split("|").join(", ")}.` : "",
      rol ? `ChEBI에 적힌 역할: ${rol.split("|").join(", ")}.` : "",
      !cls && !rol ? "ChEBI에 분류와 역할이 적혀 있지 않아요." : "",
      star === "3" ? "ChEBI 담당자가 직접 확인한 항목이에요." : "ChEBI 담당자가 직접 확인한 항목은 아니고, 다른 자료에서 가져와 올린 항목이에요.",
      CHEBI2_NOTE,
      CHEBI_KO[num] ? `영어 이름: ${en}.` : full.length > 48 ? `전체 이름: ${full}.` : "",
      CHEBI_KO[num] ? "" : "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요.",
    ].filter(Boolean).join(" "),
    enumerable: true,
  });
  Object.defineProperty(s, "source", {
    get: () => ({ label: `ChEBI CHEBI:${num}`, url: `https://www.ebi.ac.uk/chebi/CHEBI:${num}`, license: CHEBI_LICENSE, changes: CHEBI2_CHANGES }),
    enumerable: true,
  });
  return { s, key: compKey(comp) };
}

/**
 * latest.tsv: 최근 자료에서 모은 물질(원자 구성만 쓰는 방식). 한 줄: 출처 코드, 번호, 이름, 분자식, 메모.
 * 출처 n NPAtlas(천연물, CC BY 4.0), e ChEMBL(임상 단계 이상 약물, CC BY-SA 3.0), l LIPID MAPS(지질, CC BY 4.0), z PubChem(공개 자료).
 * 모두 구조에서 센 분자식을 그대로 적었고, 이미 있는 원자 구성은 넣지 않았다(같은 원자 구성의 다른 구조는 구분하지 않음).
 */
const LATEST: Record<string, { tag: string; label: (n: string) => string; url: (n: string) => string; license?: { label: string; url: string }; word: string }> = {
  n: { tag: "천연물", label: (n) => `NPAtlas ${n}`, url: (n) => `https://www.npatlas.org/explore/compounds/${n}`, license: CHEBI_LICENSE, word: "미생물이 만든 천연물 도감 NPAtlas" },
  e: { tag: "의약품 후보", label: (n) => `ChEMBL ${n}`, url: (n) => `https://www.ebi.ac.uk/chembl/compound_report_card/${n}/`, license: { label: "CC BY-SA 3.0", url: "https://creativecommons.org/licenses/by-sa/3.0/" }, word: "약물 자료 ChEMBL(임상 시험 단계 이상)" },
  l: { tag: "지질", label: (n) => `LIPID MAPS ${n}`, url: (n) => `https://www.lipidmaps.org/databases/lmsd/${n}`, license: CHEBI_LICENSE, word: "지질 자료 LIPID MAPS" },
  mc: { tag: "무기 결정", label: (n) => `Materials Cloud MC3D ${n}`, url: (n) => `https://www.materialscloud.org/discover/mc3d/details/${n}`, license: CHEBI_LICENSE, word: "무기 결정 자료 Materials Cloud MC3D" },
  mp: { tag: "신소재", label: (n) => `Materials Project ${n}`, url: (n) => `https://materialsproject.org/materials/${n}`, license: CHEBI_LICENSE, word: "신소재 자료 Materials Project(Jain 외 2013, 계산 예측 구조가 섞여 있을 수 있음)" },
  z: { tag: "PubChem 화합물", label: (n) => `PubChem CID ${n}`, url: (n) => `https://pubchem.ncbi.nlm.nih.gov/compound/${n}`, word: "공개 화학 자료 PubChem" },
};
const LATEST_NOTE = new Map<string, string>();
const LATEST_FULL = new Map<string, string>();
const NO_ITEMS: never[] = [];
const latestParts = (id: string) => {
  const m = /^x(mc|mp|n|e|l|z)(.*)$/.exec(id)!;
  return { L: LATEST[m[1]], ref: m[2] };
};
const latestBlurb = function (this: Substance) {
  const { L, ref } = latestParts(this.id);
  const note = LATEST_NOTE.get(this.id);
  const full = LATEST_FULL.get(this.id);
  return [
    `${L.word}에 올라 있는 물질이에요(${L.label(ref)}). 그 자료에 적힌 분자식을 이 앱의 원자 구성 판정에 쓰고, 구조 그림 없이 원자 구성만 알려 줘요.`,
    note ? `${note}.` : "",
    full ? `전체 이름: ${full}.` : "",
    "한국어 이름이 아직 없어서 영어 이름으로 보여 줘요. 같은 원자 구성의 다른 구조(이성질체)는 구분하지 않아요.",
  ].filter(Boolean).join(" ");
};
const latestSource = function (this: Substance) {
  const { L, ref } = latestParts(this.id);
  return { label: L.label(ref), url: L.url(ref), license: L.license, changes: "분자식과 이름만 가져와 이 앱의 원자 구성 판정에 맞게 정리했어요." };
};
const LATEST_BLURB = { get: latestBlurb, enumerable: true };
const LATEST_SOURCE = { get: latestSource, enumerable: true };
const NAME_FIX: Record<string, string> = { Fullerenes: "풀러렌", Fullerene: "풀러렌" };
const LOWER = /[a-z]/;
const FIX_LENS = Object.keys(NAME_FIX).map((k) => k.length);
const FIX_MIN = Math.min(...FIX_LENS);
const FIX_MAX = Math.max(...FIX_LENS);
function cleanName(n: string): string {
  // 이름마다 객체에서 찾으면 수십만 개의 이름을 문자열 표에 올리느라 느려서, 고칠 이름과 글자 수가 같은 것만 찾아 본다.
  if (n.length >= FIX_MIN && n.length <= FIX_MAX && NAME_FIX[n]) return NAME_FIX[n];
  // 쉼표도 %도 없고 끝이 ')'도 아닌 이름은 아래 정리 규칙이 아무것도 바꾸지 못하므로 정규식을 거치지 않는다.
  let t = n.indexOf(",") < 0 && n.indexOf("%") < 0 && n.charCodeAt(n.length - 1) !== 41
    ? n.trim()
    : n.replace(/\s*\((mixed isomers|technical grade|reagent|\d+%[^)]*)\)$/i, "").replace(/,\s*(acs|analytical standard|mixed isomers|>=?\s*\d+(\.\d+)?\s*%[^,]*|\d+(\.\d+)?\s*%[^,]*)(,\s*[^,]*)?$/i, "").replace(/,?\s*\d+(\.\d+)?\s*%[^,]*$/i, "").replace(/,\s*(reagent grade|ACS reagent|puriss\.?[^,]*|anhydrous[^,]*|trace metals basis)$/i, "").replace(/\s*\(\d{3,}\)$/, "").trim();
  if (t.length > 3 && !LOWER.test(t) && t === t.toUpperCase() && /[A-Z]{3}/.test(t)) t = t.toLowerCase().replace(/(^|[\s,(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
  return t || n;
}
async function mergeLatest(text: string) {
  const used = await usedNames();
  const len = text.length;
  let pos = 0;
  sliceEnd = performance.now() + SLICE_MS;
  while (pos < len) {
    let end = text.indexOf("\n", pos);
    if (end < 0) end = len;
    const t0 = pos;
    pos = end + 1;
    if (end === t0) continue;
    if (tired()) await pause();
    // 한 줄: 출처 코드, 번호, 이름, 분자식, 메모(탭으로 나뉨)
    const a = text.indexOf("\t", t0);
    if (a < 0 || a >= end) continue;
    const b = text.indexOf("\t", a + 1);
    if (b < 0 || b >= end) continue;
    const c = text.indexOf("\t", b + 1);
    if (c < 0 || c >= end) continue;
    let d = text.indexOf("\t", c + 1);
    let noteFrom = 0;
    let noteTo = 0;
    if (d < 0 || d >= end) d = end;
    else {
      noteFrom = d + 1;
      noteTo = text.indexOf("\t", noteFrom);
      if (noteTo < 0 || noteTo > end) noteTo = end;
    }
    const src = text.slice(t0, a);
    const L = LATEST[src];
    if (!L) continue;
    const ref = text.slice(a + 1, b);
    const formula = text.slice(c + 1, d);
    const key = formulaKey(formula, parseFormula);
    const id = `x${src}${ref}`;
    if (SUBSTANCES[id] || REAL_BY_COMP.has(key) || scan.total < 2) continue;
    const comp = compOfScan();
    const name0 = cleanName(text.slice(b + 1, c));
    let name = name0;
    let lower = name.toLowerCase();
    if (used.has(lower)) {
      if (src === "mc" || src === "mp") {
        name = `${name} ${formula}`;
        lower = name.toLowerCase();
      }
      if (used.has(lower)) {
        name = `${name} (${ref.slice(0, 12)})`;
        lower = name.toLowerCase();
      }
    }
    used.add(lower);
    const s: Substance = { id, name, formula, kind: "real", macro: true, model: { atoms: NO_ITEMS, bonds: NO_ITEMS, comp, tag: L.tag } };
    if (noteTo > noteFrom) LATEST_NOTE.set(id, text.slice(noteFrom, noteTo));
    if (name0.length > 48) LATEST_FULL.set(id, name0);
    Object.defineProperty(s, "blurb", LATEST_BLURB);
    Object.defineProperty(s, "source", LATEST_SOURCE);
    putSubstance(id, s);
    REAL_BY_COMP.set(key, s);
  }
}

async function mergeChebi2(text: string) {
  const used = await usedNames();
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const r = chebi2Of(line.split("\t"));
    if (SUBSTANCES[r.s.id] || REAL_BY_COMP.has(r.key)) continue;
    // 다른 물질과 이름이 같으면(이성질체 등) 번호를 붙여 구분한다.
    if (used.has(r.s.name.toLowerCase())) r.s.name = `${r.s.name} (CHEBI:${r.s.id.slice(1)})`;
    used.add(r.s.name.toLowerCase());
    putSubstance(r.s.id, r.s);
    REAL_BY_COMP.set(r.key, r.s);
  }
}

/** 유전체·플라스미드의 그림 종류(모식도): 이중/한 가닥, 선형/고리. */
const NUCLEIC: Record<string, string> = {
  mNC_045512_2: "ss-linear", mNC_001422_1: "ss-circular", mL09137_2: "ds-circular",
  mNC_001416_1: "ds-linear", mNC_001802_1: "ss-linear", mNC_000913_3: "ds-circular",
};
function macroArt(id: string): Art | undefined {
  const acc = /^m([A-Z][0-9][A-Z0-9]{3}[0-9](?:_\d+_\d+)?)$/.exec(id)?.[1];
  if (acc) return { kind: "protein", key: acc };
  if (id === "mhemoglobin" || id === "minsulin") return { kind: "protein", key: id };
  if (NUCLEIC[id]) return { kind: "nucleic", key: id, system: NUCLEIC[id] };
  return undefined;
}

async function mergeMacro(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const [id, name, formula, note] = line.split("\t");
    const key = compKey(parseFormula(formula));
    if (SUBSTANCES[id] || REAL_BY_COMP.has(key)) continue;
    const s = macroOf(id, name, formula, note);
    const art = macroArt(id);
    if (art) s.model.art = art;
    putSubstance(id, s);
    REAL_BY_COMP.set(key, s);
  }
}

async function merge(text: string) {
  sliceEnd = performance.now() + SLICE_MS;
  for (const line of text.split("\n")) {
    if (!line) continue;
    if (tired()) await pause();
    const row = line.split("\t");
    const id = `w${row[0]}`;
    if (SUBSTANCES[id]) continue;
    const key = compKey(parseFormula(row[2]));
    if (REAL_BY_COMP.has(key)) continue;
    const s = lazy(row);
    putSubstance(id, s);
    REAL_BY_COMP.set(key, s);
  }
}

const MACRO_NOTE = "구조 그림 없이 원자 구성(분자식)만 알려진 거대 분자예요. 외부 자료(위키데이터)에서 같은 분자식의 물질을 찾았어요. 같은 분자식의 다른 물질도 있을 수 있어요.";
type Found = { cid: number; name: string; formula: string; atoms: string; bonds: string };
const FOUND_NOTE = "서버에 저장된 외부 화학 자료(PubChem)에서 찾은 물질이에요. 같은 원자 구성의 다른 구조(이성질체)도 있을 수 있어서 가장 먼저 찾은 하나만 보여 줘요. 한국어 이름이 아직 없어서 영어 이름으로 보여 줘요.";
function registerFound(r: Found): boolean {
  const id = r.cid < 0 ? `q${-r.cid}` : `p${r.cid}`;
  const key = compKey(parseFormula(r.formula));
  if (SUBSTANCES[id] || REAL_BY_COMP.has(key)) return REAL_BY_COMP.has(key);
  const name = r.name ? r.name[0].toUpperCase() + r.name.slice(1) : r.formula;
  if (!r.atoms) {
    const m = macroOf(id, name.length > 48 ? name.slice(0, 45) + "…" : name, r.formula, MACRO_NOTE);
    putSubstance(id, m);
    REAL_BY_COMP.set(key, m);
    return true;
  }
  const s = build(id, name.length > 48 ? name.slice(0, 45) + "…" : name, r.formula, FOUND_NOTE + (name.length > 48 ? ` 전체 이름: ${name}` : ""), r.atoms, r.bonds);
  putSubstance(id, s);
  REAL_BY_COMP.set(key, s);
  return true;
}

const missed = new Set<string>();
/** 가상 물질로 판정하기 전에 외부 화학 자료에서 이 원자 구성의 실제 물질을 찾아 본다. 찾으면 서버에도 저장된다. */
export async function lookupFound(hillFormula: string): Promise<boolean> {
  if (missed.has(hillFormula)) return false;
  try {
    const r = await fetch(`/api/lookup?f=${encodeURIComponent(hillFormula)}`, { signal: AbortSignal.timeout(25000) });
    const j = (await r.json()) as { found?: boolean; retry?: boolean; row?: Found };
    if (j.found && j.row && registerFound(j.row)) { listeners.forEach((f) => f()); return true; }
    if (!j.retry) missed.add(hillFormula);
  } catch { /* 조회가 안 되면 기존 판정 그대로 */ }
  return false;
}

type FoundRows = { rows?: Found[] } | null;
async function registerFoundRows(pending: Promise<FoundRows>) {
  const j = await pending;
  for (const r of j?.rows ?? []) registerFound(r);
}

let ready = false;
let loading: Promise<boolean> | null = null;
const listeners = new Set<() => void>();
const afterLoad: (() => Promise<void>)[] = [];
/** 물질 자료를 다 합친 직후(화면에 '불러옴'을 알리기 전)에 할 일을 등록한다. 목록처럼 전체를 훑어 만드는 값을 미리 만들어 둘 때 쓴다. */
export const afterExtraLoad = (task: () => Promise<void>) => void afterLoad.push(task);

/**
 * 목록 파일을 한꺼번에 내려받고(오래 걸리는 쪽에 맞춰 끝나도록) 정해 둔 순서로 합친다.
 * 서버에 저장된 찾은 물질은 ChEBI보다 먼저 합쳐서, 이미 도감에 담은 물질의 번호가 그대로 쓰이게 한다.
 */
export function ensureExtra(): Promise<boolean> {
  loading ??= (async () => {
    performance.mark?.("extra-start");
    usedSet = null;
    type Raw = { default: string };
    const optional = <T,>(p: Promise<T>) => p.catch(() => null);
    const base = import("./extra.tsv?raw");
    const parts: [Promise<Raw | null>, (t: string) => Promise<void>][] = [
      [optional(import("./macro.tsv?raw")), mergeMacro],
      [optional(import("./inorg.tsv?raw")), mergeInorg],
      [optional(import("./mineral.tsv?raw")), mergeMineral],
    ];
    const alloy = optional(import("./alloy.tsv?raw"));
    const chebi = optional(import("./chebi.tsv?raw"));
    const chebi2 = optional(import("./chebi2.tsv?raw"));
    const pubchem = optional(import("./pubchem.tsv?raw"));
    const latest = optional(import("./latest.tsv?raw"));
    const latest2 = optional(import("./latest2.tsv?raw"));
    const latest3 = optional(import("./latest3.tsv?raw"));
    const found = optional(fetch("/api/found").then((r) => r.json() as Promise<FoundRows>));
    await merge((await base).default);
    for (const [p, f] of parts) {
      const m = await p;
      try { if (m) await f(m.default); } catch { /* 이 목록이 없어도 앱은 동작 */ }
    }
    try { await registerFoundRows(found); } catch { /* 서버 저장 목록이 없어도 앱은 동작 */ }
    const al = await alloy;
    try { if (al) await mergeAlloy(al.default); } catch { /* 합금 목록이 없어도 앱은 동작 */ }
    const c = await chebi;
    try { if (c) await mergeChebi(c.default); } catch { /* ChEBI 목록이 없어도 앱은 동작 */ }
    const pc = await pubchem;
    try { if (pc) await mergePubchem(pc.default); } catch { /* PubChem 시약 목록이 없어도 앱은 동작 */ }
    const c2 = await chebi2;
    try { if (c2) await mergeChebi2(c2.default); } catch { /* ChEBI 추가 목록이 없어도 앱은 동작 */ }
    const lt = await latest;
    try { if (lt) await mergeLatest(lt.default); } catch { /* 최신 물질 목록이 없어도 앱은 동작 */ }
    for (const p of [latest2, latest3]) {
      const m = await p;
      try { if (m) await mergeLatest(m.default); } catch { /* 추가 목록이 없어도 앱은 동작 */ }
    }
    await finishNames();
    usedSet = null;
    for (const task of afterLoad) {
      try { await task(); } catch { /* 미리 만들지 못해도 필요할 때 만들어 쓴다 */ }
    }
  })()
    .then(() => {
      ready = true;
      performance.mark?.("extra-ready");
      listeners.forEach((f) => f());
      return true;
    })
    .catch(() => {
      usedSet = null;
      loading = null;
      return false;
    });
  return loading;
}

/** 다 합친 뒤의 마무리: 기호를 알파벳 순으로 적은 식은 힐 표기로 바꾸고, 영어 이름뿐인 물질에는 한국어 이름을 붙인다. */
async function finishNames() {
  const all = substanceList();
  const count = all.length;
  sliceEnd = performance.now() + SLICE_MS;
  for (let i = 0; i < count; i++) {
    const sub = all[i];
    const h = hillIfAlphabetical(sub.formula);
    if (h !== undefined) sub.formula = h;
    if (tired()) await pause();
  }
  for (let i = 0; i < count; i += 4096) {
    applyKoNames(all.slice(i, Math.min(i + 4096, count)));
    if (performance.now() >= sliceEnd) await pause();
  }
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** 추가 물질을 다 불러왔는지. 불러오면 true로 바뀌어 화면이 다시 그려진다. */
export const useExtraReady = () => useSyncExternalStore(subscribe, () => ready, () => false);
