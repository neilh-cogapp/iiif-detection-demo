import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, LayoutGrid, RotateCcw, ScanLine } from "lucide-react";

import { Sidebar } from "@/components/Sidebar";
import { ContactSheet } from "@/components/workbench/ContactSheet";
import { WelcomeOverlay } from "@/components/workbench/WelcomeOverlay";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { type ModelType, useColorChartDetector } from "@/hooks/useColorChartDetector";
import {
  type IIIFImage,
  type IIIFManifest,
  getFullImageUrl,
  loadImageFromUrl,
  parseManifest,
} from "@/lib/iiif";
import type { DetectionResult } from "@/types/detection";
import type { SegmentResult } from "@/lib/segment-crop";
import { loadFileToImage } from "@/lib/files";
import { logDetect } from "@/lib/utils";
import { saveViewerSession } from "@/lib/viewer-session";
import ResultView from "@/components/workbench/ResultView";
import EmptyState from "@/components/workbench/EmptyState";
import { ImageSource, ImageStatus } from "@/types/image";

const DEFAULT_MODEL_TYPE: ModelType =
  (process.env.NEXT_PUBLIC_MODEL_TYPE as ModelType) || "rfdetr-nano";

// Width requested from the IIIF Image API. Above the model's 640 input and
// the canvas's ~750 display size — fetching higher resolution is wasted bandwidth.
const IIIF_FETCH_WIDTH = 800;

