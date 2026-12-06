"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import type { IIIFImage, IIIFManifest } from "@/lib/iiif";
import { XCircle } from "lucide-react";
import ThumbnailRow from "./ThumbnailRow";
import { ImageStatus } from "@/types/image";

export default function ManifestPanel({
  manifest,
  selectedImageId,
  statuses,
  detectionCounts,
  busy,
  onSelect,
  onRunAll,
  onClear,
}: {
  manifest: IIIFManifest;
  selectedImageId: string | null;
  statuses: Record<string, ImageStatus>;
  detectionCounts: Record<string, number>;
  busy: boolean;
  onSelect: (image: IIIFImage) => void;
  onRunAll: () => void;
  onClear: () => void;
}) {
  return (
    <>
      <div className="px-4 py-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium truncate" title={manifest.label}>
              {manifest.label}
            </p>
            <p className="text-xs text-muted-foreground">
              {manifest.images.length} image
              {manifest.images.length !== 1 ? "s" : ""}{" "}
              <Badge variant="secondary" className="text-[12px] px-1 py-0">
                v{manifest.version}
              </Badge>
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onClear}
            className="shrink-0 text-xs"
          >
            <XCircle className="size-3.5 mr-1" />
            Clear
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full"
          disabled={busy || manifest.images.length === 0}
          onClick={onRunAll}
        >
          Run on all {manifest.images.length}
        </Button>
      </div>
      <Separator />
      <ScrollArea className="flex-1 min-h-0">
        <ul className="px-2 py-2 space-y-1">
          {manifest.images.map((image) => (
            <ThumbnailRow
              key={image.id}
              image={image}
              selected={image.id === selectedImageId}
              status={statuses[image.id] ?? "idle"}
              detectionCount={detectionCounts[image.id] ?? 0}
              disabled={busy}
              onClick={() => onSelect(image)}
            />
          ))}
        </ul>
      </ScrollArea>
    </>
  );
}
