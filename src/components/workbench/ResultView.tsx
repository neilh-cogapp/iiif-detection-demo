import { useMemo, useState } from "react";

import { Check, Copy, Crop, Loader2, RotateCcw } from "lucide-react";

import { CropPreview } from "@/components/workbench/CropPreview";
import { PacmanEat } from "@/components/workbench/PacmanEat";
import { DetectionCanvas } from "@/components/shared/DetectionCanvas";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { buildAnnotationPage } from "@/lib/iiif-annotations";
import { detectorGenerator } from "@/lib/iiif-derived-manifest";
import { confidenceColor } from "@/lib/confidence";
import { bboxToCropSuggestion, suggestCrop } from "@/lib/crop";
import { isSegmentModelLoaded, type SegmentResult } from "@/lib/segment-crop";
import type { ModelType } from "@/hooks/useColorChartDetector";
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
  confThreshold,
  onConfThresholdChange,
  segment,
  onSegmentChange,
  modelType,
}: {
  imageSource: ImageSource;
  result: DetectionResult | null;
  isDetecting: boolean;
  showCropOverlay: boolean;
  onToggleOverlay: (v: boolean) => void;
  hoveredDetectionId: string | null;
  onHoverDetection: (id: string | null) => void;
  confThreshold: number;
  onConfThresholdChange: (v: number) => void;
  /**
   * EXPERIMENTAL crop refinement. Lifted to the parent and keyed per image, so
   * a tightened crop survives navigating between manifest images. `null` when
   * the current image has no refined crop.
   */
  segment: SegmentResult | null;
  onSegmentChange: (segment: SegmentResult | null) => void;
  /** Active detection model, recorded as annotation `generator` provenance. */
  modelType: ModelType;
}) {
  const [copied, setCopied] = useState(false);
  // 0 = inactive. Each click bumps it; used as PacmanEat's key so a re-click
  // remounts and replays from scratch while the eaten result otherwise persists.
  const [pacmanRun, setPacmanRun] = useState(0);

  // `segProgress` tracks the (large) first-load; the rest are transient and
  // local. The refined box itself lives in the parent (see `segment` prop).
  const [segmenting, setSegmenting] = useState(false);
  const [segError, setSegError] = useState<string | null>(null);
  const [segProgress, setSegProgress] = useState(0);
  // Module-level cache survives remounts, so the download hint only shows
  // before the first fetch.
  const [modelLoaded, setModelLoaded] = useState(isSegmentModelLoaded);

  const visibleDetections = useMemo(
    () => (result?.detections ?? []).filter((d) => d.confidence >= confThreshold),
    [result, confThreshold],
  );

  const visibleIds = hoveredDetectionId ? [hoveredDetectionId] : visibleDetections.map((d) => d.id);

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

  // Clear only the transient local UI state when the displayed image changes;
  // the refined box itself is keyed per image by the parent, so switching back
  // restores it. (A confidence change invalidates stored boxes in the parent.)
  const [shownResult, setShownResult] = useState(result);
  if (result !== shownResult) {
    setShownResult(result);
    setSegError(null);
    setSegProgress(0);
    setPacmanRun(0);
  }

  const effectiveCrop = useMemo(
    () =>
      segment && result
        ? bboxToCropSuggestion(segment.bbox, result.imageSize.width, result.imageSize.height)
        : liveCrop,
    [segment, liveCrop, result],
  );
  const liveResult: DetectionResult | null = result
    ? { ...result, detections: visibleDetections, cropSuggestion: effectiveCrop }
    : null;

  const handleSegment = async () => {
    if (!result || !liveCrop) return;
    setSegmenting(true);
    setSegError(null);
    setSegProgress(0);
    try {
      const { segmentCropRegion } = await import("@/lib/segment-crop");
      // Feed segmentation the crop with NO obstacle padding: the padding trims
      // a strip of artwork on the chart side, and a fuller subject segments
      // more cleanly. Falls back to the displayed (padded) crop if unavailable.
      const segInput = suggestCrop(
        visibleDetections,
        result.imageSize.width,
        result.imageSize.height,
        confThreshold,
        0,
      );
      const r = await segmentCropRegion(
        imageSource.image,
        (segInput ?? liveCrop).bbox,
        setSegProgress,
      );
      onSegmentChange(r);
    } catch (e) {
      setSegError(e instanceof Error ? e.message : "Segmentation failed");
    } finally {
      setSegmenting(false);
      setModelLoaded(isSegmentModelLoaded());
    }
  };

  // Direct IIIF Image API URL for the cropped region,
  // capped to an 800px longest edge.
  const cropImageUrl = useMemo(() => {
    const meta = imageSource.iiifMetadata;
    if (!meta || !effectiveCrop || effectiveCrop.iiifRegion === "full") return null;
    const base = meta.imageServiceUrl.endsWith("/")
      ? meta.imageServiceUrl.slice(0, -1)
      : meta.imageServiceUrl;
    return `${base}/${effectiveCrop.iiifRegion}/!800,800/0/default.jpg`;
  }, [imageSource.iiifMetadata, effectiveCrop]);

  const handleCopyAnnotations = () => {
    if (!imageSource.iiifMetadata || !result) return;
    const page = buildAnnotationPage(
      visibleDetections,
      imageSource.iiifMetadata,
      result.imageSize,
      detectorGenerator(modelType),
    );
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
            <Badge variant="secondary" className="mt-1">
              IIIF
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="overlay"
            checked={showCropOverlay}
            onCheckedChange={(v) => onToggleOverlay(v === true)}
          />
          <Label htmlFor="overlay" className="text-sm">
            Crop overlay
          </Label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Detection</CardTitle>
            {visibleDetections.length > 0 && !isDetecting && (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPacmanRun((n) => n + 1)}
                  title="Pac-Man hungry"
                >
                  ᗧ
                </Button>
                {pacmanRun > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setPacmanRun(0)}
                    title="Back to detection view"
                  >
                    ✕
                  </Button>
                )}
              </div>
            )}
          </CardHeader>
          <CardContent>
            {isDetecting && !result ? (
              <div className="flex items-center justify-center h-64 text-muted-foreground">
                <Loader2 className="size-6 animate-spin" />
              </div>
            ) : pacmanRun > 0 ? (
              <PacmanEat key={pacmanRun} image={imageSource.image} result={liveResult} />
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
                    Model confidence
                  </Label>
                  <input
                    id="conf"
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={confThreshold}
                    onChange={(e) => onConfThresholdChange(Number(e.target.value))}
                    className="flex-1 accent-foreground"
                  />
                  <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
                    {(confThreshold * 100).toFixed(0)}%
                  </span>
                </div>
                <div>
                  <Label htmlFor="conf" className="text-xs whitespace-nowrap">
                    {confThreshold < 0.25 ? `Less certain` : ` `}
                    {confThreshold > 0.9 ? `More certain` : ``}
                  </Label>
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
              <CardContent className="space-y-3">
                <CropPreview
                  image={imageSource.image}
                  result={liveResult}
                  iiifCropUrl={cropImageUrl}
                />

                <div className="border-t pt-3 space-y-2">
                  <div className="flex items-center gap-2">
                    {segment ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => onSegmentChange(null)}
                        disabled={segmenting}
                      >
                        <RotateCcw className="size-3.5 mr-1.5" />
                        Revert to detected crop
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={handleSegment}
                        disabled={segmenting || !liveCrop}
                      >
                        {segmenting ? (
                          <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Crop className="size-3.5 mr-1.5" />
                        )}
                        {segmenting ? "Processing…" : "Tighten crop"}
                      </Button>
                    )}
                    <Badge variant="secondary" className="shrink-0">
                      experimental
                    </Badge>
                  </div>

                  {!segment && !segmenting && !modelLoaded && (
                    <p className="text-xs text-muted-foreground">Needs additional download.</p>
                  )}

                  {segmenting && (
                    <p className="text-xs text-muted-foreground">
                      {segProgress > 0 && segProgress < 1
                        ? `Loading model… ${(segProgress * 100).toFixed(0)}% (≈94 MB first run)`
                        : "Running…"}
                    </p>
                  )}

                  {segError && <p className="text-xs text-destructive">{segError}</p>}

                  {segment && (
                    <div className="flex items-start gap-3">
                      {/* oxlint-disable-next-line nextjs/no-img-element -- data: URL, next/image can't optimize it */}
                      <img
                        src={segment.maskDataUrl}
                        alt="Segmentation matte"
                        className="size-16 rounded border object-cover bg-muted"
                      />
                      {/* <p className="text-xs text-muted-foreground">
                        {segment.tightened ? 'Tightened to ' : 'No suitable tightening identified.'}~{(segment.coverage * 100).toFixed(0)}%
                        of original area. Processing time: {segment.inferenceTime.toFixed(0)}ms.
                      </p> */}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : result ? (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground text-sm">
                No color chart detected.
              </CardContent>
            </Card>
          ) : null}

          {imageSource.iiifMetadata && effectiveCrop && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Annotations</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  onClick={handleCopyAnnotations}
                  disabled={visibleDetections.length === 0}
                >
                  {copied ? <Check className="size-4 mr-2" /> : <Copy className="size-4 mr-2" />}
                  {copied
                    ? "Copied annotation page"
                    : `Copy as annotations (${visibleDetections.length})`}
                </Button>
              </CardContent>
            </Card>
          )}

          {result && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Detections</CardTitle>
              </CardHeader>
              <CardContent>
                <ul
                  className="space-y-1"
                  style={{ minHeight: `${Math.max(1, result.detections.length) * 2}rem` }}
                >
                  {visibleDetections.length === 0 ? (
                    <li className="text-sm text-muted-foreground px-2 py-1">
                      None at this confidence
                    </li>
                  ) : (
                    [...visibleDetections]
                      .sort((a, b) => b.confidence - a.confidence)
                      .map((det) => (
                        <li key={det.id}>
                          <button
                            type="button"
                            onMouseEnter={() => onHoverDetection(det.id)}
                            onMouseLeave={() => onHoverDetection(null)}
                            onFocus={() => onHoverDetection(det.id)}
                            onBlur={() => onHoverDetection(null)}
                            className={[
                              "flex w-full items-center justify-between text-sm rounded px-2 py-1 cursor-pointer",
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
                          </button>
                        </li>
                      ))
                  )}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
