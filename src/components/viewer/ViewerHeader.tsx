"use client";

import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { SharePanel } from "./SharePanel";

interface ViewerHeaderProps {
  manifestLabel: string;
  manifestUrl: string;
  modelType?: string;
  resultsCount: number;
  imagesCount: number;
  derivedManifest: unknown;
  showJson: boolean;
  onToggleJson: () => void;
}

export function ViewerHeader({
  manifestLabel,
  manifestUrl,
  modelType,
  resultsCount,
  imagesCount,
  derivedManifest,
  showJson,
  onToggleJson,
}: ViewerHeaderProps) {
  return (
    <header className="border-b shrink-0 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-semibold truncate" title={manifestLabel}>
            {manifestLabel}
          </h1>
          <div className="text-xs text-muted-foreground truncate">
            {resultsCount} of {imagesCount} image{imagesCount === 1 ? "" : "s"} analysed ·{" "}
            <Badge variant="secondary" className="text-[12px] px-1 py-0 align-middle">
              {modelType}
            </Badge>
          </div>
        </div>

        <SharePanel
          derivedManifest={derivedManifest}
          showJson={showJson}
          onToggleJson={onToggleJson}
        />

        <a
          href={manifestUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the original manifest URL"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <ExternalLink className="size-4 mr-2" />
          Source manifest
        </a>
      </div>
    </header>
  );
}
