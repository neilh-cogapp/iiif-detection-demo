import { confidenceColor } from "@/lib/confidence";
import { suggestCrop } from "@/lib/crop";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import type { IIIFImage, IIIFManifest } from "@/lib/iiif";
import type { DetectionResult } from "@/types/detection";
import type { ImageStatus } from "@/types/image";
import StatusIcon from "@/components/sidebar/StatusIcon";
import { CheckCircle2, ImageIcon, ScanSearch } from "lucide-react";

function cropThumbnailUrl(
  serviceUrl: string,
  iiifRegion: string | null,
  thumbWidth = 280,
): string {
  const base = serviceUrl.endsWith("/") ? serviceUrl.slice(0, -1) : serviceUrl;
  if (iiifRegion && iiifRegion !== "full") {
    return `${base}/${iiifRegion}/${thumbWidth},/0/default.jpg`;
  }
  return `${base}/full/${thumbWidth},/0/default.jpg`;
}

function Cell({
  image,
  index,
  result,
  status,
  confThreshold,
  onSelect,
}: {
  image: IIIFImage;
  index: number;
  result: DetectionResult | undefined;
  status: ImageStatus;
  confThreshold: number;
  onSelect: () => void;
}) {
  // Recompute count + crop live from the global threshold so the contact sheet
  // stays in sync with the slider, not the raw inference output.
  const visible = result?.detections.filter((d) => d.confidence >= confThreshold) ?? [];
  const liveCrop = result
    ? suggestCrop(visible, result.imageSize.width, result.imageSize.height, confThreshold)
    : null;
  const cropRegion = liveCrop && liveCrop.iiifRegion !== "full" ? liveCrop.iiifRegion : null;

  const thumbUrl = result
    ? cropThumbnailUrl(image.imageServiceUrl, cropRegion)
    : (image.thumbnailUrl ?? null);

  const detectionCount = visible.length;
  const hasCrop = cropRegion != null;
  // Colour the count badge by the strongest visible detection on the card.
  const maxConfidence = visible.reduce((m, d) => Math.max(m, d.confidence), 0);

  const statusLabel: Record<ImageStatus, string> = {
    idle: "Pending",
    processing: "Scanning…",
    done: "Done",
    error: "Error",
  };

  return (
    <div className="group relative rounded-lg overflow-hidden border-2 border-muted bg-card transition-colors cursor-pointer">
      {/* Thumbnail — shows the cropped region when a crop was found, framed by a green dashed border to match the viewer's crop styling. */}
      <button
        type="button"
        className="relative w-full aspect-[4/3] block bg-muted overflow-hidden"
        onClick={onSelect}
        aria-label={`View ${image.label}`}
      >
        {thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbUrl}
            alt={image.label}
            className="w-full h-full object-contain"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">
            No preview
          </div>
        )}
        {/* Image index — top-right corner */}
        <span className="absolute top-1.5 right-1.5 text-[12px] px-1.5 py-0.5 rounded font-medium bg-black/60 text-white tabular-nums">
          {index}
        </span>
      </button>

      {/* Footer */}
      <div className="px-2 py-1.5 flex items-center gap-1.5 min-w-0">
        <StatusIcon status={status} />
        <span className="text-[12px] text-muted-foreground shrink-0">{statusLabel[status]}</span>
        <span className="text-xs truncate flex-1 text-muted-foreground" title={image.label}>
          {image.label}
        </span>
        {detectionCount > 0 && (
          <Badge
            className="text-[12px] px-1 py-0 shrink-0 text-white border-transparent"
            style={{ backgroundColor: confidenceColor(maxConfidence) }}
            title={`${detectionCount} detection${detectionCount !== 1 ? "s" : ""}`}
          >
            {detectionCount}
          </Badge>
        )}
      </div>

      {/* Crop-found indicator — top-left */}
      {result && (
        <div
          className={[
            "absolute top-1.5 left-1.5 text-[12px] px-1.5 py-0.5 rounded font-medium",
            hasCrop ? "bg-green-500 text-white" : "bg-black/60 text-white",
          ].join(" ")}
        >
          {hasCrop ? "Suggested crop" : "Full image"}
        </div>
      )}
    </div>
  );
}

