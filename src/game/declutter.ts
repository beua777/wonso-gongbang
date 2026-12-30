import type { Atom, Bond } from "./chem";

const WANT = 0.92;
const MOVE = { H: 3, heavy: 1 };

/**
 * 큰 분자의 2차원 좌표에서 결합하지 않은 원자끼리 그림이 겹치면(원 반지름 0.4) 조금씩 밀어서 벌린다.
 * 겹침이 없으면 좌표를 그대로 돌려주고, 결합 길이는 되도록 유지한다. 수소가 더 많이 움직인다.
 */
export function declutter(atoms: Atom[], bonds: Bond[]): Atom[] {
  const n = atoms.length;
  if (n < 10 || n > 900) return atoms;
  const idx = new Map(atoms.map((a, i) => [a.id, i] as const));
  const linked = new Set<number>();
  const bl: [number, number, number][] = [];
  const x = atoms.map((a) => a.x);
  const y = atoms.map((a) => a.y);
  for (const b of bonds) {
    const i = idx.get(b.a), j = idx.get(b.b);
    if (i === undefined || j === undefined) continue;
    bl.push([i, j, Math.max(Math.hypot(x[i] - x[j], y[i] - y[j]), 0.9)]);
    linked.add(i * n + j);
    linked.add(j * n + i);
  }
  const m = atoms.map((a) => (a.el === "H" ? MOVE.H : MOVE.heavy));

  const crowded = () => {
    if (bl.some(([i, j]) => Math.hypot(x[i] - x[j], y[i] - y[j]) < 0.7)) return true;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (linked.has(i * n + j)) continue;
        if (Math.abs(x[i] - x[j]) < WANT - 0.12 && Math.abs(y[i] - y[j]) < WANT - 0.12 && Math.hypot(x[i] - x[j], y[i] - y[j]) < WANT - 0.12) return true;
      }
    return false;
  };
  if (!crowded()) return atoms;

  for (let it = 0; it < 700; it++) {
    let worst = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (linked.has(i * n + j)) continue;
        let dx = x[j] - x[i], dy = y[j] - y[i];
        if (Math.abs(dx) >= WANT || Math.abs(dy) >= WANT) continue;
        let d = Math.hypot(dx, dy);
        if (d >= WANT) continue;
        if (d < 1e-6) { dx = Math.cos(i * 2.4); dy = Math.sin(i * 2.4); d = 1; }
        const push = (WANT - d) * 0.55;
        worst = Math.max(worst, WANT - d);
        const fi = m[i] / (m[i] + m[j]);
        x[i] -= (dx / d) * push * fi; y[i] -= (dy / d) * push * fi;
        x[j] += (dx / d) * push * (1 - fi); y[j] += (dy / d) * push * (1 - fi);
      }
    for (const [i, j, l0] of bl) {
      const dx = x[j] - x[i], dy = y[j] - y[i];
      const d = Math.hypot(dx, dy) || 1e-6;
      const k = ((d - l0) / d) * 0.25;
      const fi = m[i] / (m[i] + m[j]);
      x[i] += dx * k * fi; y[i] += dy * k * fi;
      x[j] -= dx * k * (1 - fi); y[j] -= dy * k * (1 - fi);
    }
    if (worst < 0.03 && it > 4) break;
  }
  return atoms.map((a, i) => ({ ...a, x: Math.round(x[i] * 1000) / 1000, y: Math.round(y[i] * 1000) / 1000 }));
}
