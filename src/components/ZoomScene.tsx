import { useEffect, useMemo, useRef, useState } from "react";
import type { Bond } from "../game/chem";
import { Morph, boxNums, type View } from "./Mol";

type MAtom = { id: string; el: string; from: [number, number]; to: [number, number]; q?: number };

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const MAX_Z = 12;

type Cam = { z: number; cx: number; cy: number };

/**
 * 원자가 많은 조립 연출: 처음에는 전체를 보여 주다가 가까이 다가가 원자가 모이는 모습을 보여 주고, 끝에서 다시 전체 모양으로 물러난다.
 * 사용자가 확대·축소·끌기를 하면 자동 카메라는 멈춘다.
 */
export function ZoomScene({ atoms, before, after, t }: { atoms: MAtom[]; before: Bond[]; after: Bond[]; t: number }) {
  const full = useMemo(() => boxNums(atoms.flatMap((a) => [a.from, a.to]), 0.9, 3.4), [atoms]);
  const target = useMemo(() => boxNums(atoms.map((a) => a.to), 0, 1), [atoms]);
  const [manual, setManual] = useState<Cam | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  const [fx, fy, fw, fh] = full;
  const fcx = fx + fw / 2, fcy = fy + fh / 2;
  const zIn = clamp(fw / 18, 1, 8);

  const auto = (): Cam => {
    const a = ease(clamp(t / 0.16)), b = ease(clamp((t - 0.84) / 0.16)), hold = a * (1 - b);
    const s = ease(clamp((t - 0.12) / 0.7));
    const [tx, ty, tw, th] = target;
    const px = lerp(tx + tw * 0.2, tx + tw * 0.8, s), py = lerp(ty + th * 0.25, ty + th * 0.75, s);
    return { z: lerp(1, zIn, hold), cx: lerp(fcx, px, hold), cy: lerp(fcy, py, hold) };
  };
  const cam = manual ?? auto();
  const camRef = useRef(cam);
  camRef.current = cam;
  const view: View = [cam.cx - fw / cam.z / 2, cam.cy - fh / cam.z / 2, fw / cam.z, fh / cam.z];

  const zoomBy = (k: number) => setManual((m) => { const c = m ?? camRef.current; return { ...c, z: clamp(c.z * k, 1, MAX_Z) }; });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.25 : 0.8); };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const down = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setManual((m) => m ?? camRef.current);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const svg = wrap.current?.querySelector("svg");
    if (!d || !svg) return;
    const r = svg.getBoundingClientRect();
    const vw = fw / camRef.current.z, vh = fh / camRef.current.z;
    const scale = Math.min(r.width / vw, r.height / vh) || 1;
    const dx = (e.clientX - d.x) / scale, dy = (e.clientY - d.y) / scale;
    drag.current = { x: e.clientX, y: e.clientY };
    setManual((m) => (m ? { ...m, cx: m.cx - dx, cy: m.cy - dy } : m));
  };
  const up = () => { drag.current = null; };

  return (
    <div className="zoom-scene" ref={wrap}>
      <div className="zoom-view" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <Morph atoms={atoms} before={before} after={after} t={t} className="stage-svg stage-svg-big" view={view} />
      </div>
      <div className="zoom-bar" role="group" aria-label="확대와 이동">
        <button type="button" className="zoom-btn" onClick={() => zoomBy(1.5)} aria-label="확대">＋</button>
        <button type="button" className="zoom-btn" onClick={() => zoomBy(1 / 1.5)} aria-label="축소">－</button>
        <button type="button" className="zoom-btn zoom-txt" onClick={() => setManual({ z: 1, cx: fcx, cy: fcy })}>전체 보기</button>
        <button type="button" className={`zoom-btn zoom-txt ${manual ? "" : "zoom-on"}`} onClick={() => setManual(null)} aria-pressed={!manual}>자동 확대</button>
      </div>
      <p className="zoom-hint">{manual || zIn < 1.3 ? "끌어서 옮기고, 휠이나 ＋/－로 확대해 보세요." : "원자가 많아서 가까이 다가가 보여 줘요. 직접 확대하려면 ＋를 누르거나 끌어 보세요."}</p>
    </div>
  );
}
