"use client";

import { useEffect, useRef } from "react";
import { confidenceColor } from "@/lib/confidence";
import type { Detection, DetectionResult } from "@/types/detection";

interface DetectionCanvasProps {
  image: HTMLImageElement | null;
  result: DetectionResult | null;
  showCropOverlay?: boolean;
  maxWidth?: number;
  maxHeight?: number;
  /** Detection IDs to show. If undefined, shows only the top detection */
  visibleDetectionIds?: string[] | "all";
}

export function DetectionCanvas({
  image,
  result,
  showCropOverlay = true,
  maxWidth = 800,
  maxHeight = 600,
  visibleDetectionIds,
}: DetectionCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Calculate display size while maintaining aspect ratio
    const imgWidth = image.naturalWidth;
    const imgHeight = image.naturalHeight;
    const scale = Math.min(maxWidth / imgWidth, maxHeight / imgHeight, 1);

    const displayWidth = Math.round(imgWidth * scale);
    const displayHeight = Math.round(imgHeight * scale);

    canvas.width = displayWidth;
    canvas.height = displayHeight;

    // Draw the image onto the canvas
    ctx.drawImage(image, 0, 0, displayWidth, displayHeight);

    if (!result) return;

    // Draw crop overlay if enabled
    if (showCropOverlay && result.cropSuggestion) {
      const crop = result.cropSuggestion.bbox;

      // Darken the area that will be cropped out
      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";

      // Top region (above crop)
      if (crop.y > 0) {
        ctx.fillRect(0, 0, displayWidth, crop.y * scale);
      }

      // Bottom region (below crop)
      const cropBottom = (crop.y + crop.height) * scale;
      if (cropBottom < displayHeight) {
        ctx.fillRect(0, cropBottom, displayWidth, displayHeight - cropBottom);
      }

      // Left region (left of crop)
      if (crop.x > 0) {
        ctx.fillRect(0, crop.y * scale, crop.x * scale, crop.height * scale);
      }

      // Right region (right of crop)
      const cropRight = (crop.x + crop.width) * scale;
      if (cropRight < displayWidth) {
        ctx.fillRect(cropRight, crop.y * scale, displayWidth - cropRight, crop.height * scale);
      }

      // Draw crop border
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 4]);
      ctx.strokeRect(crop.x * scale, crop.y * scale, crop.width * scale, crop.height * scale);
      ctx.setLineDash([]);
    }

    // Determine which detections to show
    let detectionsToShow = result.detections;
    if (visibleDetectionIds === "all") {
      // Show all detections
    } else if (visibleDetectionIds !== undefined) {
      detectionsToShow = result.detections.filter((d) => visibleDetectionIds.includes(d.id));
    } else {
      // Default: show only the top detection (highest confidence)
      if (result.detections.length > 0) {
        const sorted = [...result.detections].sort((a, b) => b.confidence - a.confidence);
        detectionsToShow = [sorted[0]];
      }
    }

    for (const detection of detectionsToShow) {
      drawDetection(ctx, detection, scale);
    }
  }, [image, result, showCropOverlay, maxWidth, maxHeight, visibleDetectionIds]);

  if (!image) return null;

  return (
    <div className="relative inline-block">
      <canvas ref={canvasRef} className="max-w-full h-auto rounded-lg shadow-lg" />
      {result && (
        <div className="absolute bottom-2 right-2 bg-black/70 text-white text-xs px-2 py-1 rounded">
          {result.inferenceTime.toFixed(0)}ms
        </div>
      )}
    </div>
  );
}

function drawDetection(ctx: CanvasRenderingContext2D, detection: Detection, scale: number) {
  const { bbox, className, confidence } = detection;
  const color = confidenceColor(confidence);

  const x = bbox.x * scale;
  const y = bbox.y * scale;
  const w = bbox.width * scale;
  const h = bbox.height * scale;

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);

  const label = `${className} ${(confidence * 100).toFixed(0)}%`;
  ctx.font = "12px sans-serif";
  const textMetrics = ctx.measureText(label);
  const textHeight = 16;
  const padding = 4;

  ctx.fillStyle = color;
  ctx.fillRect(x, y - textHeight - padding, textMetrics.width + padding * 2, textHeight + padding);

  ctx.fillStyle = "#ffffff";
  ctx.fillText(label, x + padding, y - padding - 2);
}
