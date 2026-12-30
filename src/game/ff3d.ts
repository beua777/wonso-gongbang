import type { Model } from "./chem";

/** 간이 힘장으로 3차원 구조를 만든다. 결합 길이·결합 각·반발만 계산하는 교육·예비 스크린용이에요. */
const RCOV: Record<string, number> = { H: 0.31, C: 0.76, N: 0.71, O: 0.66, S: 1.05, P: 1.07, F: 0.57, Cl: 1.02, Br: 1.2, I: 1.39, Si: 1.11, B: 0.84, Se: 1.2, As: 1.19, Ge: 1.2 };
const RVDW: Record<string, number> = { H: 1.1, C: 1.7, N: 1.55, O: 1.52, S: 1.8, P: 1.8, F: 1.47, Cl: 1.75, Br: 1.85, I: 1.98, Si: 2.1, B: 1.92, Se: 1.9, As: 1.85, Ge: 2.1 };
const rc = (e: string) => RCOV[e] ?? 1.1;
const K_BOND = 300, K_ANGLE = 100, EPS = 0.1;

export type Geo = {
  atoms: { el: string; x: number; y: number; z: number }[];
  bonds: { a: number; b: number; order: number }[];
  energy: { total: number; bond: number; angle: number; vdw: number };
  strainPerHeavy: number;
  iterations: number;
  rmsBond: number;
};

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function optimize3D(m: Model, spread = 1.2, seeds = 3, grow = false): Geo | null {
  const n = m.atoms.length;
  if (n < 2 || m.bonds.some((b) => b.ionic)) return null;
  const idx = new Map(m.atoms.map((a, i) => [a.id, i]));
  const els = m.atoms.map((a) => a.el);
  const bonds = m.bonds.map((b) => ({ a: idx.get(b.a)!, b: idx.get(b.b)!, order: b.order }));
  const adj: { to: number; o: number }[][] = els.map(() => []);
  for (const b of bonds) { adj[b.a].push({ to: b.b, o: b.order }); adj[b.b].push({ to: b.a, o: b.order }); }
  const r0 = bonds.map((b) => (rc(els[b.a]) + rc(els[b.b])) * (b.order === 2 ? 0.87 : b.order === 3 ? 0.78 : 1));

  const angles: { c: number; a: number; b: number; cos0: number }[] = [];
  for (let c = 0; c < n; c++) {
    const nb = adj[c];
    if (nb.length < 2) continue;
    const orders = nb.map((x) => x.o);
    const dbl = orders.filter((o) => o === 2).length;
    const trip = orders.includes(3);
    let deg = 109.5;
    if (nb.length >= 4) deg = 109.5;
    else if (trip || dbl >= 2) deg = 180;
    else if (dbl === 1) deg = 120;
    else if (els[c] === "O") deg = 104.5;
    else if (els[c] === "N" && nb.length === 3) deg = 107;
    else if (els[c] === "S" && nb.length === 2) deg = 98;
    for (let i = 0; i < nb.length; i++) for (let j = i + 1; j < nb.length; j++) angles.push({ c, a: nb[i].to, b: nb[j].to, cos0: Math.cos((deg * Math.PI) / 180) });
  }
  // 1-2, 1-3 짝은 반발 계산에서 뺀다
  const skip = new Set<number>();
  const key = (i: number, j: number) => (i < j ? i * n + j : j * n + i);
  for (const b of bonds) skip.add(key(b.a, b.b));
  for (const g of angles) skip.add(key(g.a, g.b));
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!(n > 140 && Math.hypot(m.atoms[i].x - m.atoms[j].x, m.atoms[i].y - m.atoms[j].y) * 1.15 > 9) && !skip.has(key(i, j))) pairs.push([i, j, ((RVDW[els[i]] ?? 1.8) + (RVDW[els[j]] ?? 1.8)) * 0.92]);

  const evalE = (p: Float64Array, g: Float64Array | null) => {
    let eb = 0, ea = 0, ev = 0;
    if (g) g.fill(0);
    bonds.forEach((b, k) => {
      const dx = p[3 * b.a] - p[3 * b.b], dy = p[3 * b.a + 1] - p[3 * b.b + 1], dz = p[3 * b.a + 2] - p[3 * b.b + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
      eb += 0.5 * K_BOND * (d - r0[k]) ** 2;
      if (g) { const f = (K_BOND * (d - r0[k])) / d; g[3 * b.a] += f * dx; g[3 * b.a + 1] += f * dy; g[3 * b.a + 2] += f * dz; g[3 * b.b] -= f * dx; g[3 * b.b + 1] -= f * dy; g[3 * b.b + 2] -= f * dz; }
    });
    for (const t of angles) {
      const ux = p[3 * t.a] - p[3 * t.c], uy = p[3 * t.a + 1] - p[3 * t.c + 1], uz = p[3 * t.a + 2] - p[3 * t.c + 2];
      const vx = p[3 * t.b] - p[3 * t.c], vy = p[3 * t.b + 1] - p[3 * t.c + 1], vz = p[3 * t.b + 2] - p[3 * t.c + 2];
      const lu = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-9, lv = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1e-9;
      const cs = (ux * vx + uy * vy + uz * vz) / (lu * lv);
      const dc = cs - t.cos0;
      ea += 0.5 * K_ANGLE * dc * dc;
      if (g) {
        const f = K_ANGLE * dc;
        const ga = [(vx / lv - (cs * ux) / lu) / lu, (vy / lv - (cs * uy) / lu) / lu, (vz / lv - (cs * uz) / lu) / lu];
        const gb = [(ux / lu - (cs * vx) / lv) / lv, (uy / lu - (cs * vy) / lv) / lv, (uz / lu - (cs * vz) / lv) / lv];
        for (let q = 0; q < 3; q++) { g[3 * t.a + q] += f * ga[q]; g[3 * t.b + q] += f * gb[q]; g[3 * t.c + q] -= f * (ga[q] + gb[q]); }
      }
    }
    for (const [i, j, rv] of pairs) {
      const dx = p[3 * i] - p[3 * j], dy = p[3 * i + 1] - p[3 * j + 1], dz = p[3 * i + 2] - p[3 * j + 2];
      const d2 = dx * dx + dy * dy + dz * dz + 1e-9;
      if (d2 > 36) continue;
      const s2 = (rv * rv) / d2, s6 = s2 * s2 * s2;
      ev += EPS * (s6 * s6 - 2 * s6);
      if (g) { const f = (EPS * 12 * (s6 - s6 * s6)) / d2; g[3 * i] -= f * dx * -1; g[3 * i + 1] -= f * dy * -1; g[3 * i + 2] -= f * dz * -1; g[3 * j] += f * dx * -1; g[3 * j + 1] += f * dy * -1; g[3 * j + 2] += f * dz * -1; }
    }
    return { eb, ea, ev, total: eb + ea + ev };
  };

  let best: { p: Float64Array; e: ReturnType<typeof evalE>; it: number } | null = null;
  for (let seed = 1; seed <= seeds; seed++) {
    const rand = rng(seed * 7919 + n);
    const p = new Float64Array(3 * n);
    if (grow) {
      // 2차원 그림 대신 결합을 따라 한 원자씩 자라게 놓아 시작 모양이 엉키지 않게 한다(겹치지 않는 방향을 골라서).
      const seen = new Array<boolean>(n).fill(false);
      const bondLen = (i: number, j: number) => { const k = bonds.findIndex((b) => (b.a === i && b.b === j) || (b.a === j && b.b === i)); return k >= 0 ? r0[k] : 1.5; };
      const placed: number[] = [];
      for (let root = 0; root < n; root++) {
        if (seen[root]) continue;
        seen[root] = true; placed.push(root);
        if (root > 0) { p[3 * root] = rand() * 6; p[3 * root + 1] = rand() * 6; p[3 * root + 2] = rand() * 6; }
        const queue = [root];
        while (queue.length) {
          const u = queue.shift()!;
          for (const { to } of adj[u]) {
            if (seen[to]) continue;
            seen[to] = true;
            const L = bondLen(u, to);
            let bx = 0, by = 0, bz = 0, bd = -1;
            for (let t = 0; t < 14; t++) {
              const th = Math.acos(2 * rand() - 1), ph = 2 * Math.PI * rand();
              const x = p[3 * u] + L * Math.sin(th) * Math.cos(ph), y = p[3 * u + 1] + L * Math.sin(th) * Math.sin(ph), z = p[3 * u + 2] + L * Math.cos(th);
              let md = 1e9;
              for (const q of placed) { const d = (x - p[3 * q]) ** 2 + (y - p[3 * q + 1]) ** 2 + (z - p[3 * q + 2]) ** 2; if (d < md) md = d; }
              if (md > bd) { bd = md; bx = x; by = y; bz = z; }
            }
            p[3 * to] = bx; p[3 * to + 1] = by; p[3 * to + 2] = bz; placed.push(to); queue.push(to);
          }
        }
      }
    } else m.atoms.forEach((a, i) => { p[3 * i] = a.x * 1.15; p[3 * i + 1] = a.y * 1.15; p[3 * i + 2] = (rand() - 0.5) * spread; });
    const g = new Float64Array(3 * n), trial = new Float64Array(3 * n);
    let e = evalE(p, g), step = 0.002, it = 0;
    for (; it < 700; it++) {
      let gn = 0;
      for (let i = 0; i < g.length; i++) gn += g[i] * g[i];
      if (Math.sqrt(gn) < 0.05) break;
      let moved = false;
      for (let tries = 0; tries < 12; tries++) {
        for (let i = 0; i < p.length; i++) trial[i] = p[i] - Math.max(-0.15, Math.min(0.15, step * g[i]));
        const e2 = evalE(trial, null);
        if (e2.total <= e.total) { p.set(trial); e = evalE(p, g); step *= 1.25; moved = true; break; }
        step *= 0.5;
      }
      if (!moved) break;
    }
    if (!best || e.total < best.e.total) best = { p: p.slice(), e, it };
  }
  const { p, e, it } = best!;
  let sq = 0;
  bonds.forEach((b, k) => { const d = Math.hypot(p[3 * b.a] - p[3 * b.b], p[3 * b.a + 1] - p[3 * b.b + 1], p[3 * b.a + 2] - p[3 * b.b + 2]); sq += (d - r0[k]) ** 2; });
  const heavy = els.filter((x) => x !== "H").length || 1;
  const cx = [0, 1, 2].map((q) => { let s = 0; for (let i = 0; i < n; i++) s += p[3 * i + q]; return s / n; });
  return {
    atoms: els.map((el, i) => ({ el, x: p[3 * i] - cx[0], y: p[3 * i + 1] - cx[1], z: p[3 * i + 2] - cx[2] })),
    bonds,
    energy: { total: e.total, bond: e.eb, angle: e.ea, vdw: e.ev },
    strainPerHeavy: (e.eb + e.ea) / heavy,
    iterations: it,
    rmsBond: Math.sqrt(sq / Math.max(1, bonds.length)),
  };
}


