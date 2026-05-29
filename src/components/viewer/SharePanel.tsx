"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

interface SharePanelProps {
  derivedManifest: unknown;
  showJson: boolean;
  onToggleJson: () => void;
}

export function SharePanel({ derivedManifest, showJson, onToggleJson }: SharePanelProps) {
  const [copied, setCopied] = useState(false);

  // Blob URL for the download link — revoked when manifest changes or unmounts.
  const manifestBlobUrl = useMemo(() => {
    if (!derivedManifest) return null;
    const blob = new Blob([JSON.stringify(derivedManifest, null, 2)], {
      type: "application/ld+json",
    });
    return URL.createObjectURL(blob);
  }, [derivedManifest]);

  useEffect(() => {
    return () => {
      if (manifestBlobUrl) URL.revokeObjectURL(manifestBlobUrl);
    };
  }, [manifestBlobUrl]);

  const copyManifest = useCallback(() => {
    void navigator.clipboard.writeText(JSON.stringify(derivedManifest, null, 2));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }, [derivedManifest]);

  return (
    <div className="flex items-center gap-2">
      <Button
        variant={showJson ? "secondary" : "outline"}
        size="sm"
        onClick={onToggleJson}
      >
        {showJson ? "Hide JSON" : "Show JSON"}
      </Button>
      <Button variant="outline" size="sm" onClick={copyManifest}>
        {copied ? "Copied" : "Copy manifest"}
      </Button>
      {manifestBlobUrl && (
        <a
          href={manifestBlobUrl}
          download="annotated-manifest.json"
          title="Download annotated manifest JSON"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Download className="size-3.5 mr-1.5" />
          Download
        </a>
      )}
    </div>
  );
}
