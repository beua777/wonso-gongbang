// 화학식 글자에서 원자 구성 키를 객체 없이 바로 만든다(수십만 줄을 합칠 때 쓰는 빠른 길).
// 결과는 compKey(parseFormula(f))와 글자까지 같다: 대문자+소문자 한 글자가 기호, 뒤따르는 숫자가 개수(없으면 1), 같은 기호는 더하고,
// 기호는 글자 부호 순으로 정렬해 '기호+개수'를 이어 붙인다. 그 밖의 글자는 건너뛴다.
import { compKey, hill } from "./chem";

const CAP = 64;
// 마지막으로 읽은 화학식의 기호와 개수(식에 처음 나온 순서)
const code = new Int32Array(CAP);
const cnt = new Float64Array(CAP);
const ord = new Uint8Array(CAP);
const SYM = new Map<number, string>();

/** 마지막으로 읽은 화학식의 정보(formulaKey를 부른 직후에 읽는다). total은 원자 수의 합 */
export const scan = { n: 0, total: 0, slow: null as Record<string, number> | null };

const symbolOf = (c: number) => {
  let s = SYM.get(c);
  if (s === undefined) {
    const lo = c & 127;
    s = String.fromCharCode(c >> 7) + (lo ? String.fromCharCode(lo) : "");
    SYM.set(c, s);
  }
  return s;
};

/** 원소 기호가 CAP종을 넘는 식은 느린 길(slow)로 읽는다. */
export function formulaKey(f: string, slow: (f: string) => Record<string, number>): string {
  let n = 0;
  const len = f.length;
  for (let i = 0; i < len; ) {
    const ch = f.charCodeAt(i++);
    if (ch < 65 || ch > 90) continue;
    let sym = ch << 7;
    const lo = f.charCodeAt(i);
    if (lo >= 97 && lo <= 122) { sym |= lo; i++; }
    let num = 1;
    const start = i;
    let d = f.charCodeAt(i);
    if (d >= 48 && d <= 57) {
      num = 0;
      do { num = num * 10 + (d - 48); d = f.charCodeAt(++i); } while (d >= 48 && d <= 57);
      if (i - start > 15) num = +f.slice(start, i);
    }
    let j = 0;
    while (j < n && code[j] !== sym) j++;
    if (j < n) cnt[j] += num;
    else {
      if (n === CAP) {
        const c = slow(f);
        scan.slow = c;
        scan.n = 0;
        scan.total = Object.values(c).reduce((a, b) => a + b, 0);
        return compKey(c);
      }
      code[n] = sym;
      cnt[n++] = num;
    }
  }
  for (let a = 0; a < n; a++) {
    const c = code[a];
    let b = a - 1;
    while (b >= 0 && code[ord[b]] > c) { ord[b + 1] = ord[b]; b--; }
    ord[b + 1] = a;
  }
  let key = "";
  let total = 0;
  for (let a = 0; a < n; a++) {
    const k = ord[a];
    key += symbolOf(code[k]) + cnt[k];
    total += cnt[k];
  }
  scan.n = n;
  scan.total = total;
  scan.slow = null;
  return key;
}

/**
 * 영문·숫자로만 된 화학식에서 원소별 개수를 객체 없이 읽는다(도전과제 목록을 만들 때 물질 수십만 개에 쓰는 빠른 길).
 * 읽은 결과는 scan.n(원소 종류 수), scan.total(원자 수 합)과 symbolCodeAt(a)·countAt(a)(식에 처음 나온 순서)로 꺼낸다.
 * 기호 하나는 대문자+소문자 한 글자(없을 수도), 뒤따르는 숫자가 개수(없으면 1)이고, 같은 기호는 더한다. 영문 소문자·숫자가 아닌 글자
 * (대문자가 아닌 그 밖의 글자)가 섞였거나 기호가 CAP종을 넘으면 false를 돌려주고, 그때는 부른 쪽이 느린 길로 읽는다(scan 값은 믿을 수 없다).
 */
