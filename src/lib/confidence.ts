/**
 * Confidence → colour scale, shared by every surface that renders detections
 * (canvas boxes, the detections list, the contact sheet) so the banding stays
 * consistent. Thresholds are a starting point — tune against real batches.
 */

export const CONFIDENCE_HIGH = 0.75;
export const CONFIDENCE_MEDIUM = 0.5;

/** Hex colour for a detection's confidence band. */
export function confidenceColor(confidence: number): string {
  if (confidence >= CONFIDENCE_HIGH) return "#22c55e"; // green
  if (confidence >= CONFIDENCE_MEDIUM) return "#f59e0b"; // amber
  return "#f97316"; // orange-red
}
