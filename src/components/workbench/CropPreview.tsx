"use client";

import { useEffect, useRef, useCallback } from "react";
import { Download, ExternalLink } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { DetectionResult } from "@/types/detection";

interface CropPreviewProps {
  image: HTMLImageElement | null;
  result: DetectionResult | null;
  maxWidth?: number;
  maxHeight?: number;
  /**
   * IIIF Image API URL for the crop region. When set, renders a link to the
   * image server (full-res, no re-encoding) instead of a canvas download.
   */
  iiifCropUrl?: string | null;
}

export function CropPreview({
  image,
  result,
  maxWidth = 400,
  maxHeight = 300,
  iiifCropUrl,
}: CropPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !result?.cropSuggestion) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const crop = result.cropSuggestion.bbox;
    const scale = Math.min(maxWidth / crop.width, maxHeight / crop.height, 1);
    const displayWidth = Math.round(crop.width * scale);
    const displayHeight = Math.round(crop.height * scale);

    canvas.width = displayWidth;
    canvas.height = displayHeight;
    ctx.drawImage(
      image,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      0,
      0,
      displayWidth,
      displayHeight,
    );
  }, [image, result, maxWidth, maxHeight]);

  const handleDownload = useCallback(() => {
    if (!image || !result?.cropSuggestion) return;
    const crop = result.cropSuggestion.bbox;
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    const link = document.createElement("a");
    link.download = "crop.jpg";
    link.href = canvas.toDataURL("image/jpeg", 0.95);
    link.click();
  }, [image, result]);

  if (!image || !result?.cropSuggestion) return null;

  const { cropSuggestion } = result;

  return (
    <div className="space-y-3">
      <canvas ref={canvasRef} className="max-w-full h-auto rounded" />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {Math.round(cropSuggestion.bbox.width)} × {Math.round(cropSuggestion.bbox.height)} px
        </p>
        {iiifCropUrl ? (
          <a
            href={iiifCropUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open full-resolution crop via IIIF Image API"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ExternalLink className="size-3.5 mr-1.5" />
            Open crop
          </a>
        ) : (
          <button
            type="button"
            onClick={handleDownload}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download className="size-3.5 mr-1.5" />
            Download
          </button>
        )}
      </div>
    </div>
  );
}
