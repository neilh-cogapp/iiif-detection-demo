/**
 * Builds a standalone W3C Web Annotation Page from calibration-target
 * detections, targeting the IIIF canvas the image came from.
 *
 * The output is a self-contained `AnnotationPage` (anno.jsonld context) that
 * drops into IIIF viewers such as Mirador or the Universal Viewer — turning a
 * one-off detection into a portable annotation layer the institution can attach
 * to its own manifests.
 *
 * Annotation *shape* is shared with the in-app derived manifest via
 * `buildDetectionAnnotations` (see `iiif-derived-manifest.ts`): each annotation
 * carries a human-readable TextualBody plus a machine-readable JSON body
 * (class, confidence, pixel bbox) and `generator` provenance. The only thing
 * this page adds is the standalone `@context`.
 */

import type { Annotation } from "@iiif/presentation-3";

import type { IIIFImage } from "@/lib/iiif";
import {
  buildDetectionAnnotations,
  type CanvasAnalysis,
  type DerivationGenerator,
} from "@/lib/iiif-derived-manifest";
import type { Detection } from "@/types/detection";

interface StandaloneAnnotationPage {
  "@context": "http://www.w3.org/ns/anno.jsonld";
  id: string;
  type: "AnnotationPage";
  items: Annotation[];
}

/**
 * @param detections Detections to annotate (already filtered for display).
 * @param canvas     The IIIF image/canvas the detections belong to.
 * @param imageSize  Pixel size of the image the detections were measured in.
 * @param generator  Provenance to attach to each annotation.
 */
export function buildAnnotationPage(
  detections: Detection[],
  canvas: IIIFImage,
  imageSize: { width: number; height: number },
  generator: DerivationGenerator,
): StandaloneAnnotationPage {
  // Detections are measured in the analysed (downscaled) image's pixel space.
  // Scale onto the full-resolution canvas so the pixel xywh targets resolve
  // against the source canvas — the same scaling the viewer applies.
  const sx = canvas.width / imageSize.width;
  const sy = canvas.height / imageSize.height;

  const analysis: CanvasAnalysis = {
    cropRegion: null,
    imageServiceUrl: canvas.imageServiceUrl,
    detections: detections.map((d) => ({
      id: d.id,
      rect: {
        x: d.bbox.x * sx,
        y: d.bbox.y * sy,
        width: d.bbox.width * sx,
        height: d.bbox.height * sy,
      },
      label: `${d.className} ${(d.confidence * 100).toFixed(0)}%`,
      className: d.className,
      confidence: d.confidence,
    })),
  };

  return {
    "@context": "http://www.w3.org/ns/anno.jsonld",
    id: `${canvas.canvasId}/annotation-page/calibration-targets`,
    type: "AnnotationPage",
    items: buildDetectionAnnotations(canvas.canvasId, analysis, generator),
  };
}
