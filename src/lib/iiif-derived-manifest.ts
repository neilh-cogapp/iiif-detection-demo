/**
 * Build a *derived* IIIF Presentation 3 Manifest by cloning the original
 * (upgraded to v3 upstream) and appending one `AnnotationPage` of detection
 * + best-crop annotations to each analysed canvas.
 *
 * This is the IIIF Cookbook recipe 0021 (Simple Tagging Annotation) pattern:
 * the source canvas is left intact — id, dimensions, label, painting bodies,
 * any pre-existing annotations — and our annotations are an additive layer
 * under the canvas's `annotations` property.
 *
 * Why clone-and-layer instead of synthesising a fresh manifest:
 *  - per-canvas metadata, ranges/TOCs, behaviours, audiovisual bodies, etc.
 *    round-trip for free instead of needing per-field passthrough code
 *  - the source manifest id and canvas ids are preserved by construction —
 *    annotations targeting `<canvasId>#xywh=…` resolve against the source
 *  - matches what viewers and downstream tools expect from "an annotated
 *    version of an existing manifest"
 *
 * Spec refs:
 *  - Cookbook 0021: https://iiif.io/api/cookbook/recipe/0021-tagging/
 *  - Presentation 3 Canvas: https://iiif.io/api/presentation/3.0/#53-canvas
 */
import type { Manifest, Canvas, AnnotationPage, Annotation } from "@iiif/presentation-3";

/** A pixel rectangle in the coordinate space of the canvas. */
export interface PixelRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A detection box to tag on a canvas, in canvas pixels. */
export interface DetectionBox {
  id: string;
  rect: PixelRegion;
  /** Human-readable label (e.g. "calibration-target 87%"). */
  label: string;
  /** Machine-readable class label, for the structured body. */
  className: string;
  /** Detector confidence in [0, 1], for the structured body. */
  confidence: number;
}

/** Per-canvas detection results, keyed by canvas id. */
export interface CanvasAnalysis {
  cropRegion: PixelRegion | null;
  detections: DetectionBox[];
  /**
   * IIIF Image API service base URL for this canvas (no trailing slash
   * required). Used to construct a crop-region thumbnail when `cropRegion`
   * is set.
   */
  imageServiceUrl: string;
}

/**
 * Provenance metadata attached as `generator` on every annotation. Lets a
 * downstream tool filter for *our* annotations without having to recognise
 * id patterns or motivation alone.
 */
export interface DerivationGenerator {
  /** Stable URI identifying the producing tool. */
  id: string;
  /** Display name, e.g. "color-chart-detect (rfdetr-nano)". */
  name: string;
}

export interface DerivedManifestInput {
  /** Upgraded v3 source manifest (from `parseManifest().raw`). */
  source: Manifest;
  /** Per-canvas analysis results, keyed by canvas id. */
  perCanvas: Map<string, CanvasAnalysis>;
  /** Provenance to attach as `generator` on each emitted annotation. */
  generator: DerivationGenerator;
}

export interface DerivedView {
  manifest: Manifest;
}

/** Stable URI identifying this tool, shared by every export path. */
export const GENERATOR_ID = "https://github.com/cogapp/iiif-detection";

