type HeatPoint = { x: number; y: number; sessions: number };

// Sum raw sessions before mapping the density to a colour. A town split
// into multiple rows at the same coordinates must produce identical heat.
export function sessionHeat(points: HeatPoint[], width: number, height: number, radius: number) {
  const weights = new Float64Array(width * height);
  const r2 = radius * radius;
  let peak = 0;
  for (const { x, y, sessions } of points) {
    if (!Number.isFinite(sessions) || sessions <= 0) continue;
    const cx = Math.round(x);
    const cy = Math.round(y);
    if (cx <= -radius || cy <= -radius || cx >= width + radius || cy >= height + radius) continue;
    for (let j = Math.max(0, cy - radius); j <= Math.min(height - 1, cy + radius); j++) {
      const dy2 = (j - cy) ** 2;
      for (let i = Math.max(0, cx - radius); i <= Math.min(width - 1, cx + radius); i++) {
        const d2 = (i - cx) ** 2 + dy2;
        if (d2 >= r2) continue;
        const weight = 1 - d2 / r2;
        const index = j * width + i;
        weights[index] += sessions * weight * weight;
        peak = Math.max(peak, weights[index]);
      }
    }
  }
  return { weights, peak };
}
