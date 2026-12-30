import { EL } from "./chem";
import type { Quest } from "./data";

/** 도전과제 하나에서 보여 주는 힌트 단계 수(원소 종류 → 원자 개수 → 정답 구성). */
export const HINT_STEPS = 3;

const NUM = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];

/** 목표 물질의 화학식(예: H2SO4)을 원소별 개수로 읽는다. 순서는 화학식에 나온 순서. */
function parts(formula: string): { sym: string; n: number }[] {
  const out = new Map<string, number>();
  for (const m of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) out.set(m[1], (out.get(m[1]) ?? 0) + (m[2] ? Number(m[2]) : 1));
  return [...out].map(([sym, n]) => ({ sym, n }));
}

const nameOf = (sym: string) => EL[sym]?.name ?? sym;
const label = (sym: string) => `${nameOf(sym)}(${sym})`;
const hasBatchim = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};
const withAnd = (a: string, b: string) => `${label(a)}${hasBatchim(nameOf(a)) ? "과" : "와"} ${label(b)}`;

/** 도전과제의 단계별 힌트. 목표 물질의 원자 구성에서 계산하므로 새 과제를 더해도 따로 쓸 게 없다. */
export function questHints(q: Quest): string[] {
  const list = parts(q.formula);
  const total = list.reduce((sum, p) => sum + p.n, 0);
  const kinds = list.length;
  if (!kinds) return [];

  const syms = list.map((p) => p.sym);
  const count = kinds <= 10 ? `${NUM[kinds]} 가지` : `${kinds}가지`;
  const first =
    kinds === 1
      ? `${label(syms[0])}만으로 이뤄진 물질이에요.`
      : `${kinds === 2 ? withAnd(syms[0], syms[1]) : syms.map(label).join(", ")} ${count} 원소로 이뤄져 있어요.`;

  const max = Math.max(...list.map((p) => p.n));
  const tops = list.filter((p) => p.n === max).map((p) => p.sym);
  const topText = tops.length === 2 ? withAnd(tops[0], tops[1]) : tops.map(label).join(", ");
  const topJosa = hasBatchim(nameOf(tops[tops.length - 1])) ? "이에요" : "예요";
  const second =
    kinds === 1
      ? `원자는 모두 ${total}개예요.`
      : tops.length === kinds
        ? `원자는 모두 ${total}개예요. 원소마다 개수가 같아요.`
        : `원자는 모두 ${total}개예요. 개수가 가장 많은 원소는 ${topText}${topJosa}.`;

  const answer = list.map((p) => `${label(p.sym)} ${p.n}개`).join(" + ");
  const third = `${answer}를 실험대에 놓고, 한 덩어리로 붙인 뒤 '조합하기'를 눌러요.${total >= 12 ? " 개수가 많으면 '화학식으로 바로 만들기' 칸을 써도 돼요." : ""}`;

  return [first, second, third];
}
