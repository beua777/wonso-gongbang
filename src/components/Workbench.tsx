import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Substance, atomStyle, composition, fmt, hill } from "../game/chem";
import { displayName, type Item } from "../game/engine";
import type { Result } from "./Bench";
import { Mol } from "./Mol";

const GROUP_MIN = 236;
const CELL = 62, PIECE = 56, PAD = 6, HEAD = 46, MAGNET = 30, MIN_H = 400, STEP = CELL + 6;

type Piece = { uid: number; sid: string; gid: number; counts?: Record<string, number>; made?: Result };
const BUNDLE_AT = 12;
const countsOf = (p: Piece): Record<string, number> => p.counts ?? { [p.sid]: 1 };

const OPEN_MAX = 300;

/**
 * 한 덩어리에 재료가 많아지면 하나의 단위체 카드로 묶는다.
 * gids를 주면 그 덩어리만 살핀다. 사용자가 펼친 덩어리(open)는 300개를 넘기 전까지 묶지 않는다.
 * 조각 번호는 상태 안의 번호표(seq)에서만 받는다: 같은 번호가 두 조각에 붙으면 화면에 유령 조각이 생긴다.
 */
const bundleUp = (s: State, gids?: number[]): State => {
  const by: Record<number, Piece[]> = {};
  for (const p of s.pieces) (by[p.gid] ??= []).push(p);
  let seq = s.seq;
  let changed = false;
  const out: Piece[] = [];
  for (const [k, list] of Object.entries(by)) {
    if (list.length < BUNDLE_AT || (gids && !gids.includes(+k)) || (s.groups[+k]?.open && list.length <= OPEN_MAX)) { out.push(...list); continue; }
    const counts: Record<string, number> = {};
    for (const p of list) for (const [id, n] of Object.entries(countsOf(p))) counts[id] = (counts[id] ?? 0) + n;
    out.push({ uid: ++seq, sid: "__bundle", gid: +k, counts });
    changed = true;
  }
  return changed ? prune({ ...s, pieces: out, seq }) : s;
};
type State = { pieces: Piece[]; groups: Record<number, { x: number; y: number; open?: boolean }>; sel: number | null; seq: number };
const EMPTY: State = { pieces: [], groups: {}, sel: null, seq: 0 };
type Box = { x: number; y: number; w: number; h: number; multi: boolean; cols: number };
type Lay = { boxes: Record<number, Box>; at: Record<number, { x: number; y: number }>; members: Record<number, Piece[]>; edges: [number, number][] };
const RING = 92;

export type BenchHandle = {
  add: (id: string, qty?: number) => void;
  addGroup: (items: [string, number][]) => number;
  transform: (gid: number, made: [string, number][], origin: Result) => void;
  clear: () => void;
};

const colsFor = (n: number, W: number) => Math.max(1, Math.min(Math.ceil(Math.sqrt(n * 1.5)), Math.floor((W - 2 * PAD) / CELL)));

