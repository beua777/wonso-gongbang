import { atomScale } from "../game/atomscale";
import { memo, useEffect, useState } from "react";
import { type Bond, type Model, atomStyle, subModel } from "../game/chem";
import type { Focus } from "../game/data";
import { MacroArt } from "./MacroArt";

const BOND = "#a9b8cb";
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const rOf = (el: string) => (el === "H" ? 0.3 : 0.4);

export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useTween(duration: number, run = true) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (reducedMotion()) { setT(1); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const v = clamp((now - t0) / duration);
      setT(v);
      if (v < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [duration, run]);
  return t;
}

function Charge({ q, x, y }: { q: number; x: number; y: number }) {
  const label = `${Math.abs(q) > 1 ? Math.abs(q) : ""}${q > 0 ? "+" : "−"}`;
  const w = label.length > 1 ? 0.5 : 0.34;
  return (
    <g>
      <rect x={x - w / 2} y={y - 0.17} width={w} height={0.34} rx={0.17} fill="#fff" stroke="#1b2a3d" strokeWidth={0.04} />
      <text x={x} y={y + 0.01} textAnchor="middle" dominantBaseline="central" fontSize={0.28} fontWeight={800} fill="#1b2a3d" style={{ fontFamily: "var(--font-body)" }}>{label}</text>
    </g>
  );
}

function AtomDot({ el, x, y, opacity = 1, q = 0, k = 1 }: { el: string; x: number; y: number; opacity?: number; q?: number; k?: number }) {
  const s = atomStyle(el);
  const r = rOf(el) * k;
  return (
    <g opacity={opacity}>
      <circle cx={x} cy={y} r={r} fill={s.fill} stroke="#0a0f14" strokeWidth={0.05 * k} />
      <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={(el === "H" ? 0.36 : 0.42) * k} fontWeight={800} fill={s.text} style={{ fontFamily: "var(--font-body)" }}>
        {el}
      </text>
      {q !== 0 && <Charge q={q} x={x + r * 0.9} y={y - r * 0.95} />}
    </g>
  );
}

function BondLines({ p, q, n, op, grow = 1, dash = false, k: sc = 1 }: { p: [number, number]; q: [number, number]; n: number; op: number[]; grow?: number; dash?: boolean; k?: number }) {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  return (
    <>
      {Array.from({ length: n }, (_, k) => {
        const off = (k - (n - 1) / 2) * 0.17 * sc;
        return (
          <line key={k} x1={p[0] + nx * off} y1={p[1] + ny * off} x2={p[0] + nx * off + dx * grow} y2={p[1] + ny * off + dy * grow}
            stroke={BOND} strokeWidth={0.085 * sc} strokeLinecap="round" strokeDasharray={dash ? "0.14 0.2" : undefined} opacity={op[k] ?? 0} />
        );
      })}
    </>
  );
}

export type View = [number, number, number, number];
export function boxNums(pts: [number, number][], pad = 0.75, min = 2.6): View {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  const w = Math.max(x1 - x0, min), h = Math.max(y1 - y0, min);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return [cx - w / 2, cy - h / 2, w, h];
}
const box = (pts: [number, number][], pad = 0.75, min = 2.6) => boxNums(pts, pad, min).join(" ");

function MolInner({ model, ids, className = "", label, faint = false, compact = false, large = false, only }: { model: Model; ids?: string[]; className?: string; label?: string; faint?: boolean; compact?: boolean; large?: boolean; only?: string[] }) {
  if (model.comp && !model.atoms.length) return <MacroArt model={model} className={className} label={label} faint={faint} compact={compact} large={large} />;
  let m = subModel(model, ids);
  const light = m.atoms.length > 120;
  if (light) {
    const gone = new Set(m.atoms.filter((a) => a.el === "H").map((a) => a.id));
    m = { ...m, atoms: m.atoms.filter((a) => !gone.has(a.id)), bonds: m.bonds.filter((b) => !gone.has(b.a) && !gone.has(b.b)) };
  }
  const byId = Object.fromEntries(m.atoms.map((a) => [a.id, a]));
  const lit = (el: string) => !only || only.length === 0 || only.includes(el);
  const k = atomScale(m.atoms, 0.4);
  if (light) {
    return (
      <svg viewBox={box(m.atoms.map((a) => [a.x, a.y]))} className={className} role="img" aria-label={label} opacity={faint ? 0.35 : 1}>
        {m.bonds.map((b, i) => <line key={i} x1={byId[b.a].x} y1={byId[b.a].y} x2={byId[b.b].x} y2={byId[b.b].y} stroke={BOND} strokeWidth={0.1 * k} strokeLinecap="round" />)}
        {m.atoms.map((a) => <circle key={a.id} cx={a.x} cy={a.y} r={rOf(a.el) * k} fill={atomStyle(a.el).fill} opacity={lit(a.el) ? 1 : 0.12} />)}
      </svg>
    );
  }
  return (
    <svg viewBox={box(m.atoms.map((a) => [a.x, a.y]))} className={className} role="img" aria-label={label} opacity={faint ? 0.35 : 1}>
      {m.bonds.map((b, i) => (
        <g key={i} opacity={lit(byId[b.a].el) && lit(byId[b.b].el) ? 1 : 0.1}><BondLines p={[byId[b.a].x, byId[b.a].y]} q={[byId[b.b].x, byId[b.b].y]} n={b.ionic ? 1 : b.order} op={[1, 1, 1]} dash={b.ionic} k={k} /></g>
      ))}
      {m.atoms.map((a) => <g key={a.id} opacity={lit(a.el) ? 1 : 0.12}><AtomDot el={a.el} x={a.x} y={a.y} q={a.q} k={k} /></g>)}
    </svg>
  );
}

