import type { BoundingBox } from "@/types/detection";

/**
 * Tunables for the uniform-margin trim. Defaults match the values validated on
 * the coco-v9 test set (experiments/validate_border_trim.py).
 */
export interface TrimOptions {
  /** Per-channel L-inf distance (0-255) for a pixel to count as background. */
  tolerance?: number;
  /** Fraction of an edge line that must be background to keep trimming it. */
  bgFraction?: number;
  /** Corner patch size (fraction of the shorter side) for the bg estimate. */
  cornerFraction?: number;
}

/**
 * Trim uniform-background margins inward from each edge of `rect`, using the
 * image pixels in `data`. Returns a tightened box that never exceeds `rect`.
 *
 * Safe by construction: it only removes near-uniform edges, so a full-bleed
 * image (no margin) trims nothing and `rect` is returned unchanged. Intended
 * to run AFTER suggestCrop, on the chart-free rectangle.
 */
export function trimUniformMargins(
  data: ImageData,
  rect: BoundingBox,
  opts: TrimOptions = {},
): BoundingBox {
  const tol = opts.tolerance ?? 24;
  const bgFrac = opts.bgFraction ?? 0.985;
  const cornerFrac = opts.cornerFraction ?? 0.06;

  const X0 = Math.max(0, Math.round(rect.x));
  const Y0 = Math.max(0, Math.round(rect.y));
  const X1 = Math.min(data.width, Math.round(rect.x + rect.width));
  const Y1 = Math.min(data.height, Math.round(rect.y + rect.height));
  const W = X1 - X0;
  const H = Y1 - Y0;
  if (W < 8 || H < 8) return rect;

  const d = data.data;
  const stride = data.width * 4;
  const lInf = (x: number, y: number, r: number, g: number, b: number) => {
    const o = y * stride + x * 4;
    return Math.max(Math.abs(d[o] - r), Math.abs(d[o + 1] - g), Math.abs(d[o + 2] - b));
  };

  // Background colour: median of four corner patches of the rect.
  const c = Math.max(4, Math.floor(Math.min(W, H) * cornerFrac));
  const rs: number[] = [],
    gs: number[] = [],
    bs: number[] = [];
  const corners: Array<[number, number]> = [
    [X0, Y0],
    [X1 - c, Y0],
    [X0, Y1 - c],
    [X1 - c, Y1 - c],
  ];
  for (const [px, py] of corners) {
    for (let y = py; y < py + c; y++) {
      for (let x = px; x < px + c; x++) {
        const o = y * stride + x * 4;
        rs.push(d[o]);
        gs.push(d[o + 1]);
        bs.push(d[o + 2]);
      }
    }
  }
  const median = (a: number[]) => {
    a.sort((m, n) => m - n);
    return a[a.length >> 1];
  };
  const bgR = median(rs),
    bgG = median(gs),
    bgB = median(bs);

  const rowBgFrac = (y: number) => {
    let bg = 0;
    for (let x = X0; x < X1; x++) if (lInf(x, y, bgR, bgG, bgB) <= tol) bg++;
    return bg / W;
  };
  const colBgFrac = (x: number, top: number, bot: number) => {
    let bg = 0;
    for (let y = top; y <= bot; y++) if (lInf(x, y, bgR, bgG, bgB) <= tol) bg++;
    return bg / (bot - top + 1);
  };

  let top = Y0;
  while (top < Y1 - 1 && rowBgFrac(top) >= bgFrac) top++;
  let bot = Y1 - 1;
  while (bot > top && rowBgFrac(bot) >= bgFrac) bot--;
  let left = X0;
  while (left < X1 - 1 && colBgFrac(left, top, bot) >= bgFrac) left++;
  let right = X1 - 1;
  while (right > left && colBgFrac(right, top, bot) >= bgFrac) right--;

  const out: BoundingBox = { x: left, y: top, width: right + 1 - left, height: bot + 1 - top };
  if (out.width < 8 || out.height < 8) return rect;
  return out;
}
