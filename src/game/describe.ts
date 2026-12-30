// 원자 구성만으로 읽어 낼 수 있는 설명. 외부 자료를 새로 들이지 않고, 구성에서 계산되는 사실만 쓴다.
import { ELEMENTS } from "./chem";
import { categoryOf, electronegativity, elementInfo, stateOf } from "./elements";
import { ATOMIC_MASS, fmtMass, molarMass } from "./mass";

const num = (n: number) => n.toLocaleString("ko-KR");
const josa = (w: string, a: string, b: string) => {
  const c = w.charCodeAt(w.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0 ? a : b;
};
const HAL = ["F", "Cl", "Br", "I"];

export function describeComposition(c: Record<string, number>): string[] {
  const els = Object.entries(c).filter(([e]) => ELEMENTS.some((x) => x.sym === e));
  if (!els.length) return [];
  const info = (e: string) => ELEMENTS.find((x) => x.sym === e)!;
  const total = els.reduce((a, [, n]) => a + n, 0);
  const sorted = [...els].sort((a, b) => b[1] - a[1]);
  const out: string[] = [];

  const mass = molarMass(c);
  const names = sorted.map(([e]) => info(e).name);
  const nameList = names.length <= 6 ? names.join(", ") : `${names.slice(0, 6).join(", ")} 등 ${names.length}가지 원소`;
  const [top, topN] = sorted[0];
  out.push(
    `${nameList}${names.length <= 6 ? `${josa(names[names.length - 1], "으로", "로")} 이루어져 있어요` : "로 이루어져 있어요"}. 원자는 모두 ${num(total)}개${mass ? `, 몰 질량은 약 ${fmtMass(mass)}` : ""}예요. 가장 많은 원소는 ${info(top).name}(${top}) ${num(topN)}개로 전체의 약 ${Math.round((topN / total) * 100)}%를 차지해요.`,
  );

  if (mass && mass > 0) {
    const share = els.map(([e, n]) => [e, ((ATOMIC_MASS[e] ?? 0) * n) / mass] as const).sort((x, y) => y[1] - x[1]);
    if (share.length >= 2) {
      const top3 = share.slice(0, 3).map(([e, f]) => `${info(e).name} ${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`).join(", ");
      out.push(`무게(질량)로 나누어 보면 ${top3}${share.length > 3 ? " 순이고 나머지가 조금씩 들어 있어요" : "예요"}. 원자 개수 비율과 순서가 다를 수 있어요.`);
    }
    if (mass < 1e4 && Math.abs(mass - 18.015) > 0.5) out.push(`한 분자(또는 화학식 하나)의 무게는 물 분자(약 18 g/mol)의 약 ${(mass / 18.015).toLocaleString("ko-KR", { maximumFractionDigits: mass / 18.015 < 10 ? 1 : 0 })}배예요.`);
  }

  const has = (e: string) => (c[e] ?? 0) > 0;
  const metals = els.filter(([e]) => {
    const k = categoryOf(info(e).n);
    return k !== "비금속" && k !== "할로젠" && k !== "비활성 기체" && k !== "준금속";
  });
  if (metals.length === els.length) {
    out.push("금속 원소끼리만 모인 구성이라 합금이나 금속 간 화합물처럼, 원자들이 전자를 함께 나눠 쓰는 금속 결합 쪽에 가까워요.");
  } else if (metals.length) {
    out.push(`${metals.map(([e]) => info(e).name).join(", ")} 같은 금속 원소가 비금속과 함께 있어서, 금속이 전자를 내주고 비금속이 받는 이온 결합 성격이 강한 구성이에요. 이런 물질은 보통 단단한 결정을 이루고 녹는점이 높은 편이에요.`);
  } else if (has("C") && has("H")) {
    out.push("탄소와 수소가 함께 있어 유기 화합물 계열로 볼 수 있어요. 탄소가 뼈대를 이루고 수소와 다른 원자가 가지처럼 붙는 구조가 흔해요.");
  } else if (has("C")) {
    out.push("탄소는 있지만 수소가 없어서, 일반적인 유기물보다 산화물·할로젠화물처럼 무기 화합물에 가까운 성격이에요.");
  } else {
    out.push("탄소가 없는 무기 화합물 구성이에요. 중심 원자 둘레에 산소·할로젠·수소가 붙는 모양이 흔해요.");
  }

  const ens = els.map(([e]) => [e, electronegativity(info(e).n)] as const).filter((x): x is readonly [string, number] => x[1] !== null);
  if (ens.length >= 2) {
    let best: [string, string, number] = [ens[0][0], ens[1][0], 0];
    for (const [a, ea] of ens) for (const [b, eb] of ens) if (Math.abs(ea - eb) > best[2]) best = [a, b, Math.abs(ea - eb)];
    const d = best[2];
    const kind = d >= 1.7 ? "이온 결합에 가까운 매우 큰 차이예요" : d >= 0.5 ? "극성 공유 결합이 생길 만한 차이예요(전자가 한쪽으로 치우쳐요)" : "전자를 거의 고르게 나눠 갖는 비극성에 가까운 차이예요";
    out.push(`전기 음성도 차이가 가장 큰 짝은 ${info(best[0]).name}${josa(info(best[0]).name, "과", "와")} ${info(best[1]).name}${josa(info(best[1]).name, "으로", "로")} ${d.toFixed(2)}예요. ${kind}.`);
  }

  const organicOnly = els.every(([e]) => ["C", "H", "N", "O", "S", "P", ...HAL].includes(e));
  if (organicOnly && has("C")) {
    const X = HAL.reduce((a, e) => a + (c[e] ?? 0), 0);
    const dbe = (2 * c.C + 2 + (c.N ?? 0) + (c.P ?? 0) - (c.H ?? 0) - X) / 2;
    if (Number.isInteger(dbe) && dbe >= 0) {
      out.push(dbe === 0 ? "수소가 가득 붙은 구성이라 고리나 이중 결합 없이 단일 결합만으로 이어진 사슬 모양이에요." : `수소가 모자란 정도로 따져 보면 고리나 이중·삼중 결합이 합쳐서 약 ${dbe}개 있는 셈이에요. 값이 크면 고리와 겹결합이 많은 납작하고 단단한 구조일 가능성이 있어요.`);
    }
  }

  const bits = sorted.slice(0, 4).map(([e]) => {
    const n = info(e).n;
    return `${info(e).name}${josa(info(e).name, "은", "는")} ${categoryOf(n)}이고 상온에서 ${stateOf(n) === "알 수 없음" ? "상태가 알려지지 않았고" : `${stateOf(n)} 상태`}예요`;
  });
  out.push(`구성 원소를 하나씩 보면, ${bits.join(" / ")}.`);
  if (has("O") && has("H") && (c.O ?? 0) <= (c.H ?? 0)) out.push("산소와 수소가 함께 있어 물과 수소 결합을 만들 수 있고, 그만큼 물에 어느 정도 녹을 가능성이 있어요.");
  if (HAL.some(has) && has("C")) out.push("할로젠이 탄소에 붙은 구성이라 같은 크기의 탄화수소보다 밀도가 높고 반응성이 달라질 수 있어요.");
  const known = sorted.slice(0, 4).map(([e]) => elementInfo(e)).filter((x) => x.detailed);
  if (known.length) out.push(`구성 원소의 쓰임을 보면, ${known.slice(0, 3).map((x) => `${x.name}: ${x.uses.replace(/[.。]\s*$/, "")}`).join(" / ")}.`);
  out.push("위 내용은 원자 구성에서 계산한 일반적인 경향이에요. 같은 구성이라도 실제 구조에 따라 성질이 크게 달라질 수 있어요.");
  return out;
}
