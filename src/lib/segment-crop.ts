import type { BoundingBox } from "@/types/detection";

/**
 * EXPERIMENTAL — subject-tight crop refinement via in-browser segmentation.
 *
 * Runs `studioludens/birefnet-lite-512`, a 512×512 ONNX re-export of
 * BiRefNet_lite that actually fits the onnxruntime-web heap (the 1024² variants
 * OOM). It produces a single-channel alpha matte; we threshold it to a tight
 * bounding box and map that back into original-image pixels.
 *
 * This is the "heavy refinement" stage gated behind RF-DETR's cheap detection:
 * given the suggested crop, segment just that region and propose a tighter box.
 *
 * Fail-safe by construction (mirrors border-trim): an empty mask or a mask that
 * covers ~the whole crop returns the input crop unchanged, so a poor matte can
 * never yield a worse crop than detection already produced.
 *
 * NOTE: BiRefNet-lite is weak on flat works on light grounds (no salient
 * "object" to segment); it shines on 3D objects. Treat results accordingly.
 */

type TransformersModule = typeof import("@huggingface/transformers");

const MODEL_ID = "studioludens/birefnet-lite-512";
const RES = 512; // the export's fixed input resolution

// BiRefNet preprocessing: ImageNet normalization, rescale 1/255, NCHW.
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

// Alpha cutoff (post-sigmoid, 0-1) for a pixel to count as foreground.
const MASK_THRESH = 0.5;

export type ProgressCallback = (fraction: number) => void;

export interface SegmentResult {
  /** Tight subject box in ORIGINAL-image pixel coordinates. */
  bbox: BoundingBox;
  /** Fraction of the crop the matte marked as foreground (diagnostic). */
  coverage: number;
  /** Whether the model ran on WebGPU or fell back to WASM. */
  device: "webgpu" | "wasm";
  /** Inference wall-time in ms (excludes first-load download). */
  inferenceTime: number;
  /** Whether the matte tightened the crop at all. */
  tightened: boolean;
  /** Grayscale alpha-matte preview (512×512 PNG data URL), for inspection. */
  maskDataUrl: string;
}

let transformersPromise: Promise<TransformersModule> | null = null;
function loadTransformers(): Promise<TransformersModule> {
  if (typeof window === "undefined") {
    throw new Error("Segmentation can only run in the browser");
  }
  if (!transformersPromise) {
    transformersPromise = import("@huggingface/transformers");
  }
  return transformersPromise;
}

// AutoModel return type, narrowed to what we call.
type SegModel = {
  (inputs: Record<string, unknown>): Promise<Record<string, { data: ArrayLike<number>; dims: number[] }>>;
  dispose?: () => Promise<unknown>;
};

let modelCache: { model: SegModel; device: "webgpu" | "wasm" } | null = null;

/** Whether the segmentation model is already downloaded and resident. */
export function isSegmentModelLoaded(): boolean {
  return modelCache !== null;
}

/**
 * Load BiRefNet-512 from the HF Hub. The app is otherwise R2-only with
 * `allowRemoteModels=false` (a guard so a failed R2 fetch can't silently fall
 * back to the Hub) — this model genuinely lives on the Hub, so we flip both env
 * flags for the duration of this load and restore them afterwards, leaving the
 * RF-DETR R2 path untouched.
 */
async function loadModel(onProgress?: ProgressCallback) {
  if (modelCache) return modelCache;
  const mod = await loadTransformers();

  const prevLocal = mod.env.allowLocalModels;
  const prevRemote = mod.env.allowRemoteModels;
  mod.env.allowLocalModels = false; // force Hub, skip the /api/models/ probe
  mod.env.allowRemoteModels = true;

  const progress = onProgress
    ? (() => {
        const files = new Map<string, { loaded: number; total: number }>();
        return (info: { status?: string; file?: string; loaded?: number; total?: number }) => {
          if (info.status !== "progress" || !info.file) return;
          files.set(info.file, { loaded: info.loaded ?? 0, total: info.total ?? 0 });
          let loaded = 0,
            total = 0;
          for (const f of files.values()) {
            loaded += f.loaded;
            total += f.total;
          }
          if (total > 0) onProgress(loaded / total);
        };
      })()
    : undefined;

  try {
    // WebGPU + fp16 only. fp32 weights are 183 MB vs 94 MB for 16.
    if (!("gpu" in navigator)) {
      throw new Error(
        "Segmentation needs WebGPU, which this browser doesn't expose. Try a recent Chrome or Edge.",
      );
    }
    const model = (await mod.AutoModel.from_pretrained(MODEL_ID, {
      device: "webgpu",
      dtype: "fp16",
      progress_callback: progress,
    })) as unknown as SegModel;
    modelCache = { model, device: "webgpu" };
    return modelCache;
  } finally {
    mod.env.allowLocalModels = prevLocal;
    mod.env.allowRemoteModels = prevRemote;
  }
}

