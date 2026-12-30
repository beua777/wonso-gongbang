/** 원자가 많아 서로 겹칠 때 원자 그림을 줄이는 배율(1 이하). 가장 가까운 이웃과의 거리의 중앙값에 맞춘다. */
export function atomScale(pts: { x: number; y: number; z?: number }[], base: number): number {
  const n = pts.length;
  if (n < 40) return 1;
  const step = Math.max(1, Math.floor(n / 400));
  const nn: number[] = [];
  for (let i = 0; i < n; i += step) {
    let best = Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, (pts[i].z ?? 0) - (pts[j].z ?? 0));
      if (d < best) best = d;
    }
    nn.push(best);
  }
  nn.sort((a, b) => a - b);
  const med = nn[Math.floor(nn.length * 0.5)] || base;
  return Math.max(0.3, Math.min(1, (med * 0.5) / base));
}
