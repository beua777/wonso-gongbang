export type Atom = { id: string; el: string; x: number; y: number; z?: number; q?: number };
export type Bond = { a: string; b: string; order: 1 | 2 | 3; ionic?: boolean };
/** 구조 그림이 없는 물질을 어떤 그림으로 보여 줄지: 단백질(뼈대), 핵산(이중 나선), 광물(결정 모양), 그 밖(원자 구름). key 는 같은 물질이면 늘 같은 그림이 나오게 하는 씨앗이고, 단백질은 UniProt 번호. */
export type Art = { kind: "protein" | "nucleic" | "mineral" | "other"; key: string; system?: string };
export type Model = { atoms: Atom[]; bonds: Bond[]; comp?: Record<string, number>; tag?: string; art?: Art };

export type Check = { ok: boolean; title: string; why: string };
export type Verdict = "candidate" | "unstable";
export type Assessment = { verdict: Verdict; checks: Check[] };

export type Substance = {
  id: string;
  name: string;
  formula: string; // 기호와 숫자만 (H2O)
  kind: "element" | "real" | "virtual";
  model: Model;
  cardIds?: string[]; // 큰 분자 카드에 그릴 일부 원자
  blurb?: string;
  key?: string; // 가상 물질의 원자 구성 키
  ionic?: boolean;
  macro?: boolean; // 구조 없이 원자 구성만 아는 거대 분자
  caveat?: string; // 알아 둘 점(역사적 표기, 극한 조건에서만 만들어지는 물질 등)
  source?: { label: string; url: string; license?: { label: string; url: string }; changes?: string }; // 출처 표기가 필요한 자료(ChEBI 등)
  assess?: Assessment;
  shared?: { creator: string; at: string }; // 서버에 등록된 가상 물질의 만든 사람과 등록 시각
};

export type Element = { n: number; sym: string; name: string; row: number; col: number };

const RAW =
  "H 수소,He 헬륨,Li 리튬,Be 베릴륨,B 붕소,C 탄소,N 질소,O 산소,F 플루오린,Ne 네온,Na 나트륨,Mg 마그네슘,Al 알루미늄,Si 규소,P 인,S 황,Cl 염소,Ar 아르곤,K 칼륨,Ca 칼슘,Sc 스칸듐,Ti 타이타늄,V 바나듐,Cr 크로뮴,Mn 망가니즈,Fe 철,Co 코발트,Ni 니켈,Cu 구리,Zn 아연,Ga 갈륨,Ge 저마늄,As 비소,Se 셀레늄,Br 브로민,Kr 크립톤,Rb 루비듐,Sr 스트론튬,Y 이트륨,Zr 지르코늄,Nb 나이오븀,Mo 몰리브데넘,Tc 테크네튬,Ru 루테늄,Rh 로듐,Pd 팔라듐,Ag 은,Cd 카드뮴,In 인듐,Sn 주석,Sb 안티모니,Te 텔루륨,I 아이오딘,Xe 제논,Cs 세슘,Ba 바륨,La 란타넘,Ce 세륨,Pr 프라세오디뮴,Nd 네오디뮴,Pm 프로메튬,Sm 사마륨,Eu 유로퓸,Gd 가돌리늄,Tb 터븀,Dy 디스프로슘,Ho 홀뮴,Er 어븀,Tm 툴륨,Yb 이터븀,Lu 루테튬,Hf 하프늄,Ta 탄탈럼,W 텅스텐,Re 레늄,Os 오스뮴,Ir 이리듐,Pt 백금,Au 금,Hg 수은,Tl 탈륨,Pb 납,Bi 비스무트,Po 폴로늄,At 아스타틴,Rn 라돈,Fr 프랑슘,Ra 라듐,Ac 악티늄,Th 토륨,Pa 프로트악티늄,U 우라늄,Np 넵투늄,Pu 플루토늄,Am 아메리슘,Cm 퀴륨,Bk 버클륨,Cf 캘리포늄,Es 아인슈타이늄,Fm 페르뮴,Md 멘델레븀,No 노벨륨,Lr 로렌슘,Rf 러더퍼듐,Db 더브늄,Sg 시보귬,Bh 보륨,Hs 하슘,Mt 마이트너륨,Ds 다름슈타튬,Rg 뢴트게늄,Cn 코페르니슘,Nh 니호늄,Fl 플레로븀,Mc 모스코븀,Lv 리버모륨,Ts 테네신,Og 오가네손";

function place(n: number): [number, number] {
  if (n === 1) return [1, 1];
  if (n === 2) return [1, 18];
  if (n <= 4) return [2, n - 2];
  if (n <= 10) return [2, n + 8];
  if (n <= 12) return [3, n - 10];
  if (n <= 18) return [3, n];
  if (n <= 36) return [4, n - 18];
  if (n <= 54) return [5, n - 36];
  if (n <= 56) return [6, n - 54];
  if (n <= 71) return [9, n - 54]; // 란타넘족 (3~17열)
  if (n <= 86) return [6, n - 68];
  if (n <= 88) return [7, n - 86];
  if (n <= 103) return [10, n - 86];
  return [7, n - 100];
}

