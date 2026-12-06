import { DetectionResult } from "@/types/detection";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const DEBUG_LOG_ENABLED = process.env.NEXT_PUBLIC_DEBUG_LOG === "1";
export function logDetect(
  source: "batch" | "single" | "redetect",
  imageId: string,
  img: HTMLImageElement,
  result: DetectionResult | null,
) {
  if (!DEBUG_LOG_ENABLED) return;
  const payload = {
    tag: "detect",
    source,
    imageId,
    imageUrl: img.src,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    resultImageSize: result?.imageSize,
    detectionCount: result?.detections.length ?? 0,
    detections: result?.detections.map((d) => ({
      id: d.id,
      className: d.className,
      confidence: Number(d.confidence.toFixed(4)),
      bbox: {
        x: Math.round(d.bbox.x),
        y: Math.round(d.bbox.y),
        w: Math.round(d.bbox.width),
        h: Math.round(d.bbox.height),
      },
    })),
  };
  fetch("/api/debug-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}