export function Workbench() {
  const [modelType, setModelType] = useState<ModelType>(DEFAULT_MODEL_TYPE);
  const [manifest, setManifest] = useState<IIIFManifest | null>(null);
  const [manifestUrl, setManifestUrl] = useState<string | null>(null);
  const [imageSource, setImageSource] = useState<ImageSource | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [showCropOverlay, setShowCropOverlay] = useState(true);
  const [hoveredDetectionId, setHoveredDetectionId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, DetectionResult>>({});
  // EXPERIMENTAL tightened crops, keyed per image so they survive navigation
  // between manifest images. Uploads (no IIIF id) use a fixed key.
  const [segments, setSegments] = useState<Record<string, SegmentResult>>({});
  const [uploadResult, setUploadResult] = useState<DetectionResult | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ImageStatus>>({});
  const [batchRunning, setBatchRunning] = useState(false);
  const [viewMode, setViewMode] = useState<"single" | "contact-sheet">("single");
  // Global confidence threshold — single source of truth for the sidebar badge
  // counts, the contact sheet, the result view, and the exported session.
  const [confThreshold, setConfThreshold] = useState(0.25);
  // The model download is gated behind the welcome screen — loading only
  // starts once the user clicks "Ready to begin".
  const [started, setStarted] = useState(false);
  const [bootDone, setBootDone] = useState(false);

  const { isReady, isLoading, loadProgress, isDetecting, error, detect } = useColorChartDetector({
    modelType,
    autoLoad: started,
  });

  // Dismiss the welcome overlay for good once the first load completes.
  // Later model switches are surfaced by the sidebar's own loading state.
  useEffect(() => {
    if (isReady && !bootDone) {
      Promise.resolve().then(() => setBootDone(true));
    }
  }, [isReady, bootDone]);

  const busy = isDetecting || batchRunning;

  // Derive the displayed result from either IIIF results or the local file upload
  const displayedResult = imageSource?.iiifMetadata
    ? selectedImageId
      ? (results[selectedImageId] ?? null)
      : null
    : uploadResult;

  // The current image's tightened crop, if any. IIIF images key on their id;
  // a local upload uses a fixed key.
  const segmentKey =
    selectedImageId ?? (imageSource && !imageSource.iiifMetadata ? "__upload__" : null);
  const currentSegment = segmentKey ? (segments[segmentKey] ?? null) : null;
  const setCurrentSegment = useCallback(
    (s: SegmentResult | null) => {
      if (!segmentKey) return;
      setSegments((prev) => {
        if (s) return { ...prev, [segmentKey]: s };
        if (!(segmentKey in prev)) return prev;
        const next = { ...prev };
        delete next[segmentKey];
        return next;
      });
    },
    [segmentKey],
  );

  const handleConfThresholdChange = useCallback((next: number) => {
    setConfThreshold(next);
    // A confidence change re-derives every base crop, so any stored tightened
    // boxes (computed against the old crop) no longer apply — drop them all.
    setSegments({});
  }, []);

  const showResultFor = useCallback(
    async (image: IIIFImage) => {
      setSelectedImageId(image.id);

      const fullUrl = getFullImageUrl(image.imageServiceUrl, IIIF_FETCH_WIDTH);
      const img = await loadImageFromUrl(fullUrl);
      setImageSource({ image: img, name: image.label, iiifMetadata: image });

      const cached = results[image.id];
      if (cached || !isReady) return img;

      setStatuses((s) => ({ ...s, [image.id]: "processing" }));
      try {
        const r = await detect(img);
        logDetect("single", image.id, img, r);
        if (r) {
          setResults((prev) => ({ ...prev, [image.id]: r }));
          setStatuses((s) => ({ ...s, [image.id]: "done" }));
        } else {
          setStatuses((s) => ({ ...s, [image.id]: "error" }));
        }
      } catch {
        setStatuses((s) => ({ ...s, [image.id]: "error" }));
      }
      return img;
    },
    [results, isReady, detect],
  );

  const canOpenInViewer =
    manifest !== null && manifestUrl !== null && Object.keys(results).length > 0;

  const [viewerSaveError, setViewerSaveError] = useState<string | null>(null);
  const handleOpenInViewer = useCallback(() => {
    if (!canOpenInViewer || !manifest || !manifestUrl) return;
    const ok = saveViewerSession({
      v: 1,
      manifestUrl,
      manifest,
      results,
      // Persist only the box, not the heavy matte preview.
      segments: Object.fromEntries(
        Object.entries(segments).map(([id, s]) => [id, { bbox: s.bbox }]),
      ),
      modelType,
      confidenceThreshold: confThreshold,
      savedAt: Date.now(),
    });
    if (!ok) {
      setViewerSaveError(
        "Couldn’t save the viewer session — browser storage may be full. " +
          "Try detecting fewer images, or clear site storage and try again.",
      );
      return;
    }
    setViewerSaveError(null);
    window.open("/viewer", "_blank", "noopener,noreferrer");
  }, [canOpenInViewer, manifest, manifestUrl, results, segments, modelType, confThreshold]);

  const handleSelectFile = useCallback(
    async (file: File) => {
      if (isDetecting || batchRunning) return;
      const img = await loadFileToImage(file);
      setManifest(null);
      setManifestUrl(null);
      setSelectedImageId(null);
      setUploadResult(null);
      setSegments({});
      setViewMode("single");
      setImageSource({ image: img, name: file.name });
      if (isReady) {
        const r = await detect(img);
        if (r) setUploadResult(r);
      }
    },
    [isReady, isDetecting, batchRunning, detect],
  );

  const handleLoadManifestUrl = useCallback(async (url: string) => {
    const parsed = await parseManifest(url);
    setManifest(parsed);
    setManifestUrl(url);
    setResults({});
    setSegments({});
    setUploadResult(null);
    setStatuses({});
    setSelectedImageId(null);
    setImageSource(null);
    setViewMode("contact-sheet");
  }, []);

  const handleReset = useCallback(() => {
    setManifest(null);
    setManifestUrl(null);
    setResults({});
    setSegments({});
    setUploadResult(null);
    setStatuses({});
    setSelectedImageId(null);
    setImageSource(null);
    setViewMode("single");
  }, []);

  // Manifest URL + model type the auto-run batch last started for.
  const autoStartedRef = useRef<string | null>(null);

  const handleModelChange = useCallback(
    (next: ModelType) => {
      if (next === modelType) return;
      // Cached results are model-specific — drop them so the user can't
      // mistake stale boxes from the previous model for current output.
      setResults({});
      setSegments({});
      setUploadResult(null);
      setStatuses({});
      // Release the auto-run guard so the manifest re-batches under the new
      // model. Without this, only the visible image gets re-detected and the
      // rest of the contact sheet stays empty.
      autoStartedRef.current = null;
      setModelType(next);
    },
    [modelType],
  );

  const handleRunAll = useCallback(async () => {
    if (!manifest || !isReady || batchRunning) return;
    setBatchRunning(true);
    try {
      // Preload up to 100 images immediately as concurrent promises.
      // By the time detection finishes image N, image N+1 is already in
      // memory — the detect loop just awaits an already-resolved promise.
      // Browser connection limits (6 per host) provide natural rate-limiting.
      const preload = new Map<string, Promise<HTMLImageElement>>();
      for (const iiifImage of manifest.images.slice(0, 100)) {
        if (results[iiifImage.id]) continue;
        const url = getFullImageUrl(iiifImage.imageServiceUrl, IIIF_FETCH_WIDTH);
        preload.set(iiifImage.id, loadImageFromUrl(url));
      }

      for (const iiifImage of manifest.images) {
        if (results[iiifImage.id]) continue;
        setStatuses((s) => ({ ...s, [iiifImage.id]: "processing" }));
        try {
          const fullUrl = getFullImageUrl(iiifImage.imageServiceUrl, IIIF_FETCH_WIDTH);
          const img = await (preload.get(iiifImage.id) ?? loadImageFromUrl(fullUrl));
          const r = await detect(img);
          logDetect("batch", iiifImage.id, img, r);
          if (r) {
            setResults((prev) => ({ ...prev, [iiifImage.id]: r }));
            setStatuses((s) => ({ ...s, [iiifImage.id]: "done" }));
          } else {
            setStatuses((s) => ({ ...s, [iiifImage.id]: "error" }));
          }
        } catch {
          setStatuses((s) => ({ ...s, [iiifImage.id]: "error" }));
        }
      }
    } finally {
      setBatchRunning(false);
    }
  }, [manifest, isReady, batchRunning, results, detect]);

  // Auto-run detection across the whole manifest as soon as it loads and the
  // model is ready. Keyed on manifest URL + model type (rather than the
  // manifest object) so a model switch on the same manifest re-triggers the
  // batch — `handleModelChange` resets the ref to release the guard.
  useEffect(() => {
    if (!manifest || !manifestUrl || !isReady || manifest.images.length === 0) return;
    const key = `${manifestUrl}::${modelType}`;
    if (autoStartedRef.current === key) return;
    autoStartedRef.current = key;

    const first = manifest.images[0];
    setSelectedImageId(first.id);
    void (async () => {
      try {
        const img = await loadImageFromUrl(
          getFullImageUrl(first.imageServiceUrl, IIIF_FETCH_WIDTH),
        );
        setImageSource({ image: img, name: first.label, iiifMetadata: first });
      } catch {
        // Display load failed — the batch still runs and the sidebar
        // surfaces per-image status.
      }
      await handleRunAll();
    })();
  }, [manifest, manifestUrl, modelType, isReady, handleRunAll]);

  // Re-detect the uploaded file when the model changes / finishes loading.
  // The manifest path is handled by the auto-run effect above (which re-keys
  // on modelType), so skip when a manifest is loaded to avoid racing it.
  // Deliberately keyed on the model only, not on the image or detector.
  /* oxlint-disable react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps */
  useEffect(() => {
    if (!isReady || !imageSource || isDetecting) return;
    if (imageSource.iiifMetadata) return;
    void (async () => {
      try {
        const result = await detect(imageSource.image);
        if (result) setUploadResult(result);
      } catch {
        // Upload re-detect failures surface via the detector hook's `error`.
      }
    })();
  }, [modelType, isReady]);
  /* oxlint-enable react/exhaustive-effect-dependencies, react-hooks/exhaustive-deps */

  return (
    <div className="relative grid grid-cols-12 min-h-screen">
      {!bootDone && (
        <WelcomeOverlay
          loading={isLoading}
          progress={loadProgress}
          ready={isReady}
          error={error}
          onBegin={() => setStarted(true)}
        />
      )}

      <Sidebar
        manifest={manifest}
        manifestUrl={manifestUrl}
        selectedImageId={selectedImageId}
        imageStatuses={statuses}
        detectionCounts={Object.fromEntries(
          Object.entries(results).map(([id, r]) => [
            id,
            r.detections.filter((d) => d.confidence >= confThreshold).length,
          ]),
        )}
        modelType={modelType}
        modelReady={isReady}
        modelLoading={isLoading}
        busy={busy}
        onLoadManifest={handleLoadManifestUrl}
        onSelectImage={(image) => void showResultFor(image)}
        onSelectFile={handleSelectFile}
        onRunAll={handleRunAll}
        onClearManifest={handleReset}
        onModelChange={handleModelChange}
      />

      <main className="col-span-9 min-h-screen flex flex-col">
        <div className="w-full px-6 py-8 flex flex-col flex-1 space-y-6">
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Detection error</AlertTitle>
              <AlertDescription>{error.message}</AlertDescription>
            </Alert>
          )}

          {viewerSaveError && (
            <Alert variant="destructive">
              <AlertTitle>Couldn’t open viewer</AlertTitle>
              <AlertDescription>{viewerSaveError}</AlertDescription>
            </Alert>
          )}

          {/* Toolbar: view tabs (manifest only) + global session actions */}
          {(manifest || imageSource) && (
            <div className="flex items-center gap-2">
              {manifest && (
                <div className="inline-flex rounded-md border bg-muted p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("single")}
                    className={[
                      "flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors",
                      viewMode === "single"
                        ? "bg-background shadow text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                  >
                    <ScanLine className="size-3.5" />
                    Single
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("contact-sheet")}
                    className={[
                      "flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors",
                      viewMode === "contact-sheet"
                        ? "bg-background shadow text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                  >
                    <LayoutGrid className="size-3.5" />
                    Contact sheet
                  </button>
                </div>
              )}
              <div className="ml-auto flex items-center gap-2">
                {canOpenInViewer && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleOpenInViewer}
                    title="Open this manifest in the IIIF viewer with each canvas cropped to the detected calibration-free region"
                  >
                    <ExternalLink className="size-3.5" />
                    Open in viewer
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={handleReset}>
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              </div>
            </div>
          )}

          {viewMode === "contact-sheet" && manifest ? (
            <ContactSheet
              manifest={manifest}
              results={results}
              statuses={statuses}
              confThreshold={confThreshold}
              onConfThresholdChange={handleConfThresholdChange}
              onSelectImage={(image) => {
                setViewMode("single");
                void showResultFor(image);
              }}
            />
          ) : !imageSource ? (
            <>
              <EmptyState onLoadExample={handleLoadManifestUrl} />
              {/* Anchored footer — `mt-auto` in the flex-col main pushes this
                  to the bottom of the viewport on the empty/landing state. */}
              <div className="mt-auto pt-6 flex items-end justify-between gap-3 text-sm text-muted-foreground">
                <span>
                  Questions?{" "}
                  <a href="mailto:iiif@cogapp.com" className="underline hover:text-foreground">
                    iiif@cogapp.com
                  </a>
                </span>
                <a
                  href="https://www.cogapp.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Cogapp"
                  className="inline-block"
                >
                  {/* oxlint-disable-next-line nextjs/no-img-element */}
                  <img src="/cogapp-logo.svg" alt="Cogapp" className="h-4 w-auto" />
                </a>
              </div>
            </>
          ) : (
            <ResultView
              imageSource={imageSource}
              result={displayedResult}
              isDetecting={isDetecting}
              showCropOverlay={showCropOverlay}
              onToggleOverlay={setShowCropOverlay}
              hoveredDetectionId={hoveredDetectionId}
              onHoverDetection={setHoveredDetectionId}
              confThreshold={confThreshold}
              onConfThresholdChange={handleConfThresholdChange}
              segment={currentSegment}
              onSegmentChange={setCurrentSegment}
              modelType={modelType}
            />
          )}
        </div>
      </main>
    </div>
  );
}