/**
 * Re-load the source image with anonymous CORS so the crop canvas isn't tainted.
 */
function loadCorsImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/**
 * Segment the given crop region of `image` and return a tightened box in
 * original-image coordinates. Pure refinement: the result is always within the
 * input crop.
 */
export async function segmentCropRegion(
  image: HTMLImageElement,
  cropBbox: BoundingBox,
  onProgress?: ProgressCallback,
): Promise<SegmentResult> {
  const { model, device } = await loadModel(onProgress);
  const { Tensor } = await loadTransformers();

  // Draw the crop region, stretched to RES×RES, onto a clean canvas.
  const src = await loadCorsImage(image.src);
  const canvas = document.createElement("canvas");
  canvas.width = RES;
  canvas.height = RES;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(
    src,
    cropBbox.x,
    cropBbox.y,
    cropBbox.width,
    cropBbox.height,
    0,
    0,
    RES,
    RES,
  );
  const { data } = ctx.getImageData(0, 0, RES, RES); // RGBA 0-255

  const plane = RES * RES;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) {
      const v = data[i * 4 + c] / 255;
      input[c * plane + i] = (v - IMAGENET_MEAN[c]) / IMAGENET_STD[c];
    }
  }

  const t0 = performance.now();
  const inputTensor = new Tensor("float32", input, [1, 3, RES, RES]);
  // The export names its input `input_image`; output is single-channel logits.
  const output = await model({ input_image: inputTensor });
  const inferenceTime = performance.now() - t0;

  const logitsTensor = output.logits ?? Object.values(output)[0];
  const dims = logitsTensor.dims;
  const H = dims[dims.length - 2];
  const W = dims[dims.length - 1];
  const logits = logitsTensor.data;

  // Sigmoid → alpha; find the tight foreground box in mask space, and build a
  // grayscale preview in one pass.
  const preview = document.createElement("canvas");
  preview.width = W;
  preview.height = H;
  const pctx = preview.getContext("2d")!;
  const pimg = pctx.createImageData(W, H);

  let minX = W,
    minY = H,
    maxX = -1,
    maxY = -1,
    fg = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const alpha = 1 / (1 + Math.exp(-logits[idx]));
      const g = Math.round(alpha * 255);
      const p = idx * 4;
      pimg.data[p] = pimg.data[p + 1] = pimg.data[p + 2] = g;
      pimg.data[p + 3] = 255;
      if (alpha >= MASK_THRESH) {
        fg++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  pctx.putImageData(pimg, 0, 0);
  const maskDataUrl = preview.toDataURL("image/png");

  const coverage = fg / (W * H);

  // Fail-safe: no foreground, or it fills ~the whole crop → keep the input.
  if (maxX < minX || maxY < minY || coverage >= 0.985) {
    return { bbox: cropBbox, coverage, device, inferenceTime, tightened: false, maskDataUrl };
  }

  // Map mask-space box back to original-image pixels (crop was stretched RES×RES).
  const sx = cropBbox.width / W;
  const sy = cropBbox.height / H;
  const bbox: BoundingBox = {
    x: cropBbox.x + minX * sx,
    y: cropBbox.y + minY * sy,
    width: (maxX + 1 - minX) * sx,
    height: (maxY + 1 - minY) * sy,
  };
  if (bbox.width < 8 || bbox.height < 8) {
    return { bbox: cropBbox, coverage, device, inferenceTime, tightened: false, maskDataUrl };
  }

  return { bbox, coverage, device, inferenceTime, tightened: true, maskDataUrl };
}
