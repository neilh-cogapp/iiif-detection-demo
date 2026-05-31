"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { suggestCrop } from "@/lib/crop";
import { type IIIFImage } from "@/lib/iiif";
import {
  buildDerivedView,
  type CanvasAnalysis,
  type PixelRegion,
} from "@/lib/iiif-derived-manifest";
import { type ViewerSession } from "@/lib/viewer-session";
import { ViewerHeader } from "./ViewerHeader";

// Clover embeds OpenSeadragon and touches window — load client-only.
const CloverViewer = dynamic(() => import("@samvera/clover-iiif/viewer"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center text-sm text-muted-foreground bg-muted">
      Loading viewer…
    </div>
  ),
});

type ViewerMode = { kind: "session"; session: ViewerSession };

interface ResolvedViewerProps {
  mode: ViewerMode;
  /** Confidence threshold snapshotted from the session (baked at open). */
  threshold: number;
}

/** Suggested crop → pixel region on the full-resolution canvas. */
function cropToPixelRegion(
  image: IIIFImage,
  detections: Parameters<typeof suggestCrop>[0],
  imageSize: { width: number; height: number },
  threshold: number,
): PixelRegion | null {
  const crop = suggestCrop(detections, imageSize.width, imageSize.height, threshold);
  if (!crop || crop.iiifRegion === "full") return null;
  return {
    x: (crop.percentage.x / 100) * image.width,
    y: (crop.percentage.y / 100) * image.height,
    width: (crop.percentage.width / 100) * image.width,
    height: (crop.percentage.height / 100) * image.height,
  };
}

export function ResolvedViewer({ mode, threshold }: ResolvedViewerProps) {
  const { session } = mode;
  const manifestLabel = session.manifest.label;
  const [showJson, setShowJson] = useState(false);

  // Per-canvas analysis keyed by canvas id, recomputed when the threshold
  // changes. `buildDerivedView` matches canvases by id when it clones the
  // source manifest, so this map IS the layer-on data.
  const perCanvas = useMemo(() => {
    const m = new Map<string, CanvasAnalysis>();
    for (const image of session.manifest.images) {
      const result = session.results[image.id];
      if (!result) continue;

      const sx = image.width / result.imageSize.width;
      const sy = image.height / result.imageSize.height;

      // A user-tightened crop (experimental segmentation) takes precedence over
      // the crop recomputed from detections. Its bbox is in detection-image
      // pixels, so scale it onto the full-resolution canvas like detections.
      const seg = session.segments?.[image.id];
      const cropRegion: PixelRegion | null = seg
        ? {
            x: seg.bbox.x * sx,
            y: seg.bbox.y * sy,
            width: seg.bbox.width * sx,
            height: seg.bbox.height * sy,
          }
        : cropToPixelRegion(image, result.detections, result.imageSize, threshold);

      const detections = result.detections
        .filter((d) => d.confidence >= threshold)
        .map((d) => ({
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
        }));
      m.set(image.canvasId, {
        cropRegion,
        detections,
        imageServiceUrl: image.imageServiceUrl,
      });
    }
    return m;
  }, [session, threshold]);

  // Clone the source manifest and append our annotation pages. The cookbook
  // recipe 0021 pattern — `annotations` is purely additive on each canvas.
  const manifest = useMemo(
    () =>
      buildDerivedView({
        source: session.manifest.raw,
        perCanvas,
        generator: {
          id: "https://github.com/cogapp/color-chart-detect",
          name: `color-chart-detect (${session.modelType})`,
        },
      }).manifest,
    [session.manifest.raw, perCanvas, session.modelType],
  );

  // Clover feeds the manifest into @iiif/helpers/vault which may mutate the
  // object in place. Pass a deep clone so our JSON display stays pristine.
  const cloverManifest = useMemo(
    () => JSON.parse(JSON.stringify(manifest)) as typeof manifest,
    [manifest],
  );

  return (
    <div className="h-screen flex flex-col bg-background text-foreground">
      <ViewerHeader
        manifestLabel={manifestLabel}
        manifestUrl={session.manifestUrl}
        modelType={session.modelType}
        resultsCount={Object.keys(session.results).length}
        imagesCount={session.manifest.images.length}
        derivedManifest={manifest}
        showJson={showJson}
        onToggleJson={() => setShowJson((v) => !v)}
      />

      {showJson && (
        <div className="shrink-0 h-80 border-b overflow-auto bg-muted/30">
          <pre className="p-4 text-xs font-mono text-foreground leading-relaxed">
            {JSON.stringify(manifest, null, 2)}
          </pre>
        </div>
      )}

      <main className="flex-1 min-h-0">
        <CloverViewer
          iiifContent={cloverManifest}
          options={{
            showTitle: false,
            showIIIFBadge: false,
            annotations: { motivations: ["tagging", "highlighting"] },
            informationPanel: {
              open: true,
              renderToggle: true,
              renderAbout: true,
              renderAnnotation: true,
            },
          }}
        />
      </main>
    </div>
  );
}
