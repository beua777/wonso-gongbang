import { atomScale } from "../game/atomscale";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Model, atomStyle } from "../game/chem";
import { type Geo, geoFromXYZ, optimize3D } from "../game/ff3d";
import { Mol } from "./Mol";
import { ViewButtons, ViewCube } from "./ViewCube";

const MIN_Z = 0.5, MAX_Z = 10;
const clampZ = (z: number) => Math.max(MIN_Z, Math.min(MAX_Z, z));

/** 2차원 그림에서 결합하지 않은 원자끼리 겹치거나, 결합선이 너무 짧아 알아보기 어려운지. */
function crowded2D(m: Model): boolean {
  const a = m.atoms;
  if (a.length < 10 || a.length > 400) return false;
  const linked = new Set(m.bonds.flatMap((b) => [`${b.a}|${b.b}`, `${b.b}|${b.a}`]));
  let close = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = i + 1; j < a.length; j++) {
      const d = Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y);
      if (d < 0.85 && !linked.has(`${a[i].id}|${a[j].id}`)) close++;
    }
  return close >= 2;
}

function View3D({ geo, yaw, pitch, label, only, hideH, pivot, moving }: { geo: Geo; yaw: number; pitch: number; label: string; only: string[]; hideH: boolean; pivot: number | null; moving?: boolean }) {
  const lit = (el: string) => only.length === 0 || only.includes(el);
  const vis = (i: number) => !(hideH && geo.atoms[i].el === "H");
  const { R, cen } = useMemo(() => {
    const v = geo.atoms.filter((a) => !(hideH && a.el === "H"));
    const n = v.length || 1;
    const pa = pivot != null ? geo.atoms[pivot] : null;
    const c = pa ? { x: pa.x, y: pa.y, z: pa.z } : hideH ? { x: v.reduce((t, a) => t + a.x, 0) / n, y: v.reduce((t, a) => t + a.y, 0) / n, z: v.reduce((t, a) => t + a.z, 0) / n } : { x: 0, y: 0, z: 0 };
    return { R: Math.max(0, ...v.map((a) => Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z))) + 0.9, cen: c };
  }, [geo, hideH, pivot]);
  const sc = useMemo(() => atomScale(hideH ? geo.atoms.filter((x) => x.el !== "H") : geo.atoms, 0.5), [geo, hideH]);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const pts = geo.atoms.map((a, i) => {
    const ax = a.x - cen.x, ay = a.y - cen.y, az = a.z - cen.z;
    const x1 = ax * cy + az * sy, z1 = -ax * sy + az * cy;
    const y2 = ay * cp - z1 * sp, z2 = ay * sp + z1 * cp;
    const f = 1 / (1 - z2 / (R * 2.8));
    return { i, el: a.el, x: x1 * f, y: y2 * f, z: z2, f };
  });
  const els3 = [...new Set(geo.atoms.filter((_, i) => vis(i)).map((a) => a.el))];
  const items: { z: number; node: ReactNode }[] = [];
  const big = geo.atoms.length > 300;
  const near = (z: number) => (z + R) / (2 * R);
  geo.bonds.forEach((b, k) => {
    if (big && moving && geo.atoms.length > 600) return;
    if (!vis(b.a) || !vis(b.b)) return;
    const p = pts[b.a], q = pts[b.b];
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const n = big ? 1 : Math.min(3, b.order);
    const bo = lit(geo.atoms[b.a].el) && lit(geo.atoms[b.b].el) ? 1 : 0.07;
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const w = (0.1 / n + 0.03) * ((p.f + q.f) / 2) * sc * (big ? 1.1 : 1);
    [[p, geo.atoms[b.a].el, mx, my], [q, geo.atoms[b.b].el, mx, my]].forEach(([e, el, ex, ey], side) => {
      const a0 = e as typeof p, c = atomStyle(el as string).fill;
      const rr = ((el as string) === "H" ? 0.34 : 0.5) * a0.f * 0.9 * sc;
      const ox = (ex as number) - a0.x, oy = (ey as number) - a0.y, ol = Math.hypot(ox, oy) || 1;
      const sh = Math.min(rr, ol * 0.9);
      const a = { ...a0, x: a0.x + (ox / ol) * sh, y: a0.y + (oy / ol) * sh };
      items.push({
        z: (a.z * 2 + (side ? p.z : q.z)) / 3 - 0.01,
        node: big ? (
          <line key={`b${k}-${side}`} x1={a.x} y1={a.y} x2={ex as number} y2={ey as number} stroke={c} strokeWidth={w} strokeLinecap="round" opacity={bo * (0.3 + 0.7 * near(a.z))} />
        ) : (
          <g key={`b${k}-${side}`} opacity={bo * (big ? 0.3 + 0.7 * near(a.z) : 0.8 + 0.2 * near(a.z))}>
            {Array.from({ length: n }, (_, t) => {
              const off = (t - (n - 1) / 2) * 0.15 * ((p.f + q.f) / 2) * sc;
              return (
                <g key={t}>
                  {!big && <line x1={a.x + nx * off} y1={a.y + ny * off} x2={(ex as number) + nx * off} y2={(ey as number) + ny * off} stroke="#10202f" strokeWidth={w + 0.03} strokeLinecap="round" />}
                  <line x1={a.x + nx * off} y1={a.y + ny * off} x2={(ex as number) + nx * off} y2={(ey as number) + ny * off} stroke={c} strokeWidth={w} strokeLinecap="round" />
                </g>
              );
            })}
          </g>
        ),
      });
    });
  });
  pts.forEach((p) => {
    if (!vis(p.i)) return;
    const s0 = atomStyle(p.el);
    const r = (p.el === "H" ? 0.34 : 0.5) * p.f * sc * (big ? 0.55 : 1);
    items.push({
      z: p.z,
      node: big ? (
        <circle key={`a${p.i}`} data-atom={p.i} cx={p.x} cy={p.y} r={r} fill={s0.fill} stroke="#0a0f14" strokeOpacity={0.5} strokeWidth={0.02} opacity={lit(p.el) ? 0.3 + 0.7 * near(p.z) : 0.1} style={{ cursor: "pointer" }} />
      ) : (
        <g key={`a${p.i}`} data-atom={p.i} style={{ cursor: "pointer" }} opacity={lit(p.el) ? (big ? 0.3 + 0.7 * near(p.z) : 0.82 + 0.18 * near(p.z)) : 0.1}>
          {pivot === p.i && <circle cx={p.x} cy={p.y} r={r * 1.35} fill="none" stroke="#f5b400" strokeWidth={0.08} strokeDasharray="0.18 0.12" />}
          {!big && <ellipse cx={p.x + r * 0.15} cy={p.y + r * 1.05} rx={r * 0.8} ry={r * 0.2} fill="#0a0f14" opacity={0.14} />}
          <circle cx={p.x} cy={p.y} r={r} fill={`url(#sph-${p.el})`} stroke="#0a0f14" strokeOpacity={0.55} strokeWidth={0.025} />
          {(!big || (p.el !== "H" && sc > 0.5)) && <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={(p.el === "H" ? 0.3 : 0.4) * p.f * sc * (big ? 0.55 : 1)} fontWeight={800} fill={s0.text}>{p.el}</text>}
        </g>
      ),
    });
  });
  items.sort((a, b) => a.z - b.z);
  return (
    <svg viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} className="mv-svg" role="img" aria-label={label}>
      <defs>
        {els3.map((el) => {
          const c = atomStyle(el).fill;
          return (
            <radialGradient key={el} id={`sph-${el}`} cx="35%" cy="30%" r="80%">
              <stop offset="0" stopColor={c} />
              <stop offset="1" stopColor={c} />
            </radialGradient>
          );
        })}
      </defs>
      <radialGradient id="sph-shade" cx="38%" cy="32%" r="75%">
        <stop offset="0.5" stopColor="#000" stopOpacity={0} />
        <stop offset="1" stopColor="#000" stopOpacity={0.5} />
      </radialGradient>
      {items.map((it) => it.node)}
    </svg>
  );
}

