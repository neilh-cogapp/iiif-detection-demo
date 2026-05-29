import { useMemo, useState } from "react";

import { Check, Copy, Loader2 } from "lucide-react";

import { CropPreview } from "@/components/workbench/CropPreview";
import { DetectionCanvas } from "@/components/shared/DetectionCanvas";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { type IIIFManifest } from "@/lib/iiif";
import { buildAnnotationPage } from "@/lib/iiif-annotations";
import { confidenceColor } from "@/lib/confidence";
import { suggestCrop } from "@/lib/crop";
import type { DetectionResult } from "@/types/detection";
import { ImageSource } from "@/types/image";

export default function ResultView({
  imageSource,
  result,
  isDetecting,
  showCropOverlay,
  onToggleOverlay,
  hoveredDetectionId,
  onHoverDetection,
  manifest,
  confThreshold,
  onConfThresholdChange,
}: {
  imageSource: ImageSource;
  result: DetectionResult | null;
  isDetecting: boolean;
  showCropOverlay: boolean;
  onToggleOverlay: (v: boolean) => void;
  hoveredDetectionId: string | null;
  onHoverDetection: (id: string | null) => void;
  manifest: IIIFManifest | null;
  confThreshold: number;
  onConfThresholdChange: (v: number) => void;
}) {
  const [copied, setCopied] = useState(false);

  const visibleDetections = useMemo(
    () => (result?.detections ?? []).filter((d) => d.confidence >= confThreshold),
    [result, confThreshold],
  );

  const visibleIds = hoveredDetectionId
    ? [hoveredDetectionId]
    : visibleDetections.map((d) => d.id);

  const liveCrop = useMemo(
    () =>
      result
        ? suggestCrop(
            visibleDetections,
            result.imageSize.width,
            result.imageSize.height,
            confThreshold,
          )
        : null,
    [result, visibleDetections, confThreshold],
  );
  const liveResult: DetectionResult | null = result
    ? { ...result, detections: visibleDetections, cropSuggestion: liveCrop }
    : null;

  // Direct IIIF Image API URL for the cropped region. Image API 3 uses the
  // `max` size keyword; 2.x uses `full`.
  const cropImageUrl = useMemo(() => {
    const meta = imageSource.iiifMetadata;
    if (!meta || !liveCrop || liveCrop.iiifRegion === "full") return null;
    const base = meta.imageServiceUrl.endsWith("/")
      ? meta.imageServiceUrl.slice(0, -1)
      : meta.imageServiceUrl;
    const size = manifest?.version === 2 ? "full" : "max";
    return `${base}/${liveCrop.iiifRegion}/${size}/0/default.jpg`;
  }, [imageSource.iiifMetadata, liveCrop, manifest?.version]);

  const handleCopyAnnotations = () => {
    if (!imageSource.iiifMetadata || !result) return;
    const page = buildAnnotationPage(visibleDetections, imageSource.iiifMetadata, result.imageSize);
    void navigator.clipboard.writeText(JSON.stringify(page, null, 2));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold truncate" title={imageSource.name}>
            {imageSource.name}
          </h2>
          {imageSource.iiifMetadata && (
            <Badge variant="secondary" className="mt-1">IIIF</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="overlay"
            checked={showCropOverlay}
            onCheckedChange={(v) => onToggleOverlay(v === true)}
          />
          <Label htmlFor="overlay" className="text-sm">Crop overlay</Label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Detection</CardTitle>
          </CardHeader>
          <CardContent>
            {isDetecting && !result ? (
              <div className="flex items-center justify-center h-64 text-muted-foreground">
                <Loader2 className="size-6 animate-spin" />
              </div>
            ) : (
              <DetectionCanvas
                image={imageSource.image}
                result={liveResult}
                showCropOverlay={showCropOverlay}
                visibleDetectionIds={visibleIds}
              />
            )}
            {result && !isDetecting && (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-muted-foreground">
                  {visibleDetections.length} detection
                  {visibleDetections.length !== 1 ? "s" : ""}
                  {" · "}
                  {result.inferenceTime.toFixed(0)}ms
                </p>
                <div className="flex items-center gap-3">
                  <Label htmlFor="conf" className="text-xs whitespace-nowrap">
                    Min confidence
                  </Label>
                  <input
                    id="conf"
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.05}
                    value={confThreshold}
                    onChange={(e) => onConfThresholdChange(Number(e.target.value))}
                    className="flex-1 accent-foreground"
                  />
                  <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
                    {(confThreshold * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {liveResult?.cropSuggestion ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Crop preview</CardTitle>
              </CardHeader>
              <CardContent>
                <CropPreview
                  image={imageSource.image}
                  result={liveResult}
                  iiifCropUrl={cropImageUrl}
                />
              </CardContent>
            </Card>
          ) : result ? (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground text-sm">
                No color chart detected.
              </CardContent>
            </Card>
          ) : null}

          {imageSource.iiifMetadata && liveCrop && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">IIIF region</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">Canvas:</span>{" "}
                  <code className="break-all">{imageSource.iiifMetadata.canvasId}</code>
                </p>
                <p>
                  <span className="font-medium text-foreground">Region:</span>{" "}
                  <code>{liveCrop.iiifRegion}</code>
                </p>
                <p className="pt-1">Paste into any IIIF viewer to load just this region.</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={handleCopyAnnotations}
                  disabled={visibleDetections.length === 0}
                >
                  {copied ? (
                    <Check className="size-4 mr-2" />
                  ) : (
                    <Copy className="size-4 mr-2" />
                  )}
                  {copied
                    ? "Copied annotation page"
                    : `Copy IIIF annotations (${visibleDetections.length})`}
                </Button>
              </CardContent>
            </Card>
          )}

          {result && result.detections.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">
                  Detections{" "}
                  <span className="text-xs text-muted-foreground font-normal">
                    (hover to highlight)
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1">
                  {[...visibleDetections]
                    .sort((a, b) => b.confidence - a.confidence)
                    .map((det) => (
                      <li
                        key={det.id}
                        onMouseEnter={() => onHoverDetection(det.id)}
                        onMouseLeave={() => onHoverDetection(null)}
                        className={[
                          "flex items-center justify-between text-sm rounded px-2 py-1 cursor-pointer",
                          hoveredDetectionId === det.id ? "bg-muted" : "hover:bg-muted/50",
                        ].join(" ")}
                      >
                        <Badge
                          className="text-white border-transparent"
                          style={{ backgroundColor: confidenceColor(det.confidence) }}
                          title="Colour chart or ruler used to calibrate the photo"
                        >
                          {det.className}
                        </Badge>
                        <span className="text-muted-foreground">
                          {(det.confidence * 100).toFixed(1)}%
                        </span>
                      </li>
                    ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