/** Build the provenance `generator` for a given detection model. */
export const detectorGenerator = (modelType: string): DerivationGenerator => ({
  id: GENERATOR_ID,
  name: `color-chart-detect (${modelType})`,
});

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Build an inline AnnotationPage for one canvas:
 *  - detections → `motivation: "tagging"` (class + confidence as TextualBody)
 *  - best crop → `motivation: "highlighting"` (a single "Suggested crop" tag)
 *
 * Each annotation carries a `generator` (W3C Web Annotation provenance) and a
 * two-element `body`: a human-readable TextualBody for viewers, plus a
 * machine-readable TextualBody (`purpose: "describing"`, `format: "application/json"`)
 * carrying the structured fields a downstream tool needs (class, confidence,
 * pixel bbox) without parsing a display string.
 *
 * Shape choices follow Clover's documented annotation example
 * (https://samvera-labs.github.io/clover-iiif/docs/image#annotations):
 *  - `motivation` as a single-element array, not a string. W3C allows both;
 *    Clover's example uses the array form, which is safer for interop.
 *  - `target` as a `SpecificResource` object with explicit `source` + nested
 *    `FragmentSelector`. Cookbook 0021 uses the shorthand string form, but
 *    Clover's example uses the verbose object form.
 *  - `target.selector.value` uses *pixel* xywh (`xywh=265,661,1260,1239`).
 *    Pixel form maps cleanly onto the IIIF Image API region path when Clover
 *    synthesises thumbnail URLs; `percent:` Media-Fragments form does not.
 *
 * Exported so the clipboard "Copy IIIF annotations" flow shares one annotation
 * shape with the derived manifest — see `buildAnnotationPage` in
 * `iiif-annotations.ts`.
 */
export function buildDetectionAnnotations(
  canvasId: string,
  analysis: CanvasAnalysis,
  generator: DerivationGenerator,
): Annotation[] {
  const xywh = (r: PixelRegion) =>
    `xywh=${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`;

  const targetOf = (r: PixelRegion) => ({
    type: "SpecificResource" as const,
    source: { id: canvasId, type: "Canvas" as const },
    selector: { type: "FragmentSelector" as const, value: xywh(r) },
  });

  const gen = { id: generator.id, type: "Software", name: generator.name };

  const items: Annotation[] = [];

  if (analysis.cropRegion) {
    const crop = analysis.cropRegion;
    items.push({
      id: `${canvasId}/annotation/crop`,
      type: "Annotation",
      motivation: ["highlighting"],
      generator: gen,
      body: [
        {
          type: "TextualBody",
          value: "Suggested crop",
          format: "text/plain",
          language: "en",
        },
        // {
        //   type: "TextualBody",
        //   purpose: "describing",
        //   format: "application/json",
        //   value: JSON.stringify({
        //     kind: "best-crop",
        //     bboxPixel: {
        //       x: Math.round(crop.x),
        //       y: Math.round(crop.y),
        //       width: Math.round(crop.width),
        //       height: Math.round(crop.height),
        //     },
        //   }),
        // },
      ],
      target: targetOf(crop),
    } as Annotation);
  }

  analysis.detections.forEach((d) => {
    items.push({
      id: `${canvasId}/annotation/detection/${d.id}`,
      type: "Annotation",
      motivation: ["tagging"],
      generator: gen,
      body: [
        {
          type: "TextualBody",
          value: d.label,
          format: "text/plain",
          language: "en",
        },
        // {
        //   type: "TextualBody",
        //   purpose: "describing",
        //   format: "application/json",
        //   value: JSON.stringify({
        //     kind: "detection",
        //     className: d.className,
        //     confidence: r2(d.confidence),
        //     bboxPixel: {
        //       x: Math.round(d.rect.x),
        //       y: Math.round(d.rect.y),
        //       width: Math.round(d.rect.width),
        //       height: Math.round(d.rect.height),
        //     },
        //   }),
        // },
      ],
      target: targetOf(d.rect),
    } as Annotation);
  });

  return items;
}

/** Target width for crop-region thumbnails. Height follows the crop aspect. */
const THUMB_WIDTH = 400;

interface ThumbnailImage {
  id: string;
  type: "Image";
  format: "image/jpeg";
  width: number;
  height: number;
}

/**
 * Build an IIIF Image API thumbnail of the suggested crop region.
 *
 * NB: `pct:` is the IIIF *Image API* region prefix; it is **not** the same
 * as Media Fragments' `percent:` (used in annotation targets above). The
 * Image API accepts `pct:x,y,w,h` for percentage regions and bare pixel
 * `x,y,w,h` otherwise.
 */
function buildCropThumbnail(
  serviceUrl: string,
  crop: PixelRegion,
  canvasWidth: number,
  canvasHeight: number,
): ThumbnailImage {
  const base = serviceUrl.endsWith("/") ? serviceUrl.slice(0, -1) : serviceUrl;
  const x = r2((crop.x / canvasWidth) * 100);
  const y = r2((crop.y / canvasHeight) * 100);
  const w = r2((crop.width / canvasWidth) * 100);
  const h = r2((crop.height / canvasHeight) * 100);
  const height = Math.max(1, Math.round((crop.height / crop.width) * THUMB_WIDTH));
  return {
    id: `${base}/pct:${x},${y},${w},${h}/${THUMB_WIDTH},/0/default.jpg`,
    type: "Image",
    format: "image/jpeg",
    width: THUMB_WIDTH,
    height,
  };
}

/**
 * Clone the source manifest and append per-canvas detection annotations.
 * Canvases without analysis pass through untouched.
 */
export function buildDerivedView({
  source,
  perCanvas,
  generator,
}: DerivedManifestInput): DerivedView {
  // JSON round-trip clone — manifests are pure JSON-LD with no cycles.
  const cloned = JSON.parse(JSON.stringify(source)) as Manifest;

  // First crop-region thumbnail we emit also becomes the manifest-level
  // thumbnail, so collection viewers and Clover's About panel surface the
  // cleaned-up crop instead of the source's default.
  let firstThumbnail: ThumbnailImage | undefined;

  const canvases = (cloned.items ?? []) as Canvas[];
  for (const canvas of canvases) {
    if (!canvas.id) continue;
    const analysis = perCanvas.get(canvas.id);
    if (!analysis) continue;

    const items = buildDetectionAnnotations(canvas.id, analysis, generator);
    if (items.length === 0) continue;

    const page: AnnotationPage = {
      id: `${canvas.id}/annotations/detections`,
      type: "AnnotationPage",
      items,
    };

    // Append rather than overwrite — a source canvas may already carry
    // commentary, transcription, etc. on its `annotations` array.
    const existing = (canvas.annotations ?? []) as AnnotationPage[];
    canvas.annotations = [...existing, page];

    // Replace the canvas thumbnail with the suggested-crop region, so nav
    // strips and contact-sheet views show the cropped (calibration-free)
    // view of the page.
    const cw = (canvas.width as number | undefined) ?? 0;
    const ch = (canvas.height as number | undefined) ?? 0;
    if (analysis.cropRegion && cw > 0 && ch > 0 && analysis.imageServiceUrl) {
      const thumb = buildCropThumbnail(
        analysis.imageServiceUrl,
        analysis.cropRegion,
        cw,
        ch,
      );
      (canvas as Canvas & { thumbnail?: ThumbnailImage[] }).thumbnail = [thumb];
      if (!firstThumbnail) firstThumbnail = thumb;
    }
  }

  // Manifest-level thumbnail: re-use the first per-canvas crop thumbnail so
  // collection / About surfaces show the cleaned-up crop. Only set when we
  // actually produced one — leave the source's thumbnail alone otherwise.
  if (firstThumbnail) {
    (cloned as Manifest & { thumbnail?: ThumbnailImage[] }).thumbnail = [firstThumbnail];
  }

  return { manifest: cloned };
}
