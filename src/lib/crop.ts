import type {
  BoundingBox,
  CropSuggestion,
  Detection,
  PercentageBoundingBox,
} from "@/types/detection";

// Obstacle padding as a fraction of the shorter image dimension. Defaults to
// none — suggested crops sit at the detected edge. Opt back in with
// NEXT_PUBLIC_CROP_OBSTACLE_PADDING (e.g. "0.02" for 2%).
const OBSTACLE_PADDING: number = (() => {
  const raw = process.env.NEXT_PUBLIC_CROP_OBSTACLE_PADDING;
  const parsed = raw ? parseFloat(raw) : NaN;
  return isNaN(parsed) ? 0 : parsed;
})();

/**
 * Suggest a crop that excludes every calibration object, keeping the largest
 * clean rectangle of artwork.
 *
 * Each obstacle is expanded by `obstaclePadding` × min(w, h) before the
 * brute-force pass. Defaults to none (crop sits at the detected edge); a
 * positive value gives the crop edge breathing room from chart edges and
 * scanner shadows.
 *
 * Every detection at or above `obstacleThreshold` is a hard obstacle. All 4ⁿ
 * side assignments are brute-forced and the largest-area valid rectangle wins.
 *
 * Pure function — shared by the detector (initial result) and the UI (live
 * recompute when the confidence slider moves).
 */
export function suggestCrop(
  detections: Detection[],
  imageWidth: number,
  imageHeight: number,
  obstacleThreshold = 0.5,
  obstaclePadding = OBSTACLE_PADDING,
): CropSuggestion | null {
  const fullImage = (): CropSuggestion => ({
    bbox: { x: 0, y: 0, width: imageWidth, height: imageHeight },
    percentage: { x: 0, y: 0, width: 100, height: 100 },
    iiifRegion: "full",
  });

  const obstacles = detections.filter((d) => d.confidence >= obstacleThreshold).slice(0, 8); // 4^8 = 65k — keeps the loop cheap

  if (obstacles.length === 0) return fullImage();

  const pad = Math.min(imageWidth, imageHeight) * obstaclePadding;

  const padded = obstacles.map((d) => ({
    l: Math.max(0, d.bbox.x - pad),
    t: Math.max(0, d.bbox.y - pad),
    r: Math.min(imageWidth, d.bbox.x + d.bbox.width + pad),
    b: Math.min(imageHeight, d.bbox.y + d.bbox.height + pad),
  }));

  const n = padded.length;
  let best: BoundingBox | null = null;
  let bestArea = 0;

  for (let mask = 0; mask < 4 ** n; mask++) {
    let left = 0,
      top = 0,
      right = imageWidth,
      bottom = imageHeight;
    let m = mask;
    for (let i = 0; i < n; i++) {
      const side = m & 3; // 0=left 1=right 2=top 3=bottom
      m >>= 2;
      const o = padded[i];
      if (side === 0) left = Math.max(left, o.r);
      else if (side === 1) right = Math.min(right, o.l);
      else if (side === 2) top = Math.max(top, o.b);
      else bottom = Math.min(bottom, o.t);
    }
    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0) continue;
    const area = width * height;
    if (area > bestArea) {
      bestArea = area;
      best = { x: left, y: top, width, height };
    }
  }

  if (!best) return null;

  if (best.width < imageWidth * 0.1 || best.height < imageHeight * 0.1) return null;

  if (best.width >= imageWidth * 0.98 && best.height >= imageHeight * 0.98) {
    return fullImage();
  }

  return bboxToCropSuggestion(best, imageWidth, imageHeight);
}

/**
 * Build a CropSuggestion (pixel bbox + percentage + IIIF region) from a pixel
 * bounding box. Shared by suggestCrop and the live margin-trim path.
 */
export function bboxToCropSuggestion(
  bbox: BoundingBox,
  imageWidth: number,
  imageHeight: number,
): CropSuggestion {
  const percentage: PercentageBoundingBox = {
    x: (bbox.x / imageWidth) * 100,
    y: (bbox.y / imageHeight) * 100,
    width: (bbox.width / imageWidth) * 100,
    height: (bbox.height / imageHeight) * 100,
  };

  const iiifRegion = `pct:${percentage.x.toFixed(2)},${percentage.y.toFixed(2)},${percentage.width.toFixed(2)},${percentage.height.toFixed(2)}`;

  return { bbox, percentage, iiifRegion };
}

/**
 * Tighten a crop by intersecting it with the image's content box (the
 * uniform-margin trim computed at detection time). Returns the crop unchanged
 * when there is no content box or it adds nothing. Shared by the single-image
 * and batch (contact sheet) views so the "Trim margins" toggle behaves
 * identically in both.
 */
export function applyMarginTrim(
  crop: CropSuggestion | null,
  contentBox: BoundingBox | null | undefined,
  imageWidth: number,
  imageHeight: number,
): CropSuggestion | null {
  if (!crop || !contentBox) return crop;
  const { bbox } = crop;
  const x = Math.max(bbox.x, contentBox.x);
  const y = Math.max(bbox.y, contentBox.y);
  const right = Math.min(bbox.x + bbox.width, contentBox.x + contentBox.width);
  const bottom = Math.min(bbox.y + bbox.height, contentBox.y + contentBox.height);
  const width = right - x;
  const height = bottom - y;
  if (width <= 0 || height <= 0) return crop; // disjoint — keep the base crop
  if (width >= bbox.width && height >= bbox.height) return crop; // no tightening
  return bboxToCropSuggestion({ x, y, width, height }, imageWidth, imageHeight);
}