function radial(n: number) {
  const pos: { x: number; y: number; from: number }[] = [{ x: 0, y: 0, from: -1 }];
  const ringStart: number[] = [0];
  let r = 1;
  while (pos.length < n) {
    const cap = Math.max(3, Math.floor((2 * Math.PI * r * RING) / (CELL + 14)));
    const take = Math.min(cap, n - pos.length);
    ringStart[r] = pos.length;
    const prev = ringStart[r - 1], prevN = ringStart[r] - prev;
    for (let i = 0; i < take; i++) {
      const ang = (take === 2 && r === 1 ? 0 : -Math.PI / 2) + (i / take) * 2 * Math.PI + (r % 2 ? 0 : Math.PI / take);
      const from = r === 1 ? 0 : prev + Math.min(prevN - 1, Math.round((i / take) * prevN)) % prevN;
      pos.push({ x: r * RING * Math.cos(ang), y: r * RING * Math.sin(ang), from });
    }
    r++;
  }
  const xs = pos.map((p) => p.x), ys = pos.map((p) => p.y);
  return { pos, rings: r - 1, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

function layoutOf(s: State, W: number): Lay {
  const members: Lay["members"] = {};
  for (const p of s.pieces) (members[p.gid] ??= []).push(p);
  const boxes: Lay["boxes"] = {};
  const at: Lay["at"] = {};
  const edges: Lay["edges"] = [];
  for (const [k, list] of Object.entries(members)) {
    const gid = +k;
    const g = s.groups[gid] ?? { x: 0, y: 0 };
    const multi = list.length > 1;
    let cols = multi ? colsFor(list.length, W) : 1;
    const rad = multi ? radial(list.length) : null;
    const rw = rad ? rad.maxX - rad.minX + CELL + 2 * PAD + 12 : 0;
    const useRad = !!rad && rw <= W;
    if (useRad) {
      const R = rad!;
      const w = Math.max(rw, GROUP_MIN), h = HEAD + R.maxY - R.minY + CELL + 2 * PAD;
      const x = Math.max(0, Math.min(g.x, Math.max(0, W - w))), y = Math.max(0, g.y);
      boxes[gid] = { x, y, w, h, multi, cols: 0 };
      const cx = x + w / 2 - (R.minX + R.maxX) / 2, cy = y + HEAD + PAD + CELL / 2 - R.minY;
      list.forEach((p, i) => {
        const q = rad!.pos[i];
        at[p.uid] = { x: cx + q.x - PIECE / 2, y: cy + q.y - PIECE / 2 };
        if (q.from >= 0) edges.push([list[q.from].uid, p.uid]);
      });
      continue;
    }
    cols = multi ? colsFor(list.length, W) : 1;
    const rows = Math.ceil(list.length / cols);
    const pad = multi ? PAD : 0, head = multi ? HEAD : 0;
    const raw = cols * CELL + 2 * pad, w = multi ? Math.max(raw, GROUP_MIN) : raw, h = head + rows * CELL + pad;
    const x = Math.max(0, Math.min(g.x, Math.max(0, W - w))), y = Math.max(0, g.y);
    boxes[gid] = { x, y, w, h, multi, cols };
    const shift = (w - raw) / 2;
    list.forEach((p, i) => {
      at[p.uid] = { x: x + shift + pad + (i % cols) * CELL + (CELL - PIECE) / 2, y: y + head + Math.floor(i / cols) * CELL + (CELL - PIECE) / 2 };
    });
  }
  return { boxes, at, members, edges };
}

const gap = (a: Box, b: Box) => {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
  return Math.hypot(dx, dy);
};
function magnetFor(lay: Lay, gid: number): number | null {
  const me = lay.boxes[gid];
  if (!me) return null;
  let best: number | null = null, bd = MAGNET;
  for (const [k, b] of Object.entries(lay.boxes)) {
    if (+k === gid) continue;
    const d = gap(me, b);
    if (d <= bd) { bd = d; best = +k; }
  }
  return best;
}

const prune = (s: State): State => {
  const size: Record<number, number> = {};
  for (const p of s.pieces) size[p.gid] = (size[p.gid] ?? 0) + 1;
  const groups: State["groups"] = {};
  for (const [k, v] of Object.entries(s.groups)) if (size[+k]) groups[+k] = v.open && size[+k] < 2 ? { x: v.x, y: v.y } : v;
  return { ...s, groups, sel: s.pieces.some((p) => p.uid === s.sel) ? s.sel : null };
};
/** 덩어리 상자의 실제 크기(재료 수에 따라 달라짐). */
const sizeOf = (s: State, gid: number, W: number) => {
  const b = layoutOf(s, W).boxes[gid];
  return { w: b?.w ?? CELL, h: b?.h ?? CELL };
};
/** 덩어리가 다른 덩어리와 겹치면 가장 가까운 빈자리로 옮긴다. */
const settle = (s: State, gid: number, W: number): State => {
  const lay = layoutOf(s, W);
  const me = lay.boxes[gid];
  if (!me) return s;
  const others = Object.entries(lay.boxes).filter(([k]) => +k !== gid).map(([, b]) => b);
  if (others.every((o) => gap(me, o) > 8)) return s;
  let best: { x: number; y: number } | null = null, bd = Infinity;
  for (let y = 8; y < 2400; y += 24)
    for (let x = 4; x + me.w <= W; x += 24) {
      const d = Math.hypot(x - me.x, y - me.y);
      if (d < bd && others.every((o) => gap({ ...me, x, y }, o) > 8)) { bd = d; best = { x, y }; }
    }
  return best ? { ...s, groups: { ...s.groups, [gid]: { ...s.groups[gid], ...best } } } : s;
};
/** from 덩어리를 to 덩어리에 합친다. 둘 중 하나라도 펼쳐 둔 덩어리면 합쳐도 펼친 채로 둔다. */
const mergeInto = (s: State, from: number, to: number, W: number): State => {
  const open = !!(s.groups[from]?.open || s.groups[to]?.open);
  const groups = open ? { ...s.groups, [to]: { ...(s.groups[to] ?? { x: 0, y: 0 }), open: true } } : s.groups;
  const merged = bundleUp(prune({ ...s, groups, pieces: [...s.pieces.filter((p) => p.gid !== from), ...s.pieces.filter((p) => p.gid === from).map((p) => ({ ...p, gid: to }))] }), [to]);
  return settle(merged, to, W);
};

function PlayBadge({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" className="wb-play" aria-label={`합쳐지는 모습 다시 보기: ${name}`} title="합쳐지는 모습 다시 보기" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><path d="M2.2 1.2 8.6 5 2.2 8.8Z" fill="currentColor" /></svg>
    </button>
  );
}

export function Workbench({ ref, get, onRun, onReplay, onDetail, onCount, onGroups, confirmClear = false, addQty, setAddQty }: {
  onGroups?: (g: Record<string, number>[]) => void; confirmClear?: boolean;
  ref: Ref<BenchHandle>; get: (id: string) => Substance | undefined; onRun: (items: Item[], gid: number) => void; onReplay: (r: Result) => void; onDetail?: (id: string) => void; onCount: (n: number) => void; addQty: number; setAddQty: (n: number) => void;
}) {
  const [s, setS] = useState<State>(EMPTY);
  const [W, setW] = useState(340);
  const [drag, setDrag] = useState<{ gid: number; trash: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const Wr = useRef(W);
  Wr.current = W;
  const act = useRef<{ kind: "piece" | "group"; uid?: number; gid: number; sx: number; sy: number; ox: number; oy: number; on: boolean } | null>(null);
  const heightRef = useRef(MIN_H);
  const dragFloor = useRef(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => el.clientWidth > 0 && setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const lay = useMemo(() => layoutOf(s, W), [s, W]);
  const layRef = useRef(lay);
  layRef.current = lay;
  useEffect(() => onCount(s.pieces.length), [s.pieces.length]); // eslint-disable-line
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!onGroups) return;
    const by: Record<number, Record<string, number>> = {};
    for (const p of s.pieces) for (const [id, n] of Object.entries(countsOf(p))) { const g = (by[p.gid] ??= {}); g[id] = (g[id] ?? 0) + n; }
    onGroups(Object.values(by));
  }, [s.pieces]); // eslint-disable-line

  const freeSpot = (cur: State, w: number, h: number) => {
    const l = layoutOf(cur, Wr.current);
    const boxes = Object.values(l.boxes);
    for (let y = 8; y < 2000; y += 70)
      for (let x = 8; x + w <= Wr.current; x += 70) {
        const r: Box = { x, y, w, h, multi: false, cols: 1 };
        if (boxes.every((b) => gap(r, b) > 8)) return { x, y };
      }
    return { x: 8, y: 8 };
  };

  const place = (id: string, qty: number, at?: { x: number; y: number }) =>
    setS((cur) => {
      const gid = Math.max(0, ...cur.pieces.map((p) => p.gid)) + 1;
      let seq = cur.seq;
      const ps: Piece[] = qty >= BUNDLE_AT ? [{ uid: ++seq, sid: "__bundle", gid, counts: { [id]: qty } }] : Array.from({ length: qty }, () => ({ uid: ++seq, sid: id, gid }));
      let next: State = { ...cur, seq, pieces: [...cur.pieces, ...ps] };
      const { w, h } = sizeOf(next, gid, Wr.current);
      const pos = at ? { x: at.x - w / 2, y: at.y - h / 2 } : freeSpot(cur, w, h);
      next = { ...next, groups: { ...next.groups, [gid]: pos } };
      if (at) {
        const m = magnetFor(layoutOf(next, Wr.current), gid);
        if (m !== null) return mergeInto(next, gid, m, Wr.current);
      }
      return bundleUp(next, [gid]);
    });

  const placeGroup = (items: [string, number][]) => {
    const gid = Math.max(0, ...sRef.current.pieces.map((p) => p.gid)) + 1;
    setS((cur) => {
      let seq = cur.seq;
      const ps: Piece[] = items.flatMap(([id, q]) => q >= BUNDLE_AT ? [{ uid: ++seq, sid: "__bundle", gid, counts: { [id]: q } }] : Array.from({ length: q }, () => ({ uid: ++seq, sid: id, gid })));
      if (!ps.length) return cur;
      const base = bundleUp({ ...cur, seq, pieces: [...cur.pieces, ...ps], groups: { ...cur.groups, [gid]: { x: 0, y: 0 } } }, [gid]);
      const { w, h } = sizeOf(base, gid, Wr.current);
      return { ...base, groups: { ...base.groups, [gid]: freeSpot(cur, w, h) } };
    });
    return gid;
  };

  /** 조합이 끝나면 덩어리의 재료를 만들어진 물질 카드로 바꿔 그 자리에 놓는다. */
  const transform = (gid: number, made: [string, number][], origin: Result) =>
    setS((cur) => {
      const old = layoutOf(cur, Wr.current).boxes[gid];
      const rest = prune({ ...cur, pieces: cur.pieces.filter((p) => p.gid !== gid) });
      const cells: Piece[] = [];
      let seq = cur.seq;
      for (const [id, qty] of made) {
        if (qty >= BUNDLE_AT) cells.push({ uid: ++seq, sid: "__bundle", gid: 0, counts: { [id]: qty }, made: origin });
        else for (let i = 0; i < qty; i++) cells.push({ uid: ++seq, sid: id, gid: 0, made: origin });
      }
      if (!cells.length) return cur;
      const n = cells.length;
      const fit = Math.max(1, Math.floor((Wr.current - 16 + 6) / STEP));
      const cols = Math.max(1, Math.min(n, fit, Math.ceil(Math.sqrt(n * 1.6))));
      const bw = cols * STEP - 6, bh = Math.ceil(n / cols) * STEP - 6;
      let x0 = old ? old.x + old.w / 2 - bw / 2 : 8, y0 = old ? old.y + old.h / 2 - bh / 2 : 8;
      x0 = Math.max(0, Math.min(x0, Wr.current - bw));
      y0 = Math.max(0, y0);
      const blk: Box = { x: x0, y: y0, w: bw, h: bh, multi: false, cols: 1 };
      if (!Object.values(layoutOf(rest, Wr.current).boxes).every((b) => gap(blk, b) > 6)) ({ x: x0, y: y0 } = freeSpot(rest, bw, bh));
      let top = Math.max(0, ...cur.pieces.map((p) => p.gid));
      const groups = { ...rest.groups };
      cells.forEach((c, i) => {
        c.gid = ++top;
        groups[c.gid] = { x: x0 + (i % cols) * STEP, y: y0 + Math.floor(i / cols) * STEP };
      });
      return { ...rest, seq, pieces: [...rest.pieces, ...cells], groups, sel: null };
    });

  useImperativeHandle(ref, () => ({ addGroup: placeGroup, transform, add: (id, qty) => place(id, qty ?? addQty), clear: () => setS((c) => ({ ...c, pieces: [], groups: {}, sel: null })) }));

  const pt = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, h: r.height };
  };

  const startDrag = (e: React.PointerEvent, kind: "piece" | "group", gid: number, pid?: number) => {
    if (e.button !== 0) return;
    const b = layRef.current.boxes[gid];
    const p = pt(e);
    const origin = kind === "piece" ? layRef.current.at[pid!] : b;
    act.current = { kind, uid: pid, gid, sx: p.x, sy: p.y, ox: p.x - origin.x, oy: p.y - origin.y, on: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const a = act.current;
    if (!a) return;
    const p = pt(e);
    if (!a.on) {
      if (Math.hypot(p.x - a.sx, p.y - a.sy) < 6) return;
      a.on = true;
      dragFloor.current = heightRef.current;
      if (a.kind === "piece" && (layRef.current.members[a.gid]?.length ?? 0) > 1) {
        const from = layRef.current.at[a.uid!];
        const gid = Math.max(0, ...sRef.current.pieces.map((q) => q.gid)) + 1;
        a.gid = gid;
        const org = { x: from.x - (CELL - PIECE) / 2, y: from.y - (CELL - PIECE) / 2 };
        a.ox = a.sx - org.x;
        a.oy = a.sy - org.y;
        setS((cur) => prune({ ...cur, pieces: cur.pieces.map((q) => (q.uid === a.uid ? { ...q, gid } : q)), groups: { ...cur.groups, [gid]: org } }));
      }
    }
    const x = p.x - a.ox, y = p.y - a.oy;
    const gid = a.gid;
    setS((cur) => ({ ...cur, groups: { ...cur.groups, [gid]: { ...cur.groups[gid], x, y } } }));
    setDrag({ gid, trash: p.y > p.h - 64 });
  };
  const endDrag = (e: React.PointerEvent) => {
    const a = act.current;
    act.current = null;
    if (!a) return;
    if (!a.on) {
      if (a.kind === "piece") setS((cur) => ({ ...cur, sel: cur.sel === a.uid ? null : a.uid! }));
      return;
    }
    const p = pt(e);
    dragFloor.current = 0;
    setDrag(null);
    setS((cur) => {
      if (p.y > p.h - 64) return prune({ ...cur, pieces: cur.pieces.filter((q) => q.gid !== a.gid) });
      const m = magnetFor(layoutOf(cur, Wr.current), a.gid);
      return m === null ? cur : mergeInto(cur, a.gid, m, Wr.current);
    });
  };

  const removeGroup = (gid: number) => setS((cur) => prune({ ...cur, pieces: cur.pieces.filter((p) => p.gid !== gid) }));
  const duplicate = (pick: (p: Piece) => boolean) =>
    setS((cur) => {
      const src = cur.pieces.filter(pick);
      if (!src.length) return cur;
      const gid = Math.max(0, ...cur.pieces.map((p) => p.gid)) + 1;
      let seq = cur.seq;
      const copies: Piece[] = src.map((p) => ({ ...p, uid: ++seq, gid, made: undefined, counts: p.counts ? { ...p.counts } : undefined }));
      let next: State = { ...cur, seq, pieces: [...cur.pieces, ...copies] };
      const { w, h } = sizeOf(next, gid, Wr.current);
      next = { ...next, groups: { ...next.groups, [gid]: freeSpot(cur, w, h) } };
      return bundleUp(next, [gid]);
    });
  const remove = (id: number) => setS((cur) => prune({ ...cur, pieces: cur.pieces.filter((p) => p.uid !== id) }));
  const split = (gid: number) =>
    setS((cur) => {
      let top = Math.max(0, ...cur.pieces.map((p) => p.gid));
      const l = layoutOf(cur, Wr.current);
      const groups = { ...cur.groups };
      const pieces = cur.pieces.map((p) => {
        if (p.gid !== gid) return p;
        const g = ++top;
        const a = l.at[p.uid];
        groups[g] = { x: a.x - (CELL - PIECE) / 2, y: a.y - (CELL - PIECE) / 2 };
        return { ...p, gid: g };
      });
      return prune({ ...cur, pieces, groups });
    });
  const mergeAll = () =>
    setS((cur) => {
      if (cur.pieces.length < 2) return cur;
      const open = Object.values(cur.groups).some((g) => g.open);
      return bundleUp({ ...cur, pieces: cur.pieces.map((p) => ({ ...p, gid: 1 })), groups: { 1: { x: 8, y: 8, ...(open ? { open } : {}) } } }, [1]);
    });
  const run = (gid: number) => {
    const counts: Record<string, number> = {};
    for (const p of lay.members[gid] ?? []) for (const [k, n] of Object.entries(countsOf(p))) counts[k] = (counts[k] ?? 0) + n;
    onRun(Object.entries(counts).map(([id, qty]) => ({ id, qty })), gid);
  };

  const magnet = drag ? magnetFor(lay, drag.gid) : null;
  // 끄는 동안 실험대 높이는 줄지 않고, 끄는 낱개 재료 때문에 늘지도 않는다(치우는 칸이 손 밑에서 움직이지 않게).
  const height = Math.max(MIN_H, drag ? dragFloor.current : 0, ...Object.entries(lay.boxes).filter(([k, b]) => !(drag && +k === drag.gid && !b.multi)).map(([, b]) => b.y + b.h + 24));
  heightRef.current = height;
  const atomsOf = (gid: number) => (lay.members[gid] ?? []).reduce((n, p) => n + Object.entries(countsOf(p)).reduce((m, [k, q]) => m + q * (get(k) ? Object.values(composition(get(k)!.model)).reduce((x, y) => x + y, 0) : 1), 0), 0);
  const formulaFor = (counts: Record<string, number>) => {
    const t: Record<string, number> = {};
    for (const [k, q] of Object.entries(counts)) { const m = get(k); if (m) for (const [e, n] of Object.entries(composition(m.model))) t[e] = (t[e] ?? 0) + n * q; }
    return hill(t);
  };
  const unbundle = (uidv: number) =>
    setS((cur) => {
      const i = cur.pieces.findIndex((p) => p.uid === uidv);
      const b = cur.pieces[i];
      if (!b?.counts) return cur;
      if (Object.values(b.counts).reduce((x, y) => x + y, 0) > OPEN_MAX) return cur;
      let seq = cur.seq;
      const ps: Piece[] = Object.entries(b.counts).flatMap(([k, n]) => Array.from({ length: n }, () => ({ uid: ++seq, sid: k, gid: b.gid })));
      const g = cur.groups[b.gid] ?? { x: 8, y: 8 };
      const next: State = { ...cur, seq, pieces: [...cur.pieces.slice(0, i), ...ps, ...cur.pieces.slice(i + 1)], groups: { ...cur.groups, [b.gid]: { ...g, open: true } }, sel: null };
      return settle(next, b.gid, Wr.current);
    });
  const formulaOf = (gid: number) => {
    const t: Record<string, number> = {};
    for (const p of lay.members[gid] ?? []) for (const [k, q] of Object.entries(countsOf(p))) { const m = get(k); if (m) for (const [e, n] of Object.entries(composition(m.model))) t[e] = (t[e] ?? 0) + n * q; }
    return hill(t);
  };

  const selPiece = s.sel === null ? undefined : s.pieces.find((p) => p.uid === s.sel);
  const selSub = selPiece && !selPiece.counts ? get(selPiece.sid) : undefined;
  const selInfo = !selPiece ? null : selPiece.counts
    ? { name: "묶음", formula: Object.entries(selPiece.counts).map(([k, n]) => `${get(k) ? displayName(get(k)!) : k} ${n.toLocaleString("ko-KR")}`).join(", ") }
    : selSub ? { name: displayName(selSub), formula: selSub.kind === "element" ? "" : fmt(selSub.formula) } : null;

  const selAt = selPiece ? lay.at[selPiece.uid] : undefined;
  let capStyle: React.CSSProperties = {};
  if (selAt && selPiece) {
    const right = selAt.x + PIECE / 2 > W / 2;
    const edge = right ? selAt.x + PIECE + 10 : Math.max(4, selAt.x - 10);
    const above = selAt.y + PIECE + 100 > height && selAt.y >= 72;
    capStyle = {
      ...(right ? { right: Math.max(4, W - edge), maxWidth: Math.max(120, edge - 4) } : { left: edge, maxWidth: Math.max(120, W - edge - 4) }),
      ...(above ? { bottom: height - selAt.y + 8 } : { top: selAt.y + PIECE + 54 }),
    };
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-bold text-[#5b6c7f]">한 번에 놓을 개수</span>
        <div role="group" aria-label="한 번에 놓을 개수" className="flex gap-1">
          {[1, 2, 5, 10].map((n) => (
            <button key={n} type="button" className={`chipq ${addQty === n ? "chipq-on" : ""}`} aria-pressed={addQty === n} onClick={() => setAddQty(n)}>×{n}</button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-[13px] text-[#5b6c7f]">직접
          <input type="number" min={1} max={1000000000000} className="field !w-28 !py-1" value={addQty} onChange={(e) => setAddQty(Math.max(1, Math.min(1e12, Math.floor(Number(e.target.value)) || 1)))} aria-label="놓을 개수 직접 입력" />
        </label>
        <div className="ml-auto flex gap-1.5">
          <button type="button" className="btn-sm" disabled={s.pieces.length < 2} onClick={mergeAll}>모두 한 덩어리로</button>
          {asking ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#9a3412]" role="alert">모두 치울까요?
              <button type="button" className="btn-sm" onClick={() => { setAsking(false); setS((c) => ({ ...c, pieces: [], groups: {}, sel: null })); }}>치우기</button>
              <button type="button" className="btn-sm" autoFocus onClick={() => setAsking(false)}>취소</button>
            </span>
          ) : (
            <button type="button" className="btn-sm" disabled={!s.pieces.length} onClick={() => (confirmClear ? setAsking(true) : setS((c) => ({ ...c, pieces: [], groups: {}, sel: null })))}>비우기</button>
          )}
        </div>
      </div>

      <div
        ref={box}
        className="wb"
        style={{ height }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (id) place(id, addQty, pt(e)); }}
        onPointerDown={(e) => { if (e.target === e.currentTarget) setS((c) => ({ ...c, sel: null })); }}
      >
        {s.pieces.length === 0 && (
          <p className="wb-empty">재료함에서 원소나 물질을 누르거나 끌어다 놓아요.<br />재료끼리 가까이 끌어가면 서로 붙어서 한 덩어리가 돼요.</p>
        )}
        <svg className="wb-links" width="100%" height={height} aria-hidden>
          {lay.edges.map(([u, v]) => {
            const A = lay.at[u], B = lay.at[v];
            if (!A || !B) return null;
            const x1 = A.x + PIECE / 2, y1 = A.y + PIECE / 2, x2 = B.x + PIECE / 2, y2 = B.y + PIECE / 2;
            const mx = (x1 + x2) / 2 - (y2 - y1) * 0.12, my = (y1 + y2) / 2 + (x2 - x1) * 0.12;
            return <path key={`${u}-${v}`} d={`M${x1},${y1} Q${mx},${my} ${x2},${y2}`} className="wb-link" />;
          })}
        </svg>
        {Object.entries(lay.boxes).map(([k, b]) => {
          const gid = +k;
          if (!b.multi) return null;
          const live = drag?.gid === gid;
          return (
            <div key={k} className={`wb-group ${magnet === gid || (live && magnet !== null) ? "wb-magnet" : ""} ${live ? "wb-live" : ""}`} style={{ transform: `translate(${b.x}px,${b.y}px)`, width: b.w, height: b.h }}>
              <div className="wb-head" onPointerDown={(e) => startDrag(e, "group", gid)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
                <span className="wb-title" title="끌어서 옮겨요"><b>{fmt(formulaOf(gid))}</b> · 원자 {atomsOf(gid)}개</span>
                <button type="button" className="btn-main wb-run" onPointerDown={(e) => e.stopPropagation()} onClick={() => run(gid)}>조합하기</button>
                <button type="button" className="btn-sm" onPointerDown={(e) => e.stopPropagation()} onClick={() => split(gid)}>풀기</button>
                <button type="button" className="btn-sm wb-ic" aria-label="덩어리 복제" title="덩어리 복제" onPointerDown={(e) => e.stopPropagation()} onClick={() => duplicate((q) => q.gid === gid)}>⧉</button>
                <button type="button" className="btn-sm wb-ic" aria-label="덩어리 지우기" title="덩어리 지우기" onPointerDown={(e) => e.stopPropagation()} onClick={() => removeGroup(gid)}>🗑</button>
              </div>
            </div>
          );
        })}
        {s.pieces.map((p) => {
          const a = lay.at[p.uid];
          if (p.counts && a) {
            const live = drag?.gid === p.gid;
            const total = Object.values(p.counts).reduce((x, y) => x + y, 0);
            const parts = Object.entries(p.counts).map(([k, n]) => `${get(k) ? displayName(get(k)!) : k} ${n}`).join(", ");
            return (
              <div
                key={p.uid}
                role="button"
                tabIndex={0}
                aria-label={`묶음 ${parts}, 끌어서 옮기기`}
                title={parts}
                className={`wb-piece wb-bundle ${p.made ? "wb-made" : ""} ${live ? "wb-drag" : ""} ${s.sel === p.uid ? "wb-sel" : ""}`}
                style={{ transform: `translate(${a.x}px,${a.y}px)` }}
                onPointerDown={(e) => startDrag(e, "piece", p.gid, p.uid)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(p.uid); } }}
              >
                <span className="wb-f">{fmt(formulaFor(p.counts))}</span>
                <span className="wb-bn">{p.made ? "물질" : "재료"} {total.toLocaleString("ko-KR")}개</span>
                {p.made && <PlayBadge name={parts} onClick={() => onReplay(p.made!)} />}
                {s.sel === p.uid && (
                  <>
                    <div className="wb-bar" onPointerDown={(e) => e.stopPropagation()}>
                      {Object.keys(p.counts).length === 1 && onDetail && <button type="button" className="btn-sm" onClick={() => onDetail(Object.keys(p.counts!)[0])}>상세</button>}
                      {Object.keys(p.counts).length > 1 && (lay.members[p.gid]?.length ?? 0) === 1 && (
                        <button type="button" className="btn-main wb-run" onClick={() => run(p.gid)}>조합하기</button>
                      )}
                      {total <= OPEN_MAX && <button type="button" className="btn-sm" onClick={() => unbundle(p.uid)}>펼치기</button>}
                      <button type="button" className="btn-sm wb-ic" aria-label="묶음 복제" title="복제" onClick={() => duplicate((q) => q.uid === p.uid)}>⧉</button>
                      <button type="button" className="btn-sm wb-ic wb-del" aria-label="묶음 치우기" title="치우기" onClick={() => remove(p.uid)}>×</button>
                    </div>
                  </>
                )}
              </div>
            );
          }
          const sub = get(p.sid);
          if (!sub || !a) return null;
          const gid = p.gid;
          const live = drag?.gid === gid;
          const el = sub.kind === "element";
          const name = displayName(sub);
          return (
            <div
              key={p.uid}
              role="button"
              tabIndex={0}
              aria-label={`${name}, 끌어서 옮기기`}
              title={el ? name : `${name} · ${fmt(sub.formula)}`}
              className={`wb-piece ${el ? "wb-el" : `wb-mol wb-${sub.kind}`} ${p.made ? "wb-made" : ""} ${live ? "wb-drag" : ""} ${s.sel === p.uid ? "wb-sel" : ""}`}
              style={{ transform: `translate(${a.x}px,${a.y}px)`, ...(el ? { background: atomStyle(sub.id).fill, color: atomStyle(sub.id).text } : {}) }}
              onPointerDown={(e) => startDrag(e, "piece", gid, p.uid)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(p.uid); } }}
            >
              {el ? <span className="wb-sym">{sub.id}</span> : (
                <>
                  <Mol model={sub.model} ids={sub.cardIds} className="wb-mol-svg" compact />
                  <span className={`wb-f ${fmt(sub.formula).length > 8 ? "wb-f-s" : ""}`}>{fmt(sub.formula)}</span>
                </>
              )}
              {p.made && <PlayBadge name={name} onClick={() => onReplay(p.made!)} />}
              {s.sel === p.uid && (
                <div className="wb-bar" onPointerDown={(e) => e.stopPropagation()}>
                  {onDetail && <button type="button" className="btn-sm" aria-label={`${name} 상세 보기`} onClick={() => onDetail(sub.id)}>상세</button>}
                  <button type="button" className="btn-sm wb-ic" aria-label={`${name} 복제`} title="복제" onClick={() => duplicate((q) => q.uid === p.uid)}>⧉</button>
                  <button type="button" className="btn-sm wb-ic wb-del" aria-label={`${name} 치우기`} title="치우기" onClick={() => remove(p.uid)}>×</button>
                </div>
              )}
            </div>
          );
        })}
        {selInfo && selAt && !drag && (
          <div className="wb-cap" role="status" style={capStyle}>
            <b>{selInfo.name}</b>{selInfo.formula && ` · ${selInfo.formula}`}
          </div>
        )}
        {drag && <div className={`wb-trash ${drag.trash ? "wb-trash-on" : ""}`}>여기로 끌면 치워요</div>}
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-[#5b6c7f]">
        재료는 줄어들지 않아요. 덩어리 안의 재료를 끌어내면 떼어낼 수 있어요. 눌러서 고르면 × 로 치울 수 있어요. 조합하면 재료가 만들어진 물질로 바뀌고, 물질에 붙은 ▶ 를 누르면 합쳐지는 모습을 다시 볼 수 있어요.
      </p>
    </div>
  );
}