/** 물질 상세의 분자 그림: 2D/3D 전환, 확대·축소(휠, 두 손가락, ＋/－), 끌어서 옮기기(3D는 돌리기). */
export function MolViewer({ model, label, className = "" }: { model: Model; label: string; className?: string }) {
  const hasStructure = model.atoms.length > 0 && !model.comp;
  const geo = useMemo(() => {
    if (!hasStructure) return null;
    const own = geoFromXYZ(model);
    if (own) return own;
    try { const g = optimize3D(model); if (g && g.strainPerHeavy > 2) { const g2 = optimize3D(model, 1.2, 4, true); if (g2 && g2.strainPerHeavy < g.strainPerHeavy) return g2; } return g; } catch { return null; }
  }, [model, hasStructure]);
  const auto = useMemo(() => !!geo && (model.atoms.some((a) => a.z !== undefined) || crowded2D(model)), [geo, model]);
  const [mode, setMode] = useState<"2d" | "3d">(auto ? "3d" : "2d");
  const [only, setOnly] = useState<string[]>([]);
  const [noH, setNoH] = useState(model.atoms.length > 300);
  const els = useMemo(() => [...new Set(model.atoms.map((a) => a.el))].sort((a, b) => (a === "C" ? -1 : b === "C" ? 1 : a === "H" ? 1 : b === "H" ? -1 : a.localeCompare(b))), [model]);
  const [z, setZ] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pivot, setPivot] = useState<number | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<"rot" | "move">("rot");
  const [rot, setRot] = useState({ yaw: 0.6, pitch: -0.35 });
  const box = useRef<HTMLDivElement>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const [moving, setMoving] = useState(false);
  const stopT = useRef(0);
  const acc = useRef({ x: 0, y: 0 });
  const raf = useRef(0);

  useEffect(() => { setMode(auto ? "3d" : "2d"); setZ(1); setPan({ x: 0, y: 0 }); setPivot(null); setOnly([]); setNoH(model.atoms.length > 300); }, [auto, model]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); setZ((v) => clampZ(v * Math.exp(-e.deltaY * 0.0015))); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [hasStructure]);

  const hasH = els.includes("H");
  const shown = useMemo(() => {
    if (!noH) return model;
    const gone = new Set(model.atoms.filter((a) => a.el === "H").map((a) => a.id));
    return { ...model, atoms: model.atoms.filter((a) => !gone.has(a.id)), bonds: model.bonds.filter((b) => !gone.has(b.a) && !gone.has(b.b)) };
  }, [noH, model]);
  const toggleH = () => { const next = !noH; setNoH(next); if (next) { setOnly((o) => o.filter((x) => x !== "H")); if (pivot != null && geo?.atoms[pivot].el === "H") setPivot(null); } };
  const pick = (i: number) => setPivot((p) => (p === i ? null : i));

  if (!hasStructure) return <Mol model={model} className={className} label={label} large />;

  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    press.current = ptrs.current.size === 1 ? { x: e.clientX, y: e.clientY } : null;
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; pinch.current = Math.hypot(a.x - b.x, a.y - b.y); }
  };
  const move = (e: React.PointerEvent) => {
    const p = ptrs.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) setZ((v) => clampZ(v * (d / pinch.current)));
      pinch.current = d;
      return;
    }
    if (mode === "3d" && drag === "rot" && !e.shiftKey) {
      setMoving(true); clearTimeout(stopT.current); stopT.current = window.setTimeout(() => setMoving(false), 180);
      acc.current.x += dx; acc.current.y += dy;
      if (!raf.current) raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        const { x, y } = acc.current; acc.current = { x: 0, y: 0 };
        setRot((r) => ({ yaw: r.yaw + x * 0.012, pitch: Math.max(-1.5, Math.min(1.5, r.pitch + y * 0.012)) }));
      });
    }
    else setPan((v) => ({ x: v.x + dx, y: v.y + dy }));
  };
  const up = (e: React.PointerEvent) => {
    const s = press.current;
    press.current = null;
    ptrs.current.delete(e.pointerId);
    pinch.current = 0;
    if (e.type !== "pointerup" || !s || mode !== "3d" || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 5) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-atom]");
    if (hit) pick(Number(hit.getAttribute("data-atom")));
  };
  const reset = () => { setZ(1); setPan({ x: 0, y: 0 }); setPivot(null); setRot({ yaw: 0.6, pitch: -0.35 }); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "+" || e.key === "=") setZ((v) => clampZ(v * 1.25));
    else if (e.key === "-") setZ((v) => clampZ(v / 1.25));
    else if (e.key === "0") reset();
    else if (mode === "3d" && e.key.startsWith("Arrow")) {
      e.preventDefault();
      setRot((r) => ({ yaw: r.yaw + (e.key === "ArrowLeft" ? -0.15 : e.key === "ArrowRight" ? 0.15 : 0), pitch: r.pitch + (e.key === "ArrowUp" ? -0.15 : e.key === "ArrowDown" ? 0.15 : 0) }));
    }
  };

  return (
    <div className={`mv ${className}`}>
      <div className="mv-bar">
        <div className="seg" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={mode === "2d"} onClick={() => setMode("2d")}>2D</button>
          <button type="button" aria-pressed={mode === "3d"} disabled={!geo} onClick={() => setMode("3d")}>3D</button>
        </div>
        {mode === "3d" && (
          <div className="seg" role="group" aria-label="끌기 동작">
            <button type="button" aria-pressed={drag === "rot"} onClick={() => setDrag("rot")}>돌리기</button>
            <button type="button" aria-pressed={drag === "move"} onClick={() => setDrag("move")}>옮기기</button>
          </div>
        )}
        <div className="mv-zoom">
          <button type="button" aria-label="축소" onClick={() => setZ((v) => clampZ(v / 1.25))}>－</button>
          <span aria-live="polite">{Math.round(z * 100)}%</span>
          <button type="button" aria-label="확대" onClick={() => setZ((v) => clampZ(v * 1.25))}>＋</button>
          {hasH && <button type="button" className="mv-noh" aria-pressed={noH} title="수소 원자를 숨겨 탄소·산소 같은 뼈대를 더 잘 보여 줘요" onClick={toggleH}>수소 숨기기</button>}
          {mode === "3d" && <button type="button" disabled={pivot == null} title="돌리는 기준을 분자 가운데(원점)로 되돌려요" onClick={() => setPivot(null)}>원점</button>}
          <button type="button" onClick={reset}>처음으로</button>
        </div>
      </div>
      <div ref={box} className="mv-stage" tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={`${label} (끌어서 ${mode === "3d" ? "돌리기" : "옮기기"}, 휠이나 두 손가락으로 확대·축소)`}>
        {mode === "3d" && geo && <ViewCube rot={rot} onTurn={setRot} />}
        <div className="mv-inner" style={{ width: `${z * 100}%`, height: `${z * 100}%`, left: `${((1 - z) / 2) * 100}%`, top: `${((1 - z) / 2) * 100}%`, transform: `translate(${pan.x}px, ${pan.y}px)` }}>
          {mode === "3d" && geo ? <View3D geo={geo} yaw={rot.yaw} pitch={rot.pitch} label={`${label} 3차원 모형`} only={only} hideH={noH} pivot={pivot} moving={moving} /> : <Mol model={shown} className="mv-svg" label={label} only={only} />}
        </div>
      </div>
      {mode === "3d" && geo && <ViewButtons rot={rot} onTurn={setRot} />}
      {els.length > 1 && (
        <div className="mv-els" role="group" aria-label="특정 원소만 보기">
          <span>원소만 보기</span>
          {els.map((e) => <button key={e} type="button" className="mv-el" aria-pressed={only.includes(e)} disabled={noH && e === "H"} title={noH && e === "H" ? "수소 숨기기가 켜져 있어요" : undefined} onClick={() => setOnly((o) => (o.includes(e) ? o.filter((x) => x !== e) : [...o, e]))}>{e}</button>)}
          {only.length > 0 && <button type="button" className="mv-el" onClick={() => setOnly([])}>전체</button>}
        </div>
      )}
      <p className="mv-hint">
        {mode === "3d" ? `위의 돌리기·옮기기로 끌기 동작을 바꿔요(Shift를 누른 채 끌어도 옮겨요). 원자를 한 번 콕 누르면 그 원자${pivot != null && geo ? `(${geo.atoms[pivot].el})` : ""}가 돌리는 기준이 되고, '원점'으로 되돌려요. ` : "끌어서 옮겨요. "}휠이나 두 손가락으로 확대·축소해요.
        {mode === "3d" && " 3D는 간이 힘장으로 맞춘 대략적인 모양이에요."}
        {auto && mode === "3d" && " 2D로는 원자가 겹쳐 보여서 3D로 먼저 보여 드려요."}
      </p>
    </div>
  );
}
