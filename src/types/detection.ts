/**
 * A bounding box in various coordinate formats.
 */
export interface BoundingBox {
  /** Absolute pixel coordinates */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A single detection from the model.
 */
export interface Detection {
  /** Detection ID for React keys */
  id: string;
  /** Bounding box in pixel coordinates */
  bbox: BoundingBox;
  /** Class ID — always 0; the model's two classes are collapsed to one. */
  classId: number;
  /** Class name — all calibration furniture (charts, rulers, wedges). */
  className: "calibration-target";
  /** Confidence score (0-1) */
  confidence: number;
}

/**
 * Percentage-based bounding box for IIIF compatibility.
 */
export interface PercentageBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Suggested crop region (area excluding detections).
 */
export interface CropSuggestion {
  /** The crop region in pixels */
  bbox: BoundingBox;
  /** The crop region as percentage (pct format for IIIF) */
  percentage: PercentageBoundingBox;
  /** IIIF region string (pct:x,y,w,h) */
  iiifRegion: string;
}

/**
 * W3C Web Annotation format for IIIF.
 */
export interface WebAnnotation {
  "@context": "http://www.w3.org/ns/anno.jsonld";
  type: "Annotation";
  id: string;
  motivation: "tagging";
  body: {
    type: "TextualBody";
    value: string;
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

/**
 * Detection results for an image.
 */
export interface DetectionResult {
  /** All detections found */
  detections: Detection[];
  /** Suggested crop region excluding color charts */
  cropSuggestion: CropSuggestion | null;
  /** Original image dimensions */
  imageSize: {
    width: number;
    height: number;
  };
  /** Inference time in milliseconds */
  inferenceTime: number;
}
