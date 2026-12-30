import { composition, type Substance } from "../game/chem";
import { describeComposition } from "../game/describe";

function structureLine(s: Substance): string {
  const m = s.model;
  if (m.comp || !m.bonds.length) return "";
  const heavy = m.atoms.filter((a) => a.el !== "H");
  const dbl = m.bonds.filter((b) => b.order === 2).length, tri = m.bonds.filter((b) => b.order === 3).length;
  const rings = m.bonds.length - m.atoms.length + 1;
  const parts = [`그림에는 원자 ${m.atoms.length}개가 결합 ${m.bonds.length}개로 이어져 있고, 수소를 뺀 뼈대 원자는 ${heavy.length}개예요`];
  if (dbl + tri) parts.push(`이중 결합 ${dbl}개${tri ? `, 삼중 결합 ${tri}개` : ""}가 있어요`);
  else parts.push("모두 단일 결합이에요");
  if (rings > 0 && !m.bonds.some((b) => b.ionic)) parts.push(`고리 구조가 ${rings}개 들어 있어요`);
  return `${parts.join(". ")}.`;
}

/** 원자 구성으로 읽어 낸 긴 설명. 합성 결과와 물질 상세에서 같이 쓴다. */
export function Reading({ s, open = false }: { s: Substance; open?: boolean }) {
  const lines = describeComposition(s.model.comp ?? composition(s.model));
  const g = structureLine(s);
  if (g) lines.splice(Math.min(1, lines.length), 0, g);
  return (
    <details className="mt-3 rounded-lg border border-[#d6dfe8] bg-[#f6f8fb] p-3" open={open}>
      <summary className="cursor-pointer text-[14px] font-bold text-[#0f1f30]">구성으로 읽어 보기</summary>
      <div className="mt-2 space-y-2 text-[14px] leading-relaxed text-[#3b4c60]">{lines.map((t, i) => <p key={i}>{t}</p>)}</div>
    </details>
  );
}
