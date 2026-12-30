import { useEffect, useMemo, useRef, useState } from "react";
import { ViewButtons, ViewCube } from "./ViewCube";
import { type Model, type Substance, atomStyle, composition } from "../game/chem";
import { type Fold, useFold } from "../game/fold";
import { fmtMass, molarMass } from "../game/mass";

const prefersReduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const FRAME = "#c3cfdc";
const SIZE = 760;

function fit(minX: number, maxX: number, minY: number, maxY: number, w: number, h: number, pad: number) {
  const s = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1e-6), (h - 2 * pad) / Math.max(maxY - minY, 1e-6));
  return { s, ox: w / 2 - ((minX + maxX) / 2) * s, oy: h / 2 - ((minY + maxY) / 2) * s };
}

const Frame = ({ w, h }: { w: number; h: number }) => (
  <rect x="2" y="2" width={w - 4} height={h - 4} rx="8" fill="#fbfcfe" stroke={FRAME} strokeWidth="1.2" strokeDasharray="4 3" />
);

const Tag = ({ text }: { text: string }) => (
  <text x="8" y="12" fontSize="8" fontWeight="800" fill="#4d5e72">{text}</text>
);

/* ───────── 원자 구성 비율 그림: 원자 수 비율을 원 크기로 ───────── */
type Bubble = { el: string; n: number; x: number; y: number; r: number };
const packCache = new Map<string, Bubble[]>();
function pack(comp: Record<string, number>): Bubble[] {
  const key = Object.keys(comp).sort().map((k) => k + comp[k]).join("");
  const hit = packCache.get(key);
  if (hit) return hit;
  const list = Object.entries(comp).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 12);
  const max = list[0]?.[1] ?? 1;
  const bs: Bubble[] = list.map(([el, n]) => ({ el, n, x: 0, y: 0, r: Math.max(0.24, Math.sqrt(n / max)) }));
  for (let i = 1; i < bs.length; i++) {
    const b = bs[i];
    let placed = false;
    for (let d = bs[0].r * 0.6; !placed && d < 40; d += 0.04) {
      const steps = Math.max(12, Math.round(d * 14));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2 + i * 1.7;
        const x = d * Math.cos(a), y = d * Math.sin(a);
        if (bs.slice(0, i).every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + b.r + 0.06)) { b.x = x; b.y = y; placed = true; break; }
      }
    }
  }
  packCache.set(key, bs);
  return bs;
}

function BubbleArt({ comp, w, h, tag, compact, frame }: { comp: Record<string, number>; w: number; h: number; tag?: string; compact: boolean; frame: boolean }) {
  const bs = useMemo(() => pack(comp), [comp]);
  const f = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const b of bs) { x0 = Math.min(x0, b.x - b.r); x1 = Math.max(x1, b.x + b.r); y0 = Math.min(y0, b.y - b.r); y1 = Math.max(y1, b.y + b.r); }
    return fit(x0, x1, y0, y1, w, h, frame ? 9 : 5);
  }, [bs, w, h, frame]);
  const minLabel = compact ? 14 : 6.5;
  return (
    <>
      {frame && <Frame w={w} h={h} />}
      {bs.map((b) => {
        const r = b.r * f.s;
        const st = atomStyle(b.el);
        return (
          <g key={b.el}>
            <circle cx={b.x * f.s + f.ox} cy={b.y * f.s + f.oy} r={r} fill={st.fill} stroke="#51647a" strokeOpacity="0.55" strokeWidth="0.9" />
            {r >= minLabel && (
              <text x={b.x * f.s + f.ox} y={b.y * f.s + f.oy} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(r * 0.95, 17)} fontWeight="800" fill={st.text}>{b.el}</text>
            )}
          </g>
        );
      })}
      {tag && !compact && <Tag text={tag} />}
    </>
  );
}

/* ───────── 단백질 뼈대(Cα): 카드용 정지 그림 ───────── */
const hue = (t: number) => Math.round(240 * (1 - t));

