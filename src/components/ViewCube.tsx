import { useEffect, useRef } from "react";

type Rot = { yaw: number; pitch: number };
const TAU = Math.PI * 2;
const TOP = 1.5;

type Props = { rot: Rot; onTurn: (r: Rot) => void; flip?: boolean; className?: string };

function useGo({ rot, onTurn, flip = false }: Props) {
  const raf = useRef(0);
  const cur = useRef(rot);
  cur.current = rot;
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const go = (yaw: number, pitch: number) => {
    cancelAnimationFrame(raf.current);
    const from = cur.current;
    const dy = ((((yaw - from.yaw) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
    const t0 = performance.now(), dur = 520;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      onTurn({ yaw: from.yaw + dy * e, pitch: from.pitch + (pitch - from.pitch) * e });
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  const up = flip ? TOP : -TOP;
  const views = [
    { n: "앞", yaw: 0, pitch: 0 },
    { n: "뒤", yaw: Math.PI, pitch: 0 },
    { n: "왼", yaw: Math.PI / 2, pitch: 0 },
    { n: "오", yaw: -Math.PI / 2, pitch: 0 },
    { n: "위", yaw: 0, pitch: up },
    { n: "아래", yaw: 0, pitch: -up },
  ];
  return { go, views };
}

/** 정육면체 면을 누르면 3D 화면이 그 방향으로 부드럽게 돌아가요. flip: 세로 방향이 위쪽인 좌표(층 모형)면 true. */
export function ViewCube(props: Props) {
  const { rot, flip = false, className = "" } = props;
  const { go, views } = useGo(props);
  const T: Record<string, string> = {
    앞: "translateZ(var(--c))",
    뒤: "rotateY(180deg) translateZ(var(--c))",
    왼: "rotateY(-90deg) translateZ(var(--c))",
    오: "rotateY(90deg) translateZ(var(--c))",
    위: "rotateX(90deg) translateZ(var(--c))",
    아래: "rotateX(-90deg) translateZ(var(--c))",
  };
  const faces = views.map((v) => ({ ...v, t: T[v.n] }));
  return _cube(go, faces, rot, flip, className);
}

/** 정육면체가 가린 면까지 고를 수 있는 방향 버튼 줄. */
export function ViewButtons(props: Props) {
  const { go, views } = useGo(props);
  return (
    <div className="vbtns" role="group" aria-label="보는 방향">
      <span>보는 방향</span>
      {views.map((v) => <button key={v.n} type="button" className="mv-el" onClick={() => go(v.yaw, v.pitch)}>{v.n}</button>)}
    </div>
  );
}

function _cube(go: (y: number, p: number) => void, faces: { n: string; t: string; yaw: number; pitch: number }[], rot: Rot, flip: boolean, className: string) {
  const deg = (r: number) => `${(r * 180) / Math.PI}deg`;
  const spots: { k: string; x: number; y: number; z: number; yaw: number; pitch: number }[] = [];
  for (const sx of [-1, 0, 1]) for (const sv of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
    if ([sx, sv, sz].filter(Boolean).length < 2) continue;
    spots.push({ k: `${sx},${sv},${sz}`, x: sx * 24, y: -sv * 24, z: sz * 24, yaw: Math.atan2(-sx, sz), pitch: sv * (flip ? 1 : -1) * (sx || sz ? 0.7 : 1.5) });
  }
  return (
    <div className={`vcube ${className}`} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} role="group" aria-label="보는 방향 바꾸기">
      <div className="vcube-body" style={{ transform: `rotateX(${deg(flip ? -rot.pitch : rot.pitch)}) rotateY(${deg(rot.yaw)})` }}>
        {spots.map((d) => (
          <button key={d.k} type="button" className="vcube-dot" style={{ transform: `translate3d(${d.x}px, ${d.y}px, ${d.z}px) rotateY(${deg(-rot.yaw)}) rotateX(${deg(flip ? rot.pitch : -rot.pitch)})` }} aria-label={`${d.k} 모서리 쪽에서 보기`} onClick={() => go(d.yaw, d.pitch)} />
        ))}
        {faces.map((f) => (
          <button key={f.n} type="button" className="vcube-face" style={{ transform: f.t }} aria-label={`${f.n}쪽에서 보기`} onClick={() => go(f.yaw, f.pitch)}>{f.n}</button>
        ))}
      </div>
    </div>
  );
}
