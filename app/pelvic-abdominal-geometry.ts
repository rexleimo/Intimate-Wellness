import type { ContactAbdomen, V3 } from './contact-types.ts';

/** Project anterior skin from the same atlas coordinates; no cross-body or hand-drawn surface alignment. */
export function pelvicAbdominalSurface(position: ArrayLike<number>, indices: ArrayLike<number>, entry: V3): ContactAbdomen {
  const columns = 17, rows = 19, width = 0.26, low = entry[1] + 0.035, high = entry[1] + 0.26;
  const stepX = width / (columns - 1), stepY = (high - low) / (rows - 1);
  const points = Array.from({ length: rows * columns }, (_, index): V3 =>
    [entry[0] - width / 2 + index % columns * stepX, high - Math.floor(index / columns) * stepY, -Infinity]);
  for (let face = 0; face < indices.length; face += 3) {
    const a = indices[face] * 3, b = indices[face + 1] * 3, c = indices[face + 2] * 3;
    const x0 = position[a], y0 = position[a + 1], x1 = position[b], y1 = position[b + 1], x2 = position[c], y2 = position[c + 1];
    const determinant = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(determinant) < 1e-12) continue;
    const firstCol = Math.max(0, Math.ceil((Math.min(x0, x1, x2) - entry[0] + width / 2) / stepX));
    const lastCol = Math.min(columns - 1, Math.floor((Math.max(x0, x1, x2) - entry[0] + width / 2) / stepX));
    const firstRow = Math.max(0, Math.ceil((high - Math.max(y0, y1, y2)) / stepY));
    const lastRow = Math.min(rows - 1, Math.floor((high - Math.min(y0, y1, y2)) / stepY));
    for (let row = firstRow; row <= lastRow; row++) for (let col = firstCol; col <= lastCol; col++) {
      const point = points[row * columns + col];
      const u = ((y1 - y2) * (point[0] - x2) + (x2 - x1) * (point[1] - y2)) / determinant;
      const v = ((y2 - y0) * (point[0] - x2) + (x0 - x2) * (point[1] - y2)) / determinant;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) point[2] = Math.max(point[2],
        u * position[a + 2] + v * position[b + 2] + (1 - u - v) * position[c + 2]);
    }
  }
  if (points.some(point => !point.every(Number.isFinite))) throw new Error('Anterior atlas skin coverage is incomplete');
  return { columns, points };
}