export const ELEMENTS: Element[] = RAW.split(",").map((s, i) => {
  const [sym, name] = s.split(" ");
  const [row, col] = place(i + 1);
  return { n: i + 1, sym, name, row, col };
});
export const EL = Object.fromEntries(ELEMENTS.map((e) => [e.sym, e])) as Record<string, Element>;
export const START_ELEMENTS = ["H", "C", "O"];

/** 원소별로 허용하는 결합 자리 개수. 첫 값이 가장 흔한 값이에요. */
export const VALENCES: Record<string, number[]> = { H: [1], C: [4], N: [3], O: [2], S: [2, 4, 6], Se: [2, 4, 6], Cl: [1], F: [1], Br: [1], I: [1], P: [3, 5], As: [3], Si: [4], Ge: [4], B: [3] };
export const VALENCE: Record<string, number> = Object.fromEntries(Object.entries(VALENCES).map(([k, v]) => [k, v[0]]));

export const ATOM_STYLE: Record<string, { fill: string; text: string }> = {
  H: { fill: "#eef2f7", text: "#10161d" },
  C: { fill: "#8b95a5", text: "#0c1118" },
  N: { fill: "#6d95ff", text: "#08101f" },
  O: { fill: "#ff6b61", text: "#1d0806" },
  S: { fill: "#f3d54e", text: "#1d1800" },
  Cl: { fill: "#63d676", text: "#06160a" },
};
export const atomStyle = (el: string) => ATOM_STYLE[el] ?? { fill: "#b69cf0", text: "#120a24" };

const SUB = "₀₁₂₃₄₅₆₇₈₉";
export const fmt = (f: string) => f.replace(/(?<=[A-Za-z)])\d+/g, (d) => d.replace(/\d/g, (c) => SUB[+c]));
export const plain = (s: string) => s.replace(/[₀-₉]/g, (c) => String(SUB.indexOf(c)));
/** 조사 '(으)로': 마지막 글자의 받침에 따라 로/으로(받침 ㄹ은 로). 숫자는 읽는 소리(영·삼·육만 받침)로 보고, 그 밖의 글자는 (으)로. */
export const euro = (w: string) => {
  const ch = plain(w).replace(/[^\p{L}\p{N}]+$/u, "").slice(-1);
  if (!ch) return "(으)로";
  if (/\d/.test(ch)) return "036".includes(ch) ? "으로" : "로";
  const c = ch.charCodeAt(0) - 0xac00;
  return c < 0 || c > 11171 ? "(으)로" : c % 28 === 0 || c % 28 === 8 ? "로" : "으로";
};

export function composition(m: Model): Record<string, number> {
  if (m.comp) return m.comp;
  const c: Record<string, number> = {};
  for (const a of m.atoms) c[a.el] = (c[a.el] ?? 0) + 1;
  return c;
}
export function hill(c: Record<string, number>): string {
  const keys = Object.keys(c);
  const NEG = ["F", "O", "Cl", "Br", "I", "S"];
  const NONMETAL = ["H", "B", "C", "N", "P", "As", "Se", "Si", "Te", "He", "Ne", "Ar", "Kr", "Xe", ...NEG];
  let order: string[];
  if (keys.includes("C")) order = ["C", "H", ...keys.filter((k) => k !== "C" && k !== "H").sort()];
  else {
    const neg = keys.filter((k) => NEG.includes(k)).sort((x, y) => NEG.indexOf(y) - NEG.indexOf(x));
    const mid = keys.filter((k) => !NEG.includes(k) && k !== "H").sort((x, y) => Number(x === "N") - Number(y === "N") || (x < y ? -1 : 1));
    const acid = keys.includes("H") && neg.length > 0 && mid.every((k) => NONMETAL.includes(k));
    order = acid ? ["H", ...mid, ...neg] : [...mid, ...keys.filter((k) => k === "H"), ...neg];
  }
  return order.filter((k) => c[k]).map((k) => k + (c[k] > 1 ? c[k] : "")).join("");
}
export const compKey = (c: Record<string, number>) =>
  Object.keys(c).sort().map((k) => `${k}${c[k]}`).join("");

export function bounds(m: Model, ids?: string[]) {
  const atoms = ids ? m.atoms.filter((a) => ids.includes(a.id)) : m.atoms;
  const xs = atoms.map((a) => a.x), ys = atoms.map((a) => a.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

export function subModel(m: Model, ids?: string[]): Model {
  if (!ids) return m;
  return { atoms: m.atoms.filter((a) => ids.includes(a.id)), bonds: m.bonds.filter((b) => ids.includes(b.a) && ids.includes(b.b)) };
}

export function singleAtom(sym: string): Model {
  return { atoms: [{ id: "a0", el: sym, x: 0, y: 0 }], bonds: [] };
}
