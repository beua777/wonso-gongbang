import { EL } from "./chem";

const SUB: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9" };
const FRAC: Record<string, number> = { "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3 };
const DOTS = "·•∙⋅‧･*";
const DEC = "\u0001";

/**
 * 수화물·복염의 점(·)을 기준으로 식을 나눈다. 'CuSO4.5H2O'의 점, 'CuSO4 5H2O'의 띄어쓰기도 점으로 읽는다.
 * 아래 첨자 사이의 점(Li₁.₅), 괄호 안의 점, 0.95처럼 0으로 시작하는 수, 계수 앞부분(1.5H2O)은 늘 소수점이다.
 * 그 밖의 '숫자.숫자'(Fe2.5O)는 decimal이 true일 때만 소수점으로 읽고, 아니면 수화물의 점으로 읽는다.
 */
function splitParts(s: string, decimal: boolean): string[] {
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    if (DOTS.includes(c)) { parts.push(cur); cur = ""; continue; }
    if (c === DEC) { cur += "."; continue; }
    if (c === ".") {
      const run = /(\d+)$/.exec(cur)?.[1];
      if (run && /\d/.test(s[k + 1] ?? "") && (decimal || depth > 0 || /^\d+$/.test(cur) || run.startsWith("0"))) { cur += c; continue; }
      parts.push(cur); cur = ""; continue;
    }
    if (/\s/.test(c)) {
      if (/\d$/.test(cur) && /\d/.test(s[k + 1] ?? "") && !/^\d+$/.test(cur)) { parts.push(cur); cur = ""; }
      continue;
    }
    if (c === "," || c === "，") continue;
    cur += c;
  }
  parts.push(cur);
  return parts;
}

/** 식 전체를 감싼 바깥 괄호 한 겹(또는 여러 겹)을 벗긴다. '(Na(Li₁.₅Al₁.₅)…)' → 'Na(Li₁.₅Al₁.₅)…' */
function unwrap(f: string): string {
  for (;;) {
    if (!f.startsWith("(") || !f.endsWith(")")) return f;
    let d = 0;
    for (let k = 0; k < f.length; k++) {
      if (f[k] === "(") d++;
      else if (f[k] === ")" && --d === 0 && k < f.length - 1) return f;
    }
    if (d !== 0) return f;
    f = f.slice(1, -1).trim();
  }
}

/** 한 부분의 앞 계수: 5, 0.5, 1/2, ½. */
function leading(part: string): { k: number; rest: string } {
  const m = /^(\d+(?:\.\d+)?(?:\/\d+)?|[½¼¾⅓⅔])/.exec(part);
  if (!m) return { k: 1, rest: part };
  const t = m[1];
  const k = t in FRAC ? FRAC[t] : t.includes("/") ? +t.split("/")[0] / +t.split("/")[1] : +t;
  return { k, rest: part.slice(t.length) };
}

function parsePart(f: string): Record<string, number> | string {
  let i = 0;
  const num = () => {
    const m = /^\d+(?:\.\d+)?/.exec(f.slice(i));
    if (!m) return 1;
    i += m[0].length;
    return +m[0];
  };
  const group = (): Record<string, number> | string => {
    const out: Record<string, number> = {};
    while (i < f.length && f[i] !== ")") {
      if (f[i] === "(") {
        i++;
        const g = group();
        if (typeof g === "string") return g;
        if (f[i] !== ")") return "괄호가 닫히지 않았어요.";
        i++;
        const k = num();
        for (const [e, n] of Object.entries(g)) out[e] = (out[e] ?? 0) + n * k;
      } else {
        const m = /^[A-Z][a-z]?/.exec(f.slice(i));
        if (!m) return /^[a-z]/.test(f[i]) ? `원소 기호는 첫 글자를 대문자로 써 주세요(예: co2 → CO2). 읽을 수 없는 부분: ${f.slice(i, i + 3)}` : `읽을 수 없는 부분이 있어요: ${f.slice(i, i + 3)}`;
        let sym = m[0];
        if (!EL[sym] && sym.length === 2) sym = sym[0];
        if (!EL[sym]) return `없는 원소예요: ${m[0]}`;
        i += sym.length;
        out[sym] = (out[sym] ?? 0) + num();
      }
    }
    return out;
  };
  const r = group();
  if (typeof r === "string") return r;
  if (i < f.length) return "괄호가 맞지 않아요.";
  return r;
}

function sumParts(f: string, decimal: boolean): Record<string, number> | string {
  const total: Record<string, number> = {};
  for (const part of splitParts(f, decimal)) {
    if (!part) continue;
    const { k, rest } = leading(part);
    if (!rest) return "계수 뒤에 물질을 적어 주세요. 예: CuSO4·5H2O";
    const r = parsePart(rest);
    if (typeof r === "string") return r;
    if (!Object.keys(r).length) return "원소가 없어요.";
    for (const [e, n] of Object.entries(r)) total[e] = (total[e] ?? 0) + n * k;
  }
  return total;
}

/**
 * 화학식 글자를 원소별 개수로 바꾼다. 안 되면 이유 문구를 돌려준다.
 * 괄호([ ]·{ }도), 아래 첨자, 소수 개수(Li₁.₅Al₁.₅), 수화물의 점과 앞 계수(CuSO4·5H2O, Na2CO3·10H2O, CaSO4·½H2O)를 읽는다.
 * 소수 개수는 정수가 될 때까지 식 전체에 같은 수를 곱해 맞춘다.
 */
export function parseFormula(raw: string): Record<string, number> | string {
  const g = raw.replace(/[[{]/g, "(").replace(/[\]}]/g, ")");
  if (!g.replace(/[\s.,，]/g, "")) return "화학식을 입력해 주세요. 예: C6H12O6";
  if (!new RegExp(`^[A-Za-z0-9₀-₉()\\s.,，/${DOTS.replace("*", "\\*")}½¼¾⅓⅔]+$`).test(g)) return "원소 기호, 숫자, 괄호, 점(·)만 쓸 수 있어요.";
  if (/[A-Za-z)]\s*[,，]\s*[A-Za-z(]/.test(g)) return "쉼표로 원소를 나눠 적은 식(예: (Li,Al))은 어느 쪽인지 정할 수 없어서 읽지 않아요. 원소마다 개수를 정해 적어 주세요. 예: Li₁.₅Al₁.₅";
  const f = unwrap(g.trim().replace(/([₀-₉])\.(?=[₀-₉])/g, `$1${DEC}`).replace(/[₀-₉]/g, (c) => SUB[c]));
  let total = sumParts(f, false);
  if (typeof total === "string") {
    const again = sumParts(f, true);
    if (typeof again !== "string") total = again;
  }
  if (typeof total === "string") return total;
  let mult = 1;
  while (mult <= 100 && Object.values(total).some((n) => Math.abs(n * mult - Math.round(n * mult)) > 1e-9)) mult++;
  if (mult > 100) return "소수·분수 개수를 정수로 바꿀 수 없어요. 소수점 둘째 자리까지만 적어 주세요.";
  const out: Record<string, number> = {};
  for (const [e, n] of Object.entries(total)) out[e] = Math.round(n * mult);
  if (!Object.keys(out).length) return "화학식을 입력해 주세요. 예: C6H12O6";
  if (Object.values(out).some((n) => n < 1 || n > 1e12)) return "개수는 1 이상 1조 이하로 적어 주세요.";
  return out;
}
