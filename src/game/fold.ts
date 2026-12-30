import { useEffect, useSyncExternalStore } from "react";

/**
 * fold.tsv: 단백질의 Cα(알파 탄소) 뼈대 좌표. AlphaFold 단백질 구조 데이터베이스(EMBL-EBI·DeepMind, CC BY 4.0)의 예측 구조에서 뽑았다.
 * 한 줄: UniProt 접근번호, 예측 신뢰도 평균(pLDDT), 점 개수, 간격(잔기 몇 개마다 한 점), 잔기 수, 좌표.
 * 좌표는 0.5 Å 칸으로 반올림한 위치의 앞 점과의 차이를 세 글자씩(x,y,z) 적었고, 글자 하나는 -32~31이다.
 * 첫 화면을 막지 않으려고 단백질 그림이 처음 필요할 때 따로 불러온다.
 */
export type Fold = {
  acc: string;
  pts: Float32Array; // x,y,z 순서, 무게중심 기준, 가장 길게 퍼진 방향이 x 축이 되게 돌려 둠
  n: number;
  radius: number;
  plddt: number;
  step: number;
  len: number;
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const IDX = new Int8Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) IDX[B64.charCodeAt(i)] = i;

let rows: Map<string, string[]> | null = null;
let loading: Promise<void> | null = null;
const cache = new Map<string, Fold | null>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

export function loadFolds(): Promise<void> {
  loading ??= import("./fold.tsv?raw")
    .then((m) => {
      const t = new Map<string, string[]>();
      for (const line of m.default.split("\n")) {
        if (!line) continue;
        const r = line.split("\t");
        t.set(r[0], r);
      }
      rows = t;
    })
    .catch(() => {
      rows = new Map();
    })
    .then(() => subs.forEach((f) => f()));
  return loading;
}

function normalize(a: Float32Array, n: number): number {
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += a[3 * i]; cy += a[3 * i + 1]; cz += a[3 * i + 2]; }
  cx /= n; cy /= n; cz /= n;
  for (let i = 0; i < n; i++) { a[3 * i] -= cx; a[3 * i + 1] -= cy; a[3 * i + 2] -= cz; }
  const cov = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (let i = 0; i < n; i++) {
    const x = a[3 * i], y = a[3 * i + 1], z = a[3 * i + 2];
    cov[0] += x * x; cov[1] += x * y; cov[2] += x * z; cov[3] += y * y; cov[4] += y * z; cov[5] += z * z;
  }
  const M = (v: number[]) => [
    cov[0] * v[0] + cov[1] * v[1] + cov[2] * v[2],
    cov[1] * v[0] + cov[3] * v[1] + cov[4] * v[2],
    cov[2] * v[0] + cov[4] * v[1] + cov[5] * v[2],
  ];
  const unit = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  let e1 = unit([1, 0.3, 0.2]);
  for (let k = 0; k < 40; k++) e1 = unit(M(e1));
  let e2 = unit([0.2, 1, -0.3]);
  for (let k = 0; k < 40; k++) {
    const m = M(e2);
    const d = dot(m, e1);
    e2 = unit([m[0] - d * e1[0], m[1] - d * e1[1], m[2] - d * e1[2]]);
  }
  const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  let r2 = 0;
  for (let i = 0; i < n; i++) {
    const x = a[3 * i], y = a[3 * i + 1], z = a[3 * i + 2];
    const X = x * e1[0] + y * e1[1] + z * e1[2];
    const Y = x * e2[0] + y * e2[1] + z * e2[2];
    const Z = x * e3[0] + y * e3[1] + z * e3[2];
    a[3 * i] = X; a[3 * i + 1] = Y; a[3 * i + 2] = Z;
    r2 = Math.max(r2, X * X + Y * Y + Z * Z);
  }
  return Math.sqrt(r2) || 1;
}

/** 좌표 배열로 뼈대 자료를 만든다(무게중심을 원점에, 가장 길게 퍼진 방향을 x 축에 맞춤). */
export function makeFold(acc: string, pts: Float32Array, meta: { plddt?: number; step?: number; len?: number } = {}): Fold {
  const n = pts.length / 3;
  const radius = normalize(pts, n);
  return { acc, pts, n, radius, plddt: meta.plddt ?? 0, step: meta.step ?? 1, len: meta.len ?? n };
}

function decode(r: string[]): Fold | null {
  const [acc, plddt, n0, step, len, data] = r;
  const n = +n0;
  if (!data || data.length !== (n - 1) * 3) return null;
  const a = new Float32Array(n * 3);
  for (let i = 1; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const v = IDX[data.charCodeAt((i - 1) * 3 + k)];
      if (v < 0) return null;
      a[i * 3 + k] = a[(i - 1) * 3 + k] + (v - 32) / 2;
    }
  return makeFold(acc, a, { plddt: +plddt, step: +step, len: +len });
}

/** undefined: 아직 불러오는 중, null: 이 단백질의 뼈대 자료가 없음. */
export function getFold(acc: string): Fold | null | undefined {
  if (!rows) return undefined;
  if (cache.has(acc)) return cache.get(acc)!;
  const r = rows.get(acc);
  const f = r ? decode(r) : null;
  cache.set(acc, f);
  return f;
}

export function useFold(acc: string | undefined): Fold | null | undefined {
  useSyncExternalStore(subscribe, () => rows, () => null);
  useEffect(() => {
    if (acc) void loadFolds();
  }, [acc]);
  return acc ? getFold(acc) : null;
}
