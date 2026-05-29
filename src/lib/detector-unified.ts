import type {
  BoundingBox,
  Detection,
  DetectionResult,
} from "@/types/detection";
import { suggestCrop } from "@/lib/crop";

// Dynamically import transformers.js to avoid SSR issues
// This module only works in the browser
type TransformersModule = typeof import("@huggingface/transformers");

// RF-DETR runs via AutoModel (raw pixel_values in, logits/pred_boxes out).
type AutoModelType = Awaited<ReturnType<TransformersModule["AutoModel"]["from_pretrained"]>>;

let transformersPromise: Promise<TransformersModule> | null = null;

export type ProgressCallback = (fraction: number) => void;

// transformers.js progress_callback types, extracted from the pipeline signature
// so the aggregator stays in step with the installed transformers version.
type TransformersProgressCallback = NonNullable<
  Parameters<TransformersModule["pipeline"]>[2]
>["progress_callback"];
type TransformersProgressInfo = Parameters<
  NonNullable<TransformersProgressCallback>
>[0];

/**
 * transformers.js fires progress_callback once per file (config, weights, …).
 * Sum loaded/total across every file seen so the reported fraction only ever
 * climbs, instead of resetting each time a new file starts downloading.
 */
function makeProgressAggregator(
  onProgress?: ProgressCallback,
): TransformersProgressCallback {
  if (!onProgress) return undefined;
  const files = new Map<string, { loaded: number; total: number }>();
  return (info: TransformersProgressInfo) => {
    if (info.status !== "progress") return;
    files.set(info.file, { loaded: info.loaded, total: info.total });
    let loaded = 0;
    let total = 0;
    for (const f of files.values()) {
      loaded += f.loaded;
      total += f.total;
    }
    if (total > 0) onProgress(loaded / total);
  };
}

async function getTransformers(): Promise<TransformersModule> {
  if (typeof window === "undefined") {
    throw new Error("Transformers.js can only be used in the browser");
  }
  if (!transformersPromise) {
    transformersPromise = import("@huggingface/transformers").then((mod) => {
      // Model files (config + ONNX weights) are served from R2 via the
      // /api/models/ route — see MODELS_BASE_PATH.
      mod.env.allowLocalModels = true;
      mod.env.localModelPath = MODELS_BASE_PATH;
      // The app is R2-only — it must never fall back to the public HF Hub.
      // Without this, a failed local fetch (CORS, 404, presign error) is
      // masked by a misleading "Unauthorized" error from huggingface.co.
      mod.env.allowRemoteModels = false;
      // The ONNX runtime WASM is left at its default (transformers.js fetches
      // the matching onnxruntime-web build from the jsdelivr CDN). We don't
      // self-host it under /ort/ — see next.config / no public/ort.
      return mod;
    });
  }
  return transformersPromise;
}

// The two raw classes the models were trained on. RF-DETR collapses both to
// OUTPUT_CLASS_NAME in its decode; CLASS_NAMES is only used to label the
// per-class debug histogram (NEXT_PUBLIC_DEBUG_LOG=1).
const CLASS_NAMES = ["color-calibration-grid", "mm-ruler"] as const;

// Every detection is surfaced as this single class — "chart" vs "ruler" is an
// unreliable distinction (grayscale step-wedges look like charts) and nothing
// downstream needs it.
const OUTPUT_CLASS_NAME = "calibration-target";

// Labels that denote a calibration target, across legacy and current models.
const TARGET_LABELS = new Set<string>([...CLASS_NAMES, OUTPUT_CLASS_NAME]);
// Matched to v7-100ep (Run D). Its chart confidences max at ~0.24, so
// the typical 0.25 threshold suppresses every chart. 0.10 is the sweet
// spot per the threshold sweep: mAP@50 0.886, ~1.1 predictions per image.
const DEFAULT_CONF_THRESHOLD = 0.10;
const DEFAULT_IOU_THRESHOLD = 0.45;
const MAX_DETECTIONS = 10;

// Set NEXT_PUBLIC_DEBUG_LOG=1 to console.debug raw RF-DETR decode stats
// (class histogram, top scores) for inspecting class confusion / confidence.
const DEBUG_DETECTOR = process.env.NEXT_PUBLIC_DEBUG_LOG === "1";