export const Mol = memo(MolInner);

type MAtom = { id: string; el: string; from: [number, number]; to: [number, number]; q?: number };

/** 원자가 움직이고 결합선이 사라지거나 생기는 장면. t 는 0~1. */
export function Morph({ atoms, before, after, t, className = "", view }: { atoms: MAtom[]; before: Bond[]; after: Bond[]; t: number; className?: string; view?: View }) {
  const mv = ease(clamp(t / 0.65));
  const bp = ease(clamp((t - 0.45) / 0.5));
  const pos = (a: MAtom): [number, number] => [a.from[0] + (a.to[0] - a.from[0]) * mv, a.from[1] + (a.to[1] - a.from[1]) * mv];
  const P = Object.fromEntries(atoms.map((a) => [a.id, pos(a)]));
  const keyOf = (b: Bond) => [b.a, b.b].sort().join("~");
  const keys = new Map<string, { a: string; b: string; ob: number; oa: number; ionic?: boolean }>();
  for (const b of before) keys.set(keyOf(b), { a: b.a, b: b.b, ob: b.order, oa: 0, ionic: b.ionic });
  for (const b of after) {
    const k = keyOf(b), e = keys.get(k);
    if (e) { e.oa = b.order; e.ionic = e.ionic || b.ionic; } else keys.set(k, { a: b.a, b: b.b, ob: 0, oa: b.order, ionic: b.ionic });
  }
  const allPts = atoms.flatMap((a) => [a.from, a.to]);
  return (
    <svg viewBox={view ? view.join(" ") : box(allPts, 0.9, 3.4)} className={className} role="img" aria-label="결합이 바뀌는 부분을 확대한 분자 모형">
      {[...keys.values()].map((e, i) => {
        const n = Math.max(e.ob, e.oa);
        const op = Array.from({ length: n }, (_, k) => (k < e.ob ? 1 : 0) * (1 - bp) + (k < e.oa ? 1 : 0) * bp);
        const grow = e.ob === 0 ? Math.max(0.05, bp) : 1;
        return <BondLines key={i} p={P[e.a]} q={P[e.b]} n={e.ionic ? 1 : n} op={op} grow={grow} dash={e.ionic} />;
      })}
      {atoms.map((a) => <AtomDot key={a.id} el={a.el} x={P[a.id][0]} y={P[a.id][1]} q={a.q} />)}
    </svg>
  );
}

/** 원자 조립: 재료 쪽에서 흩어져 있던 원자가 모형 자리로 모이고 결합선이 생긴다. */
export function assemblyAtoms(model: Model, leftEls: string[]): { atoms: MAtom[]; before: Bond[]; after: Bond[] } {
  const left = [...leftEls];
  const isLeft = model.atoms.map((a) => {
    const i = left.indexOf(a.el);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
  const nl = isLeft.filter(Boolean).length;
  const side = Math.max(nl, model.atoms.length - nl);
  const start: [number, number][] = model.atoms.map(() => [0, 0]);
  if (side <= 8) {
    const cnt = { l: 0, r: 0 };
    model.atoms.forEach((_, i) => { const k = isLeft[i] ? cnt.l++ : cnt.r++; start[i] = [isLeft[i] ? -2.8 : 2.8, -1.2 + k * 1.1]; });
  } else {
    // 원자가 많으면 한 줄로 쌓지 않고 분자 양옆에 촘촘한 격자로 모아 둬서 그림이 작아지지 않게 한다.
    const xs = model.atoms.map((a) => a.x), ys = model.atoms.map((a) => a.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const cy = (minY + maxY) / 2;
    const rows = Math.max(4, Math.round(maxY - minY + 2));
    for (const left of [true, false]) {
      const list = model.atoms.map((_, i) => i).filter((i) => isLeft[i] === left).sort((a, b) => model.atoms[a].y - model.atoms[b].y);
      const cols = Math.max(1, Math.ceil(list.length / rows));
      const per = Math.ceil(list.length / cols);
      list.forEach((i, k) => {
        const r = Math.floor(k / cols), c = k % cols;
        start[i] = [left ? minX - 2.4 - c * 1.0 : maxX + 2.4 + c * 1.0, cy + (r - (per - 1) / 2) * (rows / Math.max(per, 1)) * 1.0];
      });
    }
  }
  const atoms: MAtom[] = model.atoms.map((a, i) => ({ id: a.id, el: a.el, from: start[i], to: [a.x, a.y], q: a.q }));
  return { atoms, before: [], after: model.bonds };
}

export function FocusMorph({ focus, t, className }: { focus: Focus; t: number; className?: string }) {
  return <Morph atoms={focus.atoms} before={focus.before} after={focus.after} t={t} className={className} />;
}