function ProteinSvg({ fold, w, h, compact, tag }: { fold: Fold; w: number; h: number; compact: boolean; tag?: string }) {
  const bands = useMemo(() => {
    const { n, pts: p } = fold;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, p[3 * i]); x1 = Math.max(x1, p[3 * i]); y0 = Math.min(y0, p[3 * i + 1]); y1 = Math.max(y1, p[3 * i + 1]); }
    const f = fit(x0, x1, y0, y1, w, h, 9);
    const nb = Math.min(30, n - 1);
    const out: { d: string; color: string }[] = [];
    for (let b = 0; b < nb; b++) {
      const i0 = Math.floor((b * (n - 1)) / nb), i1 = Math.floor(((b + 1) * (n - 1)) / nb);
      const X = (i: number) => p[3 * i] * f.s + f.ox, Y = (i: number) => p[3 * i + 1] * f.s + f.oy;
      let d = `M${X(i0).toFixed(1)} ${Y(i0).toFixed(1)}`;
      for (let i = i0 + 1; i <= i1; i++) {
        d += i === i1 ? `L${X(i).toFixed(1)} ${Y(i).toFixed(1)}` : `Q${X(i).toFixed(1)} ${Y(i).toFixed(1)} ${((X(i) + X(i + 1)) / 2).toFixed(1)} ${((Y(i) + Y(i + 1)) / 2).toFixed(1)}`;
      }
      out.push({ d, color: `hsl(${hue((b + 0.5) / nb)} 72% 46%)` });
    }
    return out;
  }, [fold, w, h]);
  const sw = compact ? 2.4 : fold.n < 160 ? 2 : 1.4;
  return (
    <>
      <Frame w={w} h={h} />
      {bands.map((b, i) => <path key={i} d={b.d} fill="none" stroke={b.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />)}
      {tag && !compact && <Tag text={tag} />}
    </>
  );
}

/* ───────── 단백질 뼈대: 상세용 돌려 보는 그림 ───────── */
/** Cα 점들을 부드러운 곡선(Catmull-Rom)으로 이어 점을 늘린다. 점이 많은 단백질일수록 덜 쪼갠다. */
function smoothTrace(f: Fold): { n: number; pts: Float32Array; radius: number } {
  const { n, pts: p } = f;
  const sub = n < 250 ? 5 : n < 500 ? 3 : n < 800 ? 2 : 1;
  if (sub === 1) return { n, pts: p, radius: f.radius };
  const m = (n - 1) * sub + 1;
  const out = new Float32Array(m * 3);
  const at = (i: number, k: number) => p[3 * Math.max(0, Math.min(n - 1, i)) + k];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < sub; j++) {
      const t = j / sub, t2 = t * t, t3 = t2 * t;
      for (let k = 0; k < 3; k++) {
        const p0 = at(i - 1, k), p1 = at(i, k), p2 = at(i + 1, k), p3 = at(i + 2, k);
        out[3 * (i * sub + j) + k] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      }
    }
  }
  for (let k = 0; k < 3; k++) out[3 * (m - 1) + k] = at(n - 1, k);
  return { n: m, pts: out, radius: f.radius };
}

function renderBackbone(ctx: CanvasRenderingContext2D, f: { n: number; pts: Float32Array; radius: number }, ay: number, ax: number, thin: number) {
  const { n, pts: p } = f;
  const ca = Math.cos(ay), sa = Math.sin(ay), cb = Math.cos(ax), sb = Math.sin(ax);
  const sc = (SIZE * 0.46) / f.radius;
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
    const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
    X[i] = SIZE / 2 + x1 * sc;
    Y[i] = SIZE / 2 + (y * cb - z1 * sb) * sc;
    Z[i] = (y * sb + z1 * cb) / f.radius;
  }
  const order = Array.from({ length: n - 1 }, (_, i) => i + 1).sort((a, b) => Z[a] + Z[a - 1] - (Z[b] + Z[b - 1]));
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.lineCap = "round";
  const base = SIZE * (0.010 + 0.012 * (1 - Math.min(1, thin / 600)));
  for (const i of order) {
    const d = (Z[i] + Z[i - 1]) / 2;
    const k = (d + 1) / 2;
    ctx.strokeStyle = `hsla(${hue(i / (n - 1))}, 74%, ${58 - 16 * k}%, ${0.55 + 0.45 * k})`;
    ctx.lineWidth = base * (0.75 + 0.6 * k);
    ctx.beginPath();
    ctx.moveTo(X[i - 1], Y[i - 1]);
    ctx.lineTo(X[i], Y[i]);
    ctx.stroke();
  }
}

