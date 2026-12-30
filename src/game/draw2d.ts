import type { Atom, Model } from "./chem";

// 화학 교재처럼 그리는 2차원 배치: 고리는 정다각형, 맞붙은 고리는 변을 공유, 사슬은 지그재그, 수소는 빈 방향에 붙인다.

const L = 1.2;
type P = { x: number; y: number };

export function draw2D(model: Model): Model {
  const n = model.atoms.length;
  if (n < 2) return model;
  const idx = new Map(model.atoms.map((a, i) => [a.id, i]));
  const isH = model.atoms.map((a) => a.el === "H");
  const adj: number[][] = model.atoms.map(() => []);
  for (const b of model.bonds) {
    const i = idx.get(b.a)!, j = idx.get(b.b)!;
    if (isH[i] || isH[j]) continue;
    adj[i].push(j); adj[j].push(i);
  }
  const heavy = model.atoms.map((_, i) => i).filter((i) => !isH[i]);
  const pos: (P | null)[] = model.atoms.map(() => null);

  const rings = findRings(adj, heavy);
  const inRing = new Set(rings.flat());

  const placed = () => heavy.filter((i) => pos[i]);
  const clearance = (p: P, skip: Set<number> = new Set()) => {
    let md = 9;
    for (let j = 0; j < n; j++) { const q = pos[j]; if (q && !skip.has(j)) md = Math.min(md, Math.hypot(p.x - q.x, p.y - q.y)); }
    return md;
  };

  const placeRingFused = (r: number[]): boolean => {
    const k = r.length;
    for (let i = 0; i < k; i++) {
      const a = r[i], b = r[(i + 1) % k];
      if (!pos[a] || !pos[b]) continue;
      if (r.some((v) => v !== a && v !== b && pos[v])) return false;
      const A = pos[a]!, B = pos[b]!;
      const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || L;
      const h = d / 2 / Math.tan(Math.PI / k);
      const M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
      const nx = -dy / d, ny = dx / d;
      const skip = new Set([a, b]);
      const c1 = { x: M.x + nx * h, y: M.y + ny * h }, c2 = { x: M.x - nx * h, y: M.y - ny * h };
      const C = clearance(c1, skip) >= clearance(c2, skip) ? c1 : c2;
      const R = Math.hypot(A.x - C.x, A.y - C.y);
      const tA = Math.atan2(A.y - C.y, A.x - C.x), tB = Math.atan2(B.y - C.y, B.x - C.x);
      const diff = (((tB - tA) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      const step = diff >= 0 ? (2 * Math.PI) / k : -(2 * Math.PI) / k;
      for (let m = 2; m < k; m++) { const t = tA + m * step; pos[r[(i + m) % k]] = { x: C.x + R * Math.cos(t), y: C.y + R * Math.sin(t) }; }
      return true;
    }
    return false;
  };

  const placeRingPendant = (r: number[]): boolean => {
    const k = r.length;
    const i = r.findIndex((v) => pos[v]);
    if (i < 0 || r.filter((v) => pos[v]).length !== 1) return false;
    const a = r[i], A = pos[a]!;
    const R = L / (2 * Math.sin(Math.PI / k));
    const nbrs = adj[a].filter((v) => pos[v] && !r.includes(v));
    let best: { C: P; step: number; score: number } | null = null;
    for (let s = 0; s < 24; s++) {
      const phi = (s / 24) * 2 * Math.PI;
      const C = { x: A.x + R * Math.cos(phi), y: A.y + R * Math.sin(phi) };
      for (const step of [(2 * Math.PI) / k, -(2 * Math.PI) / k]) {
        let md = 9;
        for (let m = 1; m < k; m++) {
          const t = phi + Math.PI + m * step;
          md = Math.min(md, clearance({ x: C.x + R * Math.cos(t), y: C.y + R * Math.sin(t) }, new Set([a])));
        }
        let pen = 0;
        for (const q of nbrs) {
          const Q = pos[q]!;
          let dd = Math.abs(((phi - (Math.atan2(Q.y - A.y, Q.x - A.x) + Math.PI)) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
          pen += dd / Math.PI;
        }
        const score = Math.min(md, 1.2) - 0.6 * pen;
        if (!best || score > best.score) best = { C, step, score };
      }
    }
    if (!best) return false;
    const t0 = Math.atan2(A.y - best.C.y, A.x - best.C.x);
    for (let m = 1; m < k; m++) { const t = t0 + m * best.step; pos[r[(i + m) % k]] = { x: best.C.x + R * Math.cos(t), y: best.C.y + R * Math.sin(t) }; }
    return true;
  };

  const placeChain = (v: number, p: number) => {
    const P0 = pos[p]!;
    const others = adj[p].filter((u) => pos[u] && u !== v);
    let best = { x: P0.x + L, y: P0.y, score: -1e9 };
    for (let s = 0; s < 48; s++) {
      const t = (s / 48) * 2 * Math.PI;
      const c = { x: P0.x + L * Math.cos(t), y: P0.y + L * Math.sin(t) };
      let pen = 0;
      for (const q of others) {
        const Q = pos[q]!;
        const ang = Math.abs(((t - Math.atan2(Q.y - P0.y, Q.x - P0.x)) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
        pen += Math.abs(ang - (2 * Math.PI) / 3) / Math.PI;
      }
      const score = Math.min(clearance(c, new Set([p])), 1.4) - 0.5 * pen;
      if (score > best.score) best = { ...c, score };
    }
    pos[v] = { x: best.x, y: best.y };
  };

  let offset = 0;
  const startComponent = () => {
    const s = heavy.find((i) => !pos[i]);
    if (s === undefined) return false;
    const r = rings.find((q) => q.includes(s) && q.every((v) => !pos[v]));
    const base = { x: offset, y: 0 };
    if (r) {
      const k = r.length, R = L / (2 * Math.sin(Math.PI / k));
      r.forEach((v, m) => { const t = (m / k) * 2 * Math.PI; pos[v] = { x: base.x + R * Math.cos(t), y: base.y + R * Math.sin(t) }; });
    } else pos[s] = base;
    return true;
  };
  for (let guard = 0; guard < heavy.length * 4 + 20; guard++) {
    if (!placed().length) { if (!startComponent()) break; continue; }
    if (heavy.every((i) => pos[i])) break;
    let progressed = false;
    for (const r of rings) {
      if (r.every((v) => pos[v])) continue;
      if (placeRingFused(r) || placeRingPendant(r)) { progressed = true; break; }
    }
    if (progressed) continue;
    const cand = heavy.filter((v) => !pos[v] && adj[v].some((u) => pos[u]));
    if (cand.length) {
      cand.sort((a, b) => Number(inRing.has(a)) - Number(inRing.has(b)));
      const v = cand[0];
      placeChain(v, adj[v].find((u) => pos[u])!);
      continue;
    }
    const xs = placed().map((i) => pos[i]!.x);
    offset = Math.max(...xs) + 3 * L;
    if (!startComponent()) break;
  }
  for (const i of heavy) if (!pos[i]) pos[i] = { x: (i % 7) * L, y: -3 * L };

  // 수소: 붙은 원자 둘레의 빈 방향에
  const hostOf = new Map<number, number>();
  for (const b of model.bonds) {
    const i = idx.get(b.a)!, j = idx.get(b.b)!;
    if (isH[i] && !isH[j]) hostOf.set(i, j);
    else if (isH[j] && !isH[i]) hostOf.set(j, i);
  }
  for (let i = 0; i < n; i++) {
    if (!isH[i]) continue;
    const h = hostOf.get(i);
    if (h === undefined) { pos[i] = { x: 0, y: 0 }; continue; }
    const H0 = pos[h]!;
    let best = { x: H0.x + 0.95, y: H0.y, d: -1 };
    for (let s = 0; s < 36; s++) {
      const t = (s / 36) * 2 * Math.PI;
      const c = { x: H0.x + 0.95 * Math.cos(t), y: H0.y + 0.95 * Math.sin(t) };
      const d = clearance(c, new Set([h]));
      if (d > best.d) best = { ...c, d };
    }
    pos[i] = { x: best.x, y: best.y };
  }

  // 마무리: 길게 늘어난 결합(고리가 닫히는 곳)과 겹친 원자를 조금씩 바로잡는다. 모양은 그대로 둔다.
  if (n <= 400) {
    const bl = model.bonds.map((b) => [idx.get(b.a)!, idx.get(b.b)!, isH[idx.get(b.a)!] || isH[idx.get(b.b)!] ? 0.95 : L] as const);
    const bonded = new Set(bl.map(([a, b]) => (a < b ? a * n + b : b * n + a)));
    for (let it = 0; it < 120; it++) {
      const f = pos.map(() => [0, 0]);
      for (const [a, b, len] of bl) {
        const dx = pos[b]!.x - pos[a]!.x, dy = pos[b]!.y - pos[a]!.y, d = Math.hypot(dx, dy) || 1e-6;
        const k = (0.35 * (d - len)) / d;
        f[a][0] += dx * k; f[a][1] += dy * k; f[b][0] -= dx * k; f[b][1] -= dy * k;
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (bonded.has(i * n + j)) continue;
        const dx = pos[i]!.x - pos[j]!.x, dy = pos[i]!.y - pos[j]!.y, d = Math.hypot(dx, dy) || 1e-6;
        const min = isH[i] || isH[j] ? 0.8 : 1.15;
        if (d >= min) continue;
        const k = (0.3 * (min - d)) / d;
        f[i][0] += dx * k; f[i][1] += dy * k; f[j][0] -= dx * k; f[j][1] -= dy * k;
      }
      for (let i = 0; i < n; i++) { pos[i]!.x += Math.max(-0.2, Math.min(0.2, f[i][0])); pos[i]!.y += Math.max(-0.2, Math.min(0.2, f[i][1])); }
    }
  }

  const xs = pos.map((p) => p!.x), ys = pos.map((p) => p!.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const atoms: Atom[] = model.atoms.map((a, i) => ({ ...a, x: +(pos[i]!.x - cx).toFixed(3), y: +(pos[i]!.y - cy).toFixed(3) }));
  return { ...model, atoms };
}

/** 가장 작은 고리들(최대 8원). 닫힌 길을 찾아 작은 것부터 새 결합을 덮는 것만 고른다. */
function findRings(adj: number[][], heavy: number[]): number[][] {
  const seen = new Set<number>();
  const cands: number[][] = [];
  const key = (r: number[]) => [...r].sort((a, b) => a - b).join(",");
  const keys = new Set<string>();
  for (const root of heavy) {
    if (seen.has(root)) continue;
    const parent = new Map<number, number>([[root, -1]]);
    const queue = [root];
    seen.add(root);
    while (queue.length) {
      const u = queue.shift()!;
      for (const v of adj[u]) if (!parent.has(v)) { parent.set(v, u); seen.add(v); queue.push(v); }
    }
    const comp = [...parent.keys()];
    for (const u of comp) for (const v of adj[u]) {
      if (v < u || parent.get(v) === u || parent.get(u) === v) continue;
      const path = shortest(adj, u, v);
      if (path && path.length >= 3 && path.length <= 8 && !keys.has(key(path))) { keys.add(key(path)); cands.push(path); }
    }
    for (const u of comp) for (const v of adj[u]) {
      if (v < u) continue;
      const path = shortest(adj, u, v);
      if (path && path.length >= 3 && path.length <= 8 && !keys.has(key(path))) { keys.add(key(path)); cands.push(path); }
    }
  }
  cands.sort((a, b) => a.length - b.length);
  const covered = new Set<string>();
  const out: number[][] = [];
  for (const r of cands) {
    const bs = r.map((v, i) => { const w = r[(i + 1) % r.length]; return v < w ? `${v}-${w}` : `${w}-${v}`; });
    if (bs.every((b) => covered.has(b))) continue;
    bs.forEach((b) => covered.add(b));
    out.push(r);
    if (out.length > 60) break;
  }
  return out;
}

/** u와 v를 잇는 가장 짧은 길(둘을 직접 잇는 결합은 쓰지 않고). */
function shortest(adj: number[][], u: number, v: number): number[] | null {
  const prev = new Map<number, number>([[u, -1]]);
  const q = [u];
  while (q.length) {
    const x = q.shift()!;
    for (const y of adj[x]) {
      if (x === u && y === v) continue;
      if (prev.has(y)) continue;
      prev.set(y, x);
      if (y === v) {
        const path: number[] = [];
        for (let c: number = v; c !== -1; c = prev.get(c)!) path.push(c);
        return path.reverse();
      }
      q.push(y);
    }
  }
  return null;
}