export type ModelType = "rfdetr-nano" | "rfdetr-small";

/**
 * Inference engine each model uses. Both RF-DETR models run on transformers.js
 * (@huggingface/transformers) — the single ONNX runtime — via AutoModel: the
 * native rf_detr ONNX (transformers>=5.9.0) takes raw pixel_values and returns
 * logits/pred_boxes. The shared object-detection pipeline can't decode it (it
 * assumes softmax + a background class; RF-DETR is sigmoid, no background), so
 * it uses AutoModel + the sigmoid decode below.
 */
type Engine = "rfdetr";
const MODEL_ENGINE: Record<ModelType, Engine> = {
  "rfdetr-nano": "rfdetr",
  "rfdetr-small": "rfdetr",
};

/**
 * Whether a model needs JavaScript-side Non-Maximum Suppression. Both RF-DETR
 * models are end-to-end NMS-free (DETR-family set predictors), so neither does.
 * A legacy YOLO (v8 / v11) would be `true`.
 */
const NMS_REQUIRED: Record<ModelType, boolean> = {
  "rfdetr-nano": false,
  "rfdetr-small": false,
};

// RF-DETR ONNX input resolution (square), per variant — the resolution the
// checkpoint was trained and exported at; the browser preprocesses to match.
const RFDETR_RESOLUTION: Record<string, number> = {
  "rfdetr-nano": 384,
  "rfdetr-small": 512,
};

// ImageNet normalization — RF-DETR preprocessing.
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

export interface DetectorConfig {
  modelType: ModelType;
  modelId: string;
  confThreshold?: number;
  iouThreshold?: number;
}

// Model artifacts are served from a private R2 bucket via the /api/models/
// route, which 302-redirects each file request to a presigned URL. The route
// expects /api/models/<modelKey>/<file> — the same per-model folder layout the
// training pipeline uploads (see packages/ml-training/scripts/r2_storage.py).
const MODELS_BASE_PATH = "/api/models/";

// Per-model R2 keys. These match the bucket sub-prefixes the training pipeline
// uploads to (WEB_MODEL_KEYS in run_pipeline.py).
export const DEFAULT_MODELS: Record<ModelType, string> = {
  // RF-DETR points at the transformers>=5.9.0 (native rf_detr) exports — the
  // "-hf" R2 keys — consumed by the AutoModel path. The legacy raw-export keys
  // (rfdetr-nano / rfdetr-small) remain in the bucket as a backup.
  "rfdetr-nano": "rfdetr-nano-hf",
  "rfdetr-small": "rfdetr-small-hf",
};

export const ALL_MODEL_TYPES = Object.keys(DEFAULT_MODELS) as ModelType[];

// Default selection: RF-DETR nano — best verified accuracy-per-byte for the
// browser. Overridable via NEXT_PUBLIC_MODEL_TYPE.
const envModelType = process.env.NEXT_PUBLIC_MODEL_TYPE;
const DEFAULT_MODEL_TYPE: ModelType =
  envModelType && ALL_MODEL_TYPES.includes(envModelType as ModelType)
    ? (envModelType as ModelType)
    : "rfdetr-nano";

/**
 * Unified detector using transformers.js.
 * Runs the RF-DETR nano/small models via transformers.js AutoModel.
 */
export class UnifiedDetector {
  // RF-DETR (transformers>=5.9.0 native rf_detr export): a transformers.js
  // AutoModel, decoded manually (sigmoid, no background).
  private rfdetrModel: AutoModelType | null = null;
  private isLoading = false;
  private loadPromise: Promise<void> | null = null;
  private config: DetectorConfig;

  constructor(config: Partial<DetectorConfig> = {}) {
    const modelType = config.modelType ?? DEFAULT_MODEL_TYPE;
    this.config = {
      modelType,
      modelId: config.modelId ?? DEFAULT_MODELS[modelType],
      confThreshold: config.confThreshold ?? DEFAULT_CONF_THRESHOLD,
      iouThreshold: config.iouThreshold ?? DEFAULT_IOU_THRESHOLD,
    };
  }