/** 원자가 많은 구조용: 결합 길이·결합 각을 지키며 가지를 하나씩 3차원에 놓는다(힘장 계산 없음). 좌표는 무게 중심이 원점이다. */
export const BIG_ATOMS = 140;
export function embed3D(m: Model): Geo | null {
  const n = m.atoms.length;
  if (n < 2 || m.bonds.some((b) => b.ionic)) return null;
  const idx = new Map(m.atoms.map((a, i) => [a.id, i]));
  const els = m.atoms.map((a) => a.el);
  const bonds = m.bonds.map((b) => ({ a: idx.get(b.a)!, b: idx.get(b.b)!, order: b.order }));
  const adj: { to: number; o: number }[][] = els.map(() => []);
  for (const b of bonds) { adj[b.a].push({ to: b.b, o: b.order }); adj[b.b].push({ to: b.a, o: b.order }); }
  const len = (i: number, j: number, o: number) => (rc(els[i]) + rc(els[j])) * (o === 2 ? 0.87 : o === 3 ? 0.78 : 1);
  const angleAt = (u: number) => {
    const o = adj[u].map((x) => x.o);
    if (adj[u].length >= 4) return 109.5;
    if (o.includes(3) || o.filter((x) => x === 2).length >= 2) return 180;
    if (o.includes(2)) return 120;
    if (els[u] === "O") return 104.5;
    if (els[u] === "S" && adj[u].length === 2) return 98;
    return 109.5;
  };
  const rand = rng(n * 7919 + bonds.length);
  const p = new Float64Array(3 * n);
  const done = new Uint8Array(n);
  const CELL = 2.4;
  const grid = new Map<string, number[]>();
  const cellOf = (x: number, y: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  const put = (i: number) => { const k = cellOf(p[3 * i], p[3 * i + 1], p[3 * i + 2]); const c = grid.get(k); if (c) c.push(i); else grid.set(k, [i]); done[i] = 1; };
  const clear = (x: number, y: number, z: number, skip: number) => {
    let best = 9;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = grid.get(`${cx + a},${cy + b},${cz + c}`);
      if (!l) continue;
      for (const q of l) { if (q === skip) continue; const d = Math.hypot(x - p[3 * q], y - p[3 * q + 1], z - p[3 * q + 2]); if (d < best) best = d; }
    }
    return best;
  };
  const unit = (x: number, y: number, z: number): [number, number, number] => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const place = (u: number, c: number, o: number, ref: number) => {
    const L = len(u, c, o);
    let ax: [number, number, number];
    if (ref >= 0) ax = unit(p[3 * u] - p[3 * ref], p[3 * u + 1] - p[3 * ref + 1], p[3 * u + 2] - p[3 * ref + 2]);
    else { const th = Math.acos(2 * rand() - 1), ph = 2 * Math.PI * rand(); ax = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)]; }
    const t = ref >= 0 ? Math.PI - (angleAt(u) * Math.PI) / 180 : 0;
    const h: [number, number, number] = Math.abs(ax[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const e1 = unit(ax[1] * h[2] - ax[2] * h[1], ax[2] * h[0] - ax[0] * h[2], ax[0] * h[1] - ax[1] * h[0]);
    const e2: [number, number, number] = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
    const steps = ref >= 0 ? 12 : 1, off = rand() * Math.PI * 2;
    let bx = 0, by = 0, bz = 0, bs = -1;
    for (let s = 0; s < steps; s++) {
      const ph = off + (2 * Math.PI * s) / steps;
      const dx = Math.cos(t) * ax[0] + Math.sin(t) * (Math.cos(ph) * e1[0] + Math.sin(ph) * e2[0]);
      const dy = Math.cos(t) * ax[1] + Math.sin(t) * (Math.cos(ph) * e1[1] + Math.sin(ph) * e2[1]);
      const dz = Math.cos(t) * ax[2] + Math.sin(t) * (Math.cos(ph) * e1[2] + Math.sin(ph) * e2[2]);
      const x = p[3 * u] + L * dx, y = p[3 * u + 1] + L * dy, z = p[3 * u + 2] + L * dz;
      const sc = clear(x, y, z, u);
      if (sc > bs) { bs = sc; bx = x; by = y; bz = z; }
    }
    p[3 * c] = bx; p[3 * c + 1] = by; p[3 * c + 2] = bz; put(c);
  };
  const heavy = (i: number) => els[i] !== "H";
  const parent = new Int32Array(n).fill(-1);
  let first = true;
  for (let r = 0; r < n; r++) {
    if (!heavy(r) || done[r]) continue;
    let root = r;
    if (first) { let bd = -1; for (let i = 0; i < n; i++) if (heavy(i)) { const d = adj[i].filter((x) => heavy(x.to)).length; if (d > bd) { bd = d; root = i; } } first = false; }
    if (done[root]) continue;
    const order = [root];
    p[3 * root] = 0; p[3 * root + 1] = 0; p[3 * root + 2] = 0;
    put(root);
    for (let qi = 0; qi < order.length; qi++) {
      const u = order[qi];
      for (const { to, o } of adj[u]) {
        if (done[to] || !heavy(to)) continue;
        const ref = parent[u] >= 0 ? parent[u] : adj[u].find((x) => done[x.to] && x.to !== to)?.to ?? -1;
        parent[to] = u; place(u, to, o, ref); order.push(to);
      }
    }
  }
  for (let u = 0; u < n; u++) {
    if (heavy(u)) continue;
    if (done[u]) continue;
    const nb = adj[u].find((x) => done[x.to]);
    if (nb) { const w = nb.to; const ref = parent[w] >= 0 ? parent[w] : adj[w].find((x) => done[x.to] && x.to !== u)?.to ?? -1; parent[u] = w; place(w, u, nb.o, ref); }
  }
  for (let u = 0; u < n; u++) if (!done[u]) { p[3 * u] = rand() * 4; p[3 * u + 1] = rand() * 4; p[3 * u + 2] = rand() * 4; put(u); }
  // 긴 고리를 닫는 결합과 겹친 곳을 풀어 준다: 결합 길이는 당기고 너무 가까운 짝은 밀어낸다(격자로 가까운 짝만 계산).
  const bset = new Set(bonds.map((b) => (b.a < b.b ? b.a * n + b.b : b.b * n + b.a)));
  const L0 = bonds.map((b) => len(b.a, b.b, b.order));
  const worst = () => Math.max(0, ...bonds.map((b, k) => Math.abs(Math.hypot(p[3 * b.a] - p[3 * b.b], p[3 * b.a + 1] - p[3 * b.b + 1], p[3 * b.a + 2] - p[3 * b.b + 2]) - L0[k])));
  for (let it = 0; it < 60 && (it < 15 || worst() > 0.3); it++) {
    bonds.forEach((b, k) => {
      const dx = p[3 * b.b] - p[3 * b.a], dy = p[3 * b.b + 1] - p[3 * b.a + 1], dz = p[3 * b.b + 2] - p[3 * b.a + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-6, f = ((d - L0[k]) / d) * (it < 20 ? 0.25 : 0.45);
      p[3 * b.a] += dx * f; p[3 * b.a + 1] += dy * f; p[3 * b.a + 2] += dz * f;
      p[3 * b.b] -= dx * f; p[3 * b.b + 1] -= dy * f; p[3 * b.b + 2] -= dz * f;
    });
    const g2 = new Map<string, number[]>();
    for (let i = 0; i < n; i++) { const k = cellOf(p[3 * i], p[3 * i + 1], p[3 * i + 2]); const c = g2.get(k); if (c) c.push(i); else g2.set(k, [i]); }
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(p[3 * i] / CELL), cy = Math.floor(p[3 * i + 1] / CELL), cz = Math.floor(p[3 * i + 2] / CELL);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const l = g2.get(`${cx + a},${cy + b},${cz + c}`);
        if (!l) continue;
        for (const q of l) {
          if (q <= i || bset.has(i * n + q)) continue;
          const dx = p[3 * q] - p[3 * i], dy = p[3 * q + 1] - p[3 * i + 1], dz = p[3 * q + 2] - p[3 * i + 2];
          const dm = els[i] === "H" || els[q] === "H" ? 1.5 : 2.2;
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          if (d >= dm) continue;
          const f = ((dm - d) / d) * 0.3;
          p[3 * i] -= dx * f; p[3 * i + 1] -= dy * f; p[3 * i + 2] -= dz * f;
          p[3 * q] += dx * f; p[3 * q + 1] += dy * f; p[3 * q + 2] += dz * f;
        }
      }
    }
  }
  for (let it = 0; it < 25; it++) {
    bonds.forEach((b, k) => {
      const dx = p[3 * b.b] - p[3 * b.a], dy = p[3 * b.b + 1] - p[3 * b.a + 1], dz = p[3 * b.b + 2] - p[3 * b.a + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-6, f = ((d - L0[k]) / d) * 0.5;
      p[3 * b.a] += dx * f; p[3 * b.a + 1] += dy * f; p[3 * b.a + 2] += dz * f;
      p[3 * b.b] -= dx * f; p[3 * b.b + 1] -= dy * f; p[3 * b.b + 2] -= dz * f;
    });
  }
  const cx = [0, 1, 2].map((q) => { let s = 0; for (let i = 0; i < n; i++) s += p[3 * i + q]; return s / n; });
  let sq = 0;
  bonds.forEach((b) => { const d = Math.hypot(p[3 * b.a] - p[3 * b.b], p[3 * b.a + 1] - p[3 * b.b + 1], p[3 * b.a + 2] - p[3 * b.b + 2]); sq += (d - len(b.a, b.b, b.order)) ** 2; });
  return {
    atoms: els.map((el, i) => ({ el, x: p[3 * i] - cx[0], y: p[3 * i + 1] - cx[1], z: p[3 * i + 2] - cx[2] })),
    bonds,
    energy: { total: 0, bond: 0, angle: 0, vdw: 0 },
    strainPerHeavy: 0,
    iterations: 0,
    rmsBond: Math.sqrt(sq / Math.max(1, bonds.length)),
  };
}