/** Floating stats panel — fixed bottom-right, summarises the whole batch at
 *  the current threshold without requiring the user to scroll to a header. */
function StatHud({
  totalImages,
  processedImages,
  imagesWithDetections,
  totalDetections,
  confThreshold,
  onConfThresholdChange,
}: {
  totalImages: number;
  processedImages: number;
  imagesWithDetections: number;
  totalDetections: number;
  confThreshold: number;
  onConfThresholdChange: (v: number) => void;
}) {
  return (
    <div className="fixed bottom-6 right-6 z-20 w-64 rounded-xl border bg-card/95 backdrop-blur-sm shadow-lg p-4 space-y-3 text-sm">
      <p className="font-medium text-xs uppercase tracking-wide text-muted-foreground">
        Batch summary
      </p>

      <ul className="space-y-1.5 text-sm">
        <li className="flex items-center gap-2">
          <ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-muted-foreground">Images</span>
          <span className="ml-auto tabular-nums font-medium">
            {processedImages}/{totalImages}
          </span>
        </li>
        <li className="flex items-center gap-2">
          <CheckCircle2 className="size-3.5 shrink-0 text-green-500" />
          <span className="text-muted-foreground">With detections</span>
          <span className="ml-auto tabular-nums font-medium">{imagesWithDetections}</span>
        </li>
        <li className="flex items-center gap-2">
          <ScanSearch className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-muted-foreground">Detections</span>
          <span className="ml-auto tabular-nums font-medium">{totalDetections}</span>
        </li>
      </ul>

      <div className="border-t pt-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="cs-conf" className="text-xs text-muted-foreground whitespace-nowrap">
            Min confidence
          </Label>
          <span className="text-xs tabular-nums text-muted-foreground w-9 text-right">
            {(confThreshold * 100).toFixed(0)}%
          </span>
        </div>
        <input
          id="cs-conf"
          type="range"
          min={0.05}
          max={0.95}
          step={0.05}
          value={confThreshold}
          onChange={(e) => onConfThresholdChange(Number(e.target.value))}
          className="w-full accent-foreground"
        />
      </div>
    </div>
  );
}

export function ContactSheet({
  manifest,
  results,
  statuses,
  confThreshold,
  onConfThresholdChange,
  onSelectImage,
}: {
  manifest: IIIFManifest;
  results: Record<string, DetectionResult>;
  statuses: Record<string, ImageStatus>;
  confThreshold: number;
  onConfThresholdChange: (v: number) => void;
  onSelectImage: (image: IIIFImage) => void;
}) {
  // Aggregate stats recomputed at the current threshold for the HUD.
  const totalImages = manifest.images.length;
  const processedImages = manifest.images.filter((img) => results[img.id]).length;
  const imagesWithDetections = manifest.images.filter((img) => {
    const r = results[img.id];
    return r && r.detections.some((d) => d.confidence >= confThreshold);
  }).length;
  const totalDetections = manifest.images.reduce((sum, img) => {
    const r = results[img.id];
    return sum + (r ? r.detections.filter((d) => d.confidence >= confThreshold).length : 0);
  }, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {manifest.images.map((image, i) => (
          <Cell
            key={image.id}
            image={image}
            index={i + 1}
            result={results[image.id]}
            status={statuses[image.id] ?? "idle"}
            confThreshold={confThreshold}
            onSelect={() => onSelectImage(image)}
          />
        ))}
      </div>

      <StatHud
        totalImages={totalImages}
        processedImages={processedImages}
        imagesWithDetections={imagesWithDetections}
        totalDetections={totalDetections}
        confThreshold={confThreshold}
        onConfThresholdChange={onConfThresholdChange}
      />
    </div>
  );
}
