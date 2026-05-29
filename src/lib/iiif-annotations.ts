/**
 * Builds a W3C Web Annotation Page from calibration-target detections,
 * targeting the IIIF canvas the image came from.
 *
 * The output is a standalone `AnnotationPage` (anno.jsonld context) that drops
 * into IIIF viewers such as Mirador or the Universal Viewer — turning a one-off
 * detection into a portable annotation layer the institution can attach to its
 * own manifests.
 *
 * Boxes use a percentage media-fragment (`xywh=percent:`) so they map onto the
 * full-resolution canvas regardless of what size the image was fetched at.
 */

import type { IIIFImage } from "@/lib/iiif";
import type { Detection } from "@/types/detection";

interface AnnotationPage {
  "@context": "http://www.w3.org/ns/anno.jsonld";
  id: string;
  type: "AnnotationPage";
  items: Annotation[];
}

interface Annotation {
  id: string;
  type: "Annotation";
  motivation: "highlighting";
  body: {
    type: "TextualBody";
    value: string;
    format: "text/plain";
    purpose: "tagging";
  };
  target: {
    source: string;
    selector: {
      type: "FragmentSelector";
      conformsTo: "http://www.w3.org/TR/media-frags/";
      value: string;
    };
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * @param detections Detections to annotate (already filtered for display).
 * @param canvas     The IIIF image/canvas the detections belong to.
 * @param imageSize  Pixel size of the image the detections were measured in.
 */
export function buildAnnotationPage(
  detections: Detection[],
  canvas: IIIFImage,
  imageSize: { width: number; height: number },
): AnnotationPage {
  const items: Annotation[] = detections.map((det, i) => {
    // Pixel bbox → percentage of the image, which is resolution-independent
    // and so valid against the full-resolution canvas.
    const x = round((det.bbox.x / imageSize.width) * 100);
    const y = round((det.bbox.y / imageSize.height) * 100);
    const w = round((det.bbox.width / imageSize.width) * 100);
    const h = round((det.bbox.height / imageSize.height) * 100);

    return {
      id: `${canvas.canvasId}/annotation/calibration-target-${i}`,
      type: "Annotation",
      motivation: "highlighting",
      body: {
        type: "TextualBody",
        value: `${det.className} (${(det.confidence * 100).toFixed(1)}%)`,
        format: "text/plain",
        purpose: "tagging",
      },
      target: {
        source: canvas.canvasId,
        selector: {
          type: "FragmentSelector",
          conformsTo: "http://www.w3.org/TR/media-frags/",
          value: `xywh=percent:${x},${y},${w},${h}`,
        },
      },
    };
  });

  return {
    "@context": "http://www.w3.org/ns/anno.jsonld",
    id: `${canvas.canvasId}/annotation-page/calibration-targets`,
    type: "AnnotationPage",
    items,
  };
}