/** 모델이 3차원 좌표(z)를 이미 갖고 있으면 그대로 Geo 로 쓴다(무게 중심 기준). */
export function geoFromXYZ(m: Model): Geo | null {
  if (!m.atoms.length || m.atoms.some((a) => a.z === undefined)) return null;
  const n = m.atoms.length, idx = new Map(m.atoms.map((a, i) => [a.id, i]));
  const c = { x: m.atoms.reduce((t, a) => t + a.x, 0) / n, y: m.atoms.reduce((t, a) => t + a.y, 0) / n, z: m.atoms.reduce((t, a) => t + (a.z ?? 0), 0) / n };
  return {
    atoms: m.atoms.map((a) => ({ el: a.el, x: a.x - c.x, y: a.y - c.y, z: (a.z ?? 0) - c.z })),
    bonds: m.bonds.map((b) => ({ a: idx.get(b.a)!, b: idx.get(b.b)!, order: b.order })),
    energy: { total: 0, bond: 0, angle: 0, vdw: 0 }, strainPerHeavy: 0, iterations: 0, rmsBond: 0,
  };
}

/** 가상 물질의 구조를 3차원 좌표로 정한다: 그림 좌표(x, y)와 z 모두 같은 3차원 좌표에서 나온다. */
export function withXYZ(m: Model): Model {
  const g = embed3D(m);
  if (!g) return m;
  return { ...m, atoms: m.atoms.map((a, i) => ({ ...a, x: g.atoms[i].x, y: g.atoms[i].y, z: g.atoms[i].z })) };
}

export const toXYZ = (g: Geo, title: string) =>
  `${g.atoms.length}\n${title}\n` + g.atoms.map((a) => `${a.el.padEnd(2)} ${a.x.toFixed(5).padStart(11)} ${a.y.toFixed(5).padStart(11)} ${a.z.toFixed(5).padStart(11)}`).join("\n") + "\n";
