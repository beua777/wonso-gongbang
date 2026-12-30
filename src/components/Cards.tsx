import type { ReactNode } from "react";
import { EL, type Substance, atomStyle, fmt } from "../game/chem";
import { displayName } from "../game/engine";
import { Mol } from "./Mol";

export function ItemCard({ s, onClick, drag = true, active = false, badge, compact = false }: { s: Substance; onClick?: () => void; drag?: boolean; active?: boolean; badge?: ReactNode; compact?: boolean }) {
  const isEl = s.kind === "element";
  const name = displayName(s);
  const formulaText = fmt(s.formula);
  const label = isEl ? `${name} (${s.formula}), 원자번호 ${EL[s.id].n}` : `${name} · ${fmt(s.formula)}`;
  const cls = `card ${s.kind} ${active ? "active" : ""} ${compact ? "compact" : ""}`;
  const body = isEl ? (
    <>
      <span className="card-no">{EL[s.id].n}</span>
      <span className="card-sym" style={{ background: atomStyle(s.id).fill, color: atomStyle(s.id).text }}>{s.id}</span>
      <span className="card-name">{name}</span>
    </>
  ) : (
    <>
      {s.kind === "virtual" && <span className="card-tag">가상</span>}
      <Mol model={s.model} ids={s.cardIds} className="card-mol" />
      <span className={`card-name ${name.length > 14 ? "card-name-long" : ""}`}>
        {name} {s.name && formulaText.length <= 14 && <span className="card-formula">· {formulaText}</span>}
      </span>
    </>
  );
  const props = {
    className: cls,
    "aria-label": label,
    draggable: drag,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("text/plain", s.id); e.dataTransfer.effectAllowed = "copy"; },
  };
  return onClick ? (
    <button type="button" onClick={onClick} {...props}>{body}{badge}</button>
  ) : (
    <div {...props}>{body}{badge}</div>
  );
}