function ProteinCanvas({ fold, label, faint, className }: { fold: Fold; label: string; faint: boolean; className: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const rot = useRef({ ay: 0.5, ax: -0.3 });
  const grab = useRef<{ x: number; y: number; id: number } | null>(null);
  const draw = useRef<() => void>(() => {});
  const [rotView, setRotView] = useState({ ay: 0.5, ax: -0.3 });
  const [spin, setSpin] = useState(() => !prefersReduced());

  useEffect(() => {
    const c = cv.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    c.width = SIZE;
    c.height = SIZE;
    const trace = smoothTrace(fold);
    draw.current = () => renderBackbone(ctx, trace, rot.current.ay, rot.current.ax, fold.n);
    draw.current();
    if (!spin) return;
    let raf = 0, last = performance.now(), lastView = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!grab.current) rot.current.ay += dt * 0.45;
      draw.current();
      if (now - lastView > 90) { lastView = now; setRotView({ ay: rot.current.ay, ax: rot.current.ax }); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fold, spin]);

  const turn = (dy: number, dx: number) => {
    rot.current.ay += dy;
    rot.current.ax = Math.max(-1.5, Math.min(1.5, rot.current.ax + dx));
    if (!spin) draw.current();
    setRotView({ ay: rot.current.ay, ax: rot.current.ax });
  };
  return (
    <div className={`relative ${className}`} style={{ opacity: faint ? 0.35 : 1 }}>
      <canvas
        ref={cv}
        role="img"
        aria-label={`${label}. 끌어서 돌려 볼 수 있고, 화살표 키로도 돌려요.`}
        tabIndex={0}
        className="block h-full w-full cursor-grab touch-pan-y select-none rounded-xl active:cursor-grabbing"
        onPointerDown={(e) => { grab.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const g = grab.current;
          if (!g || g.id !== e.pointerId) return;
          const dx = e.clientX - g.x, dy = e.clientY - g.y;
          g.x = e.clientX; g.y = e.clientY;
          turn(dx * 0.012, e.pointerType === "mouse" ? dy * 0.012 : 0);
        }}
        onPointerUp={() => { grab.current = null; }}
        onPointerCancel={() => { grab.current = null; }}
        onKeyDown={(e) => {
          const k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
          if (!k) return;
          e.preventDefault();
          turn(k[0], k[1]);
        }}
      />
      <ViewCube rot={{ yaw: rotView.ay, pitch: rotView.ax }} onTurn={(r) => { setSpin(false); rot.current.ay = r.yaw; rot.current.ax = r.pitch; setRotView({ ay: r.yaw, ax: r.pitch }); draw.current(); }} />
      <div className="pc-v"><ViewButtons rot={{ yaw: rotView.ay, pitch: rotView.ax }} onTurn={(r) => { setSpin(false); rot.current.ay = r.yaw; rot.current.ax = r.pitch; setRotView({ ay: r.yaw, ax: r.pitch }); draw.current(); }} /></div>
      <button type="button" className="btn-ghost absolute bottom-1 right-1 !px-2.5 !py-1 text-[13px]" aria-pressed={spin} onClick={() => setSpin((v) => !v)}>
        {spin ? "멈추기" : "돌리기"}
      </button>
    </div>
  );
}

/* ───────── 핵산 모식도(실제 염기 서열·구조가 아님) ───────── */
const BASE = { A: "#f0a93b", T: "#3fa7e8", G: "#4fbf78", C: "#ee6a64" } as const;
const PAIR: [keyof typeof BASE, keyof typeof BASE][] = [["A", "T"], ["G", "C"], ["T", "A"], ["C", "G"], ["G", "C"], ["A", "T"]];

type Seg = { x1: number; y1: number; x2: number; y2: number; d: number; c: string; wd: number };
function HelixArt({ system, w, h, tag, compact, frame }: { system: string; w: number; h: number; tag?: string; compact: boolean; frame: boolean }) {
  const segs = useMemo(() => {
    const circ = system.endsWith("circular"), ds = system.startsWith("ds");
    const sq = w === h, cx = w / 2, cy = h / 2, m = Math.min(w, h);
    const turns = circ ? (sq ? 20 : 14) : sq ? 7 : 5;
    const N = turns * 18;
    const A = m * (circ ? 0.07 : sq ? 0.11 : 0.15);
    const R = m * (circ ? 0.33 : 0);
    const tilt = circ ? 0 : sq ? -0.55 : -0.1;
    const half = w * 0.43;
    const at = (t: number, phi: number): [number, number] => {
      const o = A * Math.sin(phi);
      if (circ) { const th = t * 2 * Math.PI - Math.PI / 2; return [cx + (R + o) * Math.cos(th), cy + (R + o) * Math.sin(th)]; }
      const px = cx + (t - 0.5) * 2 * half * Math.cos(tilt), py = cy + (t - 0.5) * 2 * half * Math.sin(tilt);
      return [px - o * Math.sin(tilt), py + o * Math.cos(tilt)];
    };
    const out: Seg[] = [];
    const phase = (i: number) => (i / N) * turns * 2 * Math.PI;
    const wid = (d: number, b: number) => b * (0.8 + 0.4 * (d + 1) / 2);
    const strand = (shift: number, front: string, back: string) => {
      for (let i = 0; i < N; i++) {
        const p0 = phase(i) + shift, p1 = phase(i + 1) + shift;
        const [x1, y1] = at(i / N, p0), [x2, y2] = at((i + 1) / N, p1);
        const d = Math.cos((p0 + p1) / 2);
        out.push({ x1, y1, x2, y2, d, c: d > 0 ? front : back, wd: wid(d, compact ? 2.2 : 1.8) });
      }
    };
    if (ds) {
      strand(0, "#2f6fed", "#8fb0f4");
      strand(Math.PI, "#e0524c", "#f0a5a0");
      for (let i = 0; i <= N; i += 3) {
        const p = phase(i);
        const [ax, ay] = at(i / N, p), [bx, by] = at(i / N, p + Math.PI);
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        const [b1, b2] = PAIR[(i / 3) % PAIR.length];
        const d = Math.cos(p) / 2;
        out.push({ x1: ax, y1: ay, x2: mx, y2: my, d, c: BASE[b1], wd: wid(d, 1.3) });
        out.push({ x1: mx, y1: my, x2: bx, y2: by, d: -d, c: BASE[b2], wd: wid(-d, 1.3) });
      }
    } else {
      strand(0, "#7a5af0", "#b9a8f6");
      const seq: (keyof typeof BASE)[] = ["A", "T", "G", "C", "C", "A", "T", "G"];
      for (let i = 0; i <= N; i += 2) {
        const p = phase(i);
        const [ax, ay] = at(i / N, p);
        const [bx, by] = at(i / N, p + Math.PI * 0.55);
        const d = Math.cos(p);
        out.push({ x1: ax, y1: ay, x2: ax + (bx - ax) * 0.8, y2: ay + (by - ay) * 0.8, d, c: BASE[seq[(i / 2) % seq.length]], wd: wid(d, 1.5) });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }, [system, w, h, compact]);
  return (
    <>
      {frame && <Frame w={w} h={h} />}
      {segs.map((s, i) => <line key={i} x1={s.x1.toFixed(1)} y1={s.y1.toFixed(1)} x2={s.x2.toFixed(1)} y2={s.y2.toFixed(1)} stroke={s.c} strokeWidth={s.wd.toFixed(2)} strokeLinecap="round" />)}
      {tag && !compact && <Tag text={tag} />}
    </>
  );
}

/* ───────── 구조 그림이 없는 물질의 그림 ───────── */
export function MacroArt({ model, className = "", label, faint = false, compact = false, large = false }: { model: Model; className?: string; label?: string; faint?: boolean; compact?: boolean; large?: boolean }) {
  const art = model.art;
  const fold = useFold(art?.kind === "protein" ? art.key : undefined);
  const kindTag = model.tag ?? (art?.kind === "protein" ? "단백질" : art?.kind === "nucleic" ? "핵산" : undefined);
  const tag = large ? undefined : kindTag;
  const text = label ?? `${kindTag ?? "구조 그림 없는 물질"}의 그림`;
  const comp = model.comp ?? {};
  if (large && art?.kind === "protein" && fold) {
    return <ProteinCanvas fold={fold} label={label ?? "단백질 뼈대 그림"} faint={faint} className={className} />;
  }
  const w = 100, h = large ? 100 : 64;
  const frame = !large;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={className} role="img" aria-label={text} opacity={faint ? 0.35 : 1}>
      {art?.kind === "protein" && fold ? (
        <ProteinSvg fold={fold} w={w} h={h} compact={compact} tag={tag} />
      ) : art?.kind === "nucleic" ? (
        <HelixArt system={art.system ?? "ds-linear"} w={w} h={h} tag={tag} compact={compact} frame={frame} />
      ) : (
        <BubbleArt comp={comp} w={w} h={h} tag={tag} compact={compact} frame={frame} />
      )}
    </svg>
  );
}

/* ───────── 상세 화면: 분자량·원소 비율·그림 설명·출처 ───────── */
const plddtWord = (v: number) => (v >= 90 ? "매우 높음" : v >= 70 ? "높음" : v >= 50 ? "낮음" : "매우 낮음");
const NUC: Record<string, string> = {
  "ds-linear": "이중 나선(두 가닥) 모식도",
  "ds-circular": "고리 모양 이중 나선 모식도",
  "ss-linear": "한 가닥 모식도",
  "ss-circular": "고리 모양 한 가닥 모식도",
};

export function MacroInfo({ s }: { s: Substance }) {
  const comp = composition(s.model);
  const art = s.model.art;
  const fold = useFold(art?.kind === "protein" ? art.key : undefined);
  const list = Object.entries(comp).sort((a, b) => b[1] - a[1]);
  const total = list.reduce((x, [, n]) => x + n, 0);
  const mass = molarMass(comp);
  const rows: [string, string][] = [];
  if (mass) rows.push([s.model.tag === "합금" ? "화학식량(계산값)" : "몰 질량(계산값)", fmtMass(mass)]);
  rows.push(["원자 수", `${total.toLocaleString("ko-KR")}개`]);
  if (fold) {
    rows.push(["아미노산 수", `${fold.len.toLocaleString("ko-KR")}개`]);
    rows.push(["예측 신뢰도", `${fold.plddt}점 (${plddtWord(fold.plddt)})`]);
  }
  const shown = list.slice(0, 8);
  const rest = total - shown.reduce((x, [, n]) => x + n, 0);
  const pct = (n: number) => (n / total) * 100;
  const fmtPct = (n: number) => { const v = pct(n); return `${v < 0.1 ? v.toFixed(2) : v < 10 ? v.toFixed(1) : v.toFixed(0)}%`; };
  let caption: string;
  if (art?.kind === "protein" && fold) {
    caption = `그림은 AlphaFold가 예측한 단백질 뼈대(Cα)예요. 파란색이 시작(N 말단), 빨간색이 끝(C 말단)이고 끌어서 돌려 볼 수 있어요.${fold.step > 1 ? ` 긴 단백질이라 아미노산 ${fold.step}개마다 한 점만 이어서 그렸어요.` : ""}${fold.acc.includes("_") ? " 전체 서열의 예측 구조에서 이 성숙 사슬 구간만 잘라서 그렸어요." : ""} 예측 구조라서 실험으로 밝힌 구조와 다를 수 있어요.`;
  } else if (art?.kind === "protein") {
    caption = "이 단백질은 예측 구조를 이 게임에 담지 못해서 원자 구성 비율 그림으로 보여 줘요. 원의 크기가 원자 수 비율이고, 작은 원소도 보이도록 최소 크기를 두었어요. 실제 모양이 아니에요.";
  } else if (art?.kind === "nucleic") {
    caption = `그림은 ${NUC[art.system ?? "ds-linear"] ?? "핵산 모식도"}예요. 실제 염기 서열이나 3차원 구조가 아니고, 원소 비율은 아래 표를 보세요.`;
  } else {
    caption = "구조 자료가 없어서 원자 구성의 비율을 원 크기로 나타냈어요. 원의 크기가 원자 수 비율이고, 작은 원소도 보이도록 최소 크기를 두었어요. 실제 모양이 아니에요.";
  }
  return (
    <div className="mt-3 rounded-xl border border-[#d6dfe8] bg-[#f7f9fc] p-3">
      <dl>
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-[#e3e9f0] py-1.5 text-[14.5px] last:border-b-0">
            <dt className="text-[#5b6c7f]">{k}</dt>
            <dd className="text-right font-semibold text-[#0f1f30]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[13px] font-bold text-[#33415c]">원소 비율(원자 수 기준)</p>
      <div className="mt-1 flex h-3 overflow-hidden rounded-full border border-[#c3cfdc]" role="img" aria-label={`원소 비율: ${shown.map(([k, n]) => `${k} ${fmtPct(n)}`).join(", ")}`}>
        {shown.map(([k, n]) => <span key={k} style={{ width: `${Math.max(pct(n), 1.2)}%`, background: atomStyle(k).fill }} />)}
        {rest > 0 && <span style={{ width: `${Math.max(pct(rest), 1.2)}%`, background: "#d8dee6" }} />}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-[#3b4c60]">
        {shown.map(([k, n]) => (
          <li key={k} className="flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded-full border border-[#8fa0b4]" style={{ background: atomStyle(k).fill }} aria-hidden />
            <b>{k}</b> {fmtPct(n)}
          </li>
        ))}
        {rest > 0 && <li className="text-[#5b6c7f]">그 밖 {fmtPct(rest)}</li>}
      </ul>
      {art?.kind === "protein" && fold && (
        <div className="mt-2 flex items-center gap-2 text-[12px] text-[#5b6c7f]">
          <span>N 말단</span>
          <span className="h-2 flex-1 rounded-full" style={{ background: "linear-gradient(90deg,hsl(240 72% 46%),hsl(180 72% 46%),hsl(120 72% 46%),hsl(60 72% 46%),hsl(0 72% 46%))" }} aria-hidden />
          <span>C 말단</span>
        </div>
      )}
      <p className="mt-2 text-[13px] leading-relaxed text-[#4d5e72]">{caption}</p>
      {art?.kind === "protein" && fold && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-[#5b6c7f]">
          그림 자료: <a className="underline" href={`https://alphafold.ebi.ac.uk/entry/${fold.acc.split("_")[0]}`} target="_blank" rel="noreferrer">AlphaFold 단백질 구조 데이터베이스 {fold.acc.split("_")[0]}</a>
          {" "}(AlphaFold Data Copyright (2021) DeepMind Technologies Limited · <a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
          {" "}· <a className="underline" href="https://alphafold.ebi.ac.uk/assets/License-Disclaimer.pdf" target="_blank" rel="noreferrer">이용 조건과 면책</a>).
          예측 구조에서 Cα 좌표만 뽑아 0.5 Å 간격으로 반올림하고 방향을 맞춰 다시 그렸어요. 인용: Jumper 외, Nature (2021); Bertoni 외, Nucleic Acids Research (2025).
        </p>
      )}
    </div>
  );
}