  /**
   * Load the model. Safe to call multiple times.
   *
   * `onProgress` reports model-weight download progress as a 0–1 fraction. It
   * only covers the weights — the ONNX runtime fetch and session init that
   * follow are not instrumented.
   */
  async load(onProgress?: ProgressCallback): Promise<void> {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;

    this.isLoading = true;
    this.loadPromise = this.loadModel(onProgress);

    try {
      await this.loadPromise;
    } finally {
      this.isLoading = false;
    }
  }

  private async loadModel(onProgress?: ProgressCallback): Promise<void> {
    const { modelType, modelId } = this.config;
    const engine = MODEL_ENGINE[modelType];
    console.log(`Loading ${modelType} model (${engine} engine): ${modelId}`);

    if (engine === "rfdetr") {
      // RF-DETR (native rf_detr ONNX from transformers>=5.9.0, with standard
      // logits/pred_boxes outputs) loaded as a transformers.js AutoModel.
      // dtype "q8" selects onnx/model_quantized.onnx (int8); "fp32" would load
      // the ~3-4x larger graph. We preprocess and decode manually (see
      // runRfdetrInference), so no AutoProcessor is needed.
      const { AutoModel } = await getTransformers();
      this.rfdetrModel = await AutoModel.from_pretrained(modelId, {
        dtype: "q8",
        progress_callback: makeProgressAggregator(onProgress),
      });
      console.log("RF-DETR model loaded (AutoModel)");
    } else {
      throw new Error(`Unknown inference engine: ${engine}`);
    }
  }

  /**
   * Check if the model is loaded.
   */
  get loaded(): boolean {
    switch (MODEL_ENGINE[this.config.modelType]) {
      case "rfdetr":
        return this.rfdetrModel !== null;
      default:
        return false;
    }
  }

  /**
   * Check if the model is currently loading.
   */
  get loading(): boolean {
    return this.isLoading;
  }

  /**
   * Get current configuration.
   */
  get modelConfig(): DetectorConfig {
    return { ...this.config };
  }

  /**
   * Run detection on an image.
   */
  async detect(
    image: HTMLImageElement | HTMLCanvasElement | ImageBitmap | string,
    options: {
      confThreshold?: number;
      iouThreshold?: number;
    } = {}
  ): Promise<DetectionResult> {
    if (!this.loaded) {
      console.log(`Model not loaded, calling load(${this.modelConfig.modelId})`)
      // Go through load() (not loadModel()) so an in-flight load is reused
      // instead of kicking off a second download.
      await this.load();
    }

    const confThreshold = options.confThreshold ?? this.config.confThreshold ?? DEFAULT_CONF_THRESHOLD;
    const iouThreshold = options.iouThreshold ?? this.config.iouThreshold ?? DEFAULT_IOU_THRESHOLD;

    const startTime = performance.now();

    // Get image source (URL or data URL)
    let imageSource: string;
    let imageWidth: number;
    let imageHeight: number;

    if (typeof image === "string") {
      imageSource = image;
      // We'll get dimensions from the result
      imageWidth = 0;
      imageHeight = 0;
    } else if (image instanceof HTMLImageElement) {
      imageSource = image.src;
      imageWidth = image.naturalWidth;
      imageHeight = image.naturalHeight;
    } else if (image instanceof HTMLCanvasElement) {
      imageSource = image.toDataURL();
      imageWidth = image.width;
      imageHeight = image.height;
    } else {
      // ImageBitmap - convert to canvas
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      imageSource = canvas.toDataURL();
      imageWidth = image.width;
      imageHeight = image.height;
    }

    // Load image dimensions if needed
    if (imageWidth === 0 || imageHeight === 0) {
      const img = await this.loadImage(imageSource);
      imageWidth = img.width;
      imageHeight = img.height;
    }

    let rawDetections: Array<{
      label: string;
      score: number;
      box: { xmin: number; ymin: number; xmax: number; ymax: number };
      index: number;
    }>;

    const engine = MODEL_ENGINE[this.config.modelType];

    if (engine === "rfdetr" && this.rfdetrModel) {
      // RF-DETR inference via transformers.js AutoModel
      rawDetections = await this.runRfdetrInference(
        imageSource,
        confThreshold
      );
    } else {
      throw new Error("No model available for inference");
    }

    // Apply NMS only for model families that emit overlapping raw boxes.
    // End-to-end detectors (RF-DETR) already return a deduplicated set, so NMS
    // is skipped for them — see NMS_REQUIRED.
    const nmsDetections = NMS_REQUIRED[this.config.modelType]
      ? this.applyNMS(rawDetections, iouThreshold)
      : rawDetections;

    // Convert to our Detection interface and limit to top N by confidence
    const allDetections = this.convertToDetections(
      nmsDetections,
      imageWidth,
      imageHeight
    );

    // Sort by confidence and keep only top N
    const detections = allDetections
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, MAX_DETECTIONS);