export function scanPlain(f: string): boolean {
  let n = 0;
  const len = f.length;
  for (let i = 0; i < len; ) {
    const ch = f.charCodeAt(i++);
    if (ch < 65 || ch > 90) {
      if ((ch >= 97 && ch <= 122) || (ch >= 48 && ch <= 57)) continue;
      return false;
    }
    let sym = ch << 7;
    const lo = f.charCodeAt(i);
    if (lo >= 97 && lo <= 122) { sym |= lo; i++; }
    let num = 1;
    const start = i;
    let d = f.charCodeAt(i);
    if (d >= 48 && d <= 57) {
      num = 0;
      do { num = num * 10 + (d - 48); d = f.charCodeAt(++i); } while (d >= 48 && d <= 57);
      if (i - start > 15) num = +f.slice(start, i);
    }
    let j = 0;
    while (j < n && code[j] !== sym) j++;
    if (j < n) cnt[j] += num;
    else {
      if (n === CAP) return false;
      code[n] = sym;
      cnt[n++] = num;
    }
  }
  let total = 0;
  for (let a = 0; a < n; a++) total += cnt[a];
  scan.n = n;
  scan.total = total;
  scan.slow = null;
  return true;
}
/** scanPlain으로 방금 읽은 식에서 a번째 기호의 부호(대문자<<7 | 소문자) */
export const symbolCodeAt = (a: number) => code[a];
/** 기호 부호를 글자로(C → "C", 부호 규칙은 위와 같다) */
export const symbolOfCode = symbolOf;
/** 방금 scanPlain으로 읽은 식에서 그 기호의 개수(없으면 0) */
export function plainCount(sym: number): number {
  for (let a = 0; a < scan.n; a++) if (code[a] === sym) return cnt[a];
  return 0;
}
export const CODE_C = 67 << 7;
export const CODE_H = 72 << 7;

/** 방금 formulaKey로 읽은 식의 원자 구성(기호는 식에 처음 나온 순서). parseFormula 결과와 같다. */
export function compOfScan(): Record<string, number> {
  if (scan.slow) return scan.slow;
  const c: Record<string, number> = {};
  for (let a = 0; a < scan.n; a++) c[symbolOf(code[a])] = cnt[a];
  return c;
}

/** 예전에 물질을 다 합친 뒤 하나씩 하던 정리(느린 길). 개수가 아주 긴 식을 처리하고, 빠른 길과 같은지 비교할 때 쓴다. */
export function slowHill(f: string): string | undefined {
  if (!f || f.length > 24 || !/^(?:[A-Z][a-z]?\d*)+$/.test(f) || (/^C\d*H|^C\d*[A-Z]/.test(f) && f.startsWith("C"))) return undefined;
  const c: Record<string, number> = {};
  for (const m of f.matchAll(/([A-Z][a-z]?)(\d*)/g)) c[m[1]] = (c[m[1]] ?? 0) + (m[2] ? +m[2] : 1);
  const alpha = Object.keys(c).sort().map((k) => k + (c[k] > 1 ? c[k] : "")).join("");
  if (alpha === f) {
    const h = hill(c);
    if (h !== f) return h;
  }
  return undefined;
}

/**
 * 기호를 알파벳 순으로 적은 화학식(예: GeLi4O4)을 힐 표기(Li4GeO4)로 바꾼 글자를 돌려준다. 바꿀 것이 없으면 undefined.
 * slowHill과 같은 결과이고, 바꿀 수 없는 식은 객체를 만들기 전에 바로 돌려보낸다.
 * 기호+숫자로만 된 24자 이하의 식이고, C(숫자) 뒤에 대문자가 이어지는 유기물 식이 아니며,
 * 알파벳 순서·기호 한 번씩·1은 생략한 꼴 그대로일 때만 힐 표기로 바꾼다.
 */
export function hillIfAlphabetical(f: string): string | undefined {
  if (!f) return undefined;
  const len = f.length;
  if (len > 24) return undefined;
  if (f.charCodeAt(0) === 67) {
    let j = 1;
    let d = f.charCodeAt(1);
    while (d >= 48 && d <= 57) d = f.charCodeAt(++j);
    if (d >= 65 && d <= 90) return undefined;
  }
  let n = 0;
  let last = -1;
  for (let i = 0; i < len; ) {
    const ch = f.charCodeAt(i++);
    if (ch < 65 || ch > 90) return undefined;
    let sym = ch << 7;
    const lo = f.charCodeAt(i);
    if (lo >= 97 && lo <= 122) { sym |= lo; i++; }
    if (sym <= last) return undefined;
    last = sym;
    let num = 1;
    let d = f.charCodeAt(i);
    if (d >= 48 && d <= 57) {
      if (d === 48) return undefined;
      const start = i;
      num = 0;
      do { num = num * 10 + (d - 48); d = f.charCodeAt(++i); } while (d >= 48 && d <= 57);
      if (i - start > 15) return slowHill(f);
      if (num === 1) return undefined;
    }
    code[n] = sym;
    cnt[n++] = num;
  }
  const c: Record<string, number> = {};
  for (let a = 0; a < n; a++) c[symbolOf(code[a])] = cnt[a];
  const h = hill(c);
  return h !== f ? h : undefined;
}
