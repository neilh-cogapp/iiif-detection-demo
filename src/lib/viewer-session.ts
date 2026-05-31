/**
 * Handoff state between the main workbench (`/`) and the Clover viewer
 * (`/viewer`). The viewer opens in a new tab, which means `sessionStorage` is
 * not reliably shared — different browsers handle the inherited
 * sessionStorage on `window.open()` differently — so we use `localStorage`
 * keyed on a stable name. The session is small (manifest + per-image
 * detection results) and overwritten each time the user hits "Open in
 * viewer", so we don't bother garbage-collecting old entries.
 */
import type { IIIFManifest } from "@/lib/iiif";
import type { ModelType } from "@/hooks/useColorChartDetector";
import type { BoundingBox, DetectionResult } from "@/types/detection";

export interface ViewerSession {
  /** Schema version — bump on breaking shape changes so stale tabs fail loudly. */
  v: 1;
  /** Original manifest URL the user loaded, for display + back-navigation. */
  manifestUrl: string;
  /** Parsed source manifest. */
  manifest: IIIFManifest;
  /** Detection results keyed by `IIIFImage.id`. */
  results: Record<string, DetectionResult>;
  /**
   * EXPERIMENTAL tightened crops keyed by `IIIFImage.id`. When present for an
   * image, the viewer uses this box as the crop region instead of the one
   * recomputed from detections. Only the box is persisted (not the matte
   * preview) to keep the session small. Optional — absent for sessions saved
   * before any segmentation, or with the feature unused.
   */
  segments?: Record<string, { bbox: BoundingBox }>;
  /** Which model produced these results — shown in the viewer header. */
  modelType: ModelType;
  /** Confidence threshold the workbench was displaying at handoff. */
  confidenceThreshold: number;
  /** Epoch millis the session was saved. */
  savedAt: number;
}

export const VIEWER_SESSION_KEY = "cc-viewer-session";

/**
 * Save the current workbench state into localStorage. Returns `true` on
 * success — quota errors are caught and surfaced via the return value so the
 * caller can fall back to opening the viewer with a "no session" state.
 */
export function saveViewerSession(session: ViewerSession): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(VIEWER_SESSION_KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

/**
 * Read whatever session the workbench last saved. Returns `null` if absent,
 * malformed, or from a future schema version.
 */
export function loadViewerSession(): ViewerSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(VIEWER_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ViewerSession;
    if (parsed.v !== 1) return null;
    if (!parsed.manifest || !parsed.results) return null;
    return parsed;
  } catch {
    return null;
  }
}