    // Calculate crop suggestion. The UI recomputes this live as the user
    // moves the confidence slider — see suggestCrop in @/lib/crop.
    const cropSuggestion = suggestCrop(detections, imageWidth, imageHeight, confThreshold);

    const inferenceTime = performance.now() - startTime;

    return {
      detections,
      cropSuggestion,
      imageSize: { width: imageWidth, height: imageHeight },
      inferenceTime,
    };
  }

  /**
   * Load an image, e.g. to read its dimensions or its pixels off a canvas.
   *
   * crossOrigin="anonymous" is required: IIIF images are fetched from external
   * servers, and without a CORS request the canvas they are drawn onto becomes
   * tainted — the subsequent getImageData/RawImage.fromCanvas then throws a
   * SecurityError. IIIF Image API servers send permissive CORS headers, so the
   * anonymous request succeeds; it is also a no-op for same-origin, data:, and
   * blob: sources.
   */
  private loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  /**
   * Preprocess an image for RF-DETR: square-stretch to res×res (the model's own
   * preprocessing) and build a CHW float32 plane with ImageNet normalization.
   */
  private async preprocessRfdetr(
    imageSource: string,
    res: number
  ): Promise<Float32Array> {
    const img = await this.loadImage(imageSource);
    const canvas = document.createElement("canvas");
    canvas.width = res;
    canvas.height = res;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, res, res);
    const { data } = ctx.getImageData(0, 0, res, res); // RGBA, 0-255

    const plane = res * res;
    const input = new Float32Array(3 * plane);
    for (let i = 0; i < plane; i++) {
      for (let c = 0; c < 3; c++) {
        const v = data[i * 4 + c] / 255;
        input[c * plane + i] = (v - IMAGENET_MEAN[c]) / IMAGENET_STD[c];
      }
    }
    return input;
  }

  /**
   * Decode RF-DETR set-predictor output into raw detections. Both the raw
   * (`dets`/`labels`) and transformers (`pred_boxes`/`logits`) exports use the
   * same convention: normalized cxcywh boxes and per-class logits with sigmoid
   * scoring and no background class.
   * Decode: score = sigmoid(max logit), class = argmax, cxcywh → corners.
   */
  private decodeRfdetr(
    boxes: Float32Array,
    numQueries: number,
    logits: Float32Array,
    numClasses: number,
    confThreshold: number
  ): Array<{
    label: string;
    score: number;
    box: { xmin: number; ymin: number; xmax: number; ymax: number };
    index: number;
  }> {
    const results: Array<{
      label: string;
      score: number;
      box: { xmin: number; ymin: number; xmax: number; ymax: number };
      index: number;
    }> = [];

    // Every query's decoded (class, score), kept only when debugging — used to
    // log the full class histogram and top scores below.
    const decoded: Array<{ classId: number; score: number }> = [];

    for (let q = 0; q < numQueries; q++) {
      let maxLogit = -Infinity;
      let classId = 0;
      for (let c = 0; c < numClasses; c++) {
        const v = logits[q * numClasses + c];
        if (v > maxLogit) {
          maxLogit = v;
          classId = c;
        }
      }
      const score = 1 / (1 + Math.exp(-maxLogit));
      if (DEBUG_DETECTOR) decoded.push({ classId, score });
      if (score < confThreshold) continue;

      // boxes are normalized cxcywh → normalized corners (0-1).
      const cx = boxes[q * 4];
      const cy = boxes[q * 4 + 1];
      const bw = boxes[q * 4 + 2];
      const bh = boxes[q * 4 + 3];
      const box = {
        xmin: Math.max(0, Math.min(1, cx - bw / 2)),
        ymin: Math.max(0, Math.min(1, cy - bh / 2)),
        xmax: Math.max(0, Math.min(1, cx + bw / 2)),
        ymax: Math.max(0, Math.min(1, cy + bh / 2)),
      };
      if (box.xmax <= box.xmin || box.ymax <= box.ymin) continue;

      results.push({
        // RF-DETR is collapsed to a single output class — the argmax slot is
        // not surfaced (see OUTPUT_CLASS_NAME / convertToDetections).
        label: OUTPUT_CLASS_NAME,
        score,
        box,
        index: results.length,
      });
    }

    if (DEBUG_DETECTOR) {
      // argmax-class histogram across all queries — confirms whether each
      // class is ever predicted, and how the model splits its 300 queries.
      const histogram: Record<string, number> = {};
      for (const d of decoded) {
        const name = CLASS_NAMES[d.classId] ?? `class-${d.classId}`;
        histogram[name] = (histogram[name] ?? 0) + 1;
      }
      // Highest-scoring queries regardless of threshold — shows what the
      // model is most confident about and how confidence splits by class.
      const top = [...decoded]
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map((d) => ({
          class: CLASS_NAMES[d.classId] ?? `class-${d.classId}`,
          score: Number(d.score.toFixed(3)),
        }));
      console.debug("[rfdetr] decode", {
        model: this.config.modelType,
        numQueries,
        numClasses,
        confThreshold,
        argmaxHistogram: histogram,
        top10ByScore: top,
        keptAboveThreshold: results.length,
      });
    }

    return results;
  }

  /**
   * Run RF-DETR inference via the transformers.js AutoModel.
   *
   * The native rf_detr ONNX (transformers>=5.9.0) takes a square,
   * ImageNet-normalized image and returns `logits` (300 × num-class) and
   * `pred_boxes` (300 normalized cxcywh). It's a DETR-family set predictor, so
   * there is no NMS.
   *
   * Note: the transformers.js object-detection pipeline can't be used here —
   * its shared post-processing assumes softmax + a trailing background class,
   * but RF-DETR is sigmoid with no background, so we decode the raw tensors.
   */
  private async runRfdetrInference(
    imageSource: string,
    confThreshold: number
  ): Promise<Array<{
    label: string;
    score: number;
    box: { xmin: number; ymin: number; xmax: number; ymax: number };
    index: number;
  }>> {
    if (!this.rfdetrModel) {
      throw new Error("RF-DETR model not loaded");
    }
    const { Tensor } = await getTransformers();
    const res = RFDETR_RESOLUTION[this.config.modelType] ?? 384;
    const input = await this.preprocessRfdetr(imageSource, res);

    const pixelValues = new Tensor("float32", input, [1, 3, res, res]);
    const output = await this.rfdetrModel({ pixel_values: pixelValues });

    return this.decodeRfdetr(
      output.pred_boxes.data as Float32Array, // [1, 300, 4]
      output.pred_boxes.dims[1] as number,
      output.logits.data as Float32Array, // [1, 300, C]
      output.logits.dims[2] as number,
      confThreshold
    );
  }

  /**
   * Apply Non-Maximum Suppression.
   */
  private applyNMS(
    detections: Array<{
      label: string;
      score: number;
      box: { xmin: number; ymin: number; xmax: number; ymax: number };
      index: number;
    }>,
    iouThreshold: number
  ) {
    if (detections.length === 0) return [];

    // Sort by score descending
    const sorted = [...detections].sort((a, b) => b.score - a.score);
    const keep: typeof sorted = [];

    while (sorted.length > 0) {
      const best = sorted.shift()!;
      keep.push(best);

      // Remove boxes with high IoU with best
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i].label === best.label) {
          const iou = this.calculateIoU(best.box, sorted[i].box);
          if (iou > iouThreshold) {
            sorted.splice(i, 1);
          }
        }
      }
    }

    return keep;
  }

  /**
   * Calculate IoU between two boxes.
   */
  private calculateIoU(
    boxA: { xmin: number; ymin: number; xmax: number; ymax: number },
    boxB: { xmin: number; ymin: number; xmax: number; ymax: number }
  ): number {
    const x1 = Math.max(boxA.xmin, boxB.xmin);
    const y1 = Math.max(boxA.ymin, boxB.ymin);
    const x2 = Math.min(boxA.xmax, boxB.xmax);
    const y2 = Math.min(boxA.ymax, boxB.ymax);

    const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);

    const areaA = (boxA.xmax - boxA.xmin) * (boxA.ymax - boxA.ymin);
    const areaB = (boxB.xmax - boxB.xmin) * (boxB.ymax - boxB.ymin);

    const union = areaA + areaB - intersection;

    return intersection / (union + 1e-6);
  }

  /**
   * Convert pipeline output to Detection interface.
   */
  private convertToDetections(
    pipelineOutput: Array<{
      label: string;
      score: number;
      box: { xmin: number; ymin: number; xmax: number; ymax: number };
      index: number;
    }>,
    imageWidth: number,
    imageHeight: number
  ): Detection[] {
    return pipelineOutput
      .filter((det) => {
        // Keep recognized calibration-target labels from any model.
        const normalizedLabel = det.label.toLowerCase().replace(/[_\s]/g, "-");
        return TARGET_LABELS.has(normalizedLabel);
      })
      .map((det) => {
        // Convert percentage coordinates to pixels
        const x = det.box.xmin * imageWidth;
        const y = det.box.ymin * imageHeight;
        const width = (det.box.xmax - det.box.xmin) * imageWidth;
        const height = (det.box.ymax - det.box.ymin) * imageHeight;

        // Clip to image bounds
        const bbox: BoundingBox = {
          x: Math.max(0, x),
          y: Math.max(0, y),
          width: Math.min(width, imageWidth - x),
          height: Math.min(height, imageHeight - y),
        };

        // Both model classes collapse to one — see OUTPUT_CLASS_NAME.
        return {
          id: `detection-${det.index}`,
          bbox,
          classId: 0,
          className: OUTPUT_CLASS_NAME,
          confidence: det.score,
        };
      });
  }

  /**
   * Dispose of the model and free resources.
   */
  async dispose(): Promise<void> {
    // transformers.js pipelines and models expose an async dispose() that
    // frees their ONNX session's WASM memory. The shipped type defs are
    // minified, so the method is reached through a cast.
    type Disposable = { dispose(): Promise<unknown> };
    if (this.rfdetrModel) {
      await (this.rfdetrModel as unknown as Disposable).dispose();
      this.rfdetrModel = null;
    }
    this.loadPromise = null;
  }
}

// Factory function to create detector with specific model type
export function createDetector(config?: Partial<DetectorConfig>): UnifiedDetector {
  return new UnifiedDetector(config);
}

// Singleton instances for convenience
let defaultDetector: UnifiedDetector | null = null;

export function getDetector(config?: Partial<DetectorConfig>): UnifiedDetector {
  // Only an *explicitly specified* field that differs counts as a config
  // change. The hook leaves modelId undefined (it's resolved from modelType),
  // so comparing undefined against the stored resolved key would always look
  // like a change and rebuild the singleton on every effect run — duplicating
  // the model download under React StrictMode's double-mount.
  const wantsDifferent =
    !!defaultDetector &&
    !!config &&
    ((config.modelType !== undefined &&
      config.modelType !== defaultDetector.modelConfig.modelType) ||
      (config.modelId !== undefined &&
        config.modelId !== defaultDetector.modelConfig.modelId));

  if (!defaultDetector || wantsDifferent) {
    // Release the previous model before swapping it out — otherwise its ONNX
    // session stays resident and memory grows with every model switch.
    void defaultDetector?.dispose().catch(() => {});
    defaultDetector = new UnifiedDetector(config);
  }
  return defaultDetector;
}
