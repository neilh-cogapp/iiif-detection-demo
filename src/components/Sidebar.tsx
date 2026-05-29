"use client";

import { useState } from "react";
import { Info, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import type { IIIFImage, IIIFManifest } from "@/lib/iiif";
import type { ModelType } from "@/hooks/useColorChartDetector";
import FileUpload from "@/components/sidebar/FileUpload";
import ManifestForm from "@/components/sidebar/ManifestForm";
import ManifestPanel from "@/components/sidebar/ManifestPanel";
import ModelStatus from "@/components/sidebar/ModelStatus";
import { ImageStatus } from "@/types/image";

// Selectable detection models, in display order.
const MODEL_OPTIONS: { type: ModelType; label: string }[] = [
  { type: "rfdetr-nano", label: "RF-DETR nano" },
  { type: "rfdetr-small", label: "RF-DETR small" },
];

const MODEL_INFO: Record<
  ModelType,
  { speed: string; size: string; bestFor: string; license: "Apache-2.0" }
> = {
  "rfdetr-nano": {
    speed: "Fast",
    size: "~27 MB",
    bestFor: "Our default. Small download size, accurate enough for most images.",
    license: "Apache-2.0",
  },
  "rfdetr-small": {
    speed: "Fast",
    size: "~29 MB",
    bestFor: "Worth trying if small or distant charts are being missed.",
    license: "Apache-2.0",
  },
};

export interface SidebarProps {
  manifest: IIIFManifest | null;
  manifestUrl: string | null;
  selectedImageId: string | null;
  imageStatuses: Record<string, ImageStatus>;
  detectionCounts: Record<string, number>;
  modelType: ModelType;
  modelReady: boolean;
  modelLoading: boolean;
  busy: boolean;
  canReDetect: boolean;
  onLoadManifest: (url: string) => void | Promise<void>;
  onSelectImage: (image: IIIFImage) => void;
  onSelectFile: (file: File) => void;
  onRunAll: () => void;
  onClearManifest: () => void;
  onModelChange: (model: ModelType) => void;
  onReDetect: () => void;
}

export function Sidebar(props: SidebarProps) {
  const [modelInfoOpen, setModelInfoOpen] = useState(false);

  return (
    <aside className="col-span-3 sticky top-0 h-screen border-r bg-card flex flex-col overflow-y-auto">
      <header className="px-4 py-4 border-b flex items-start justify-between gap-2 bg-black text-white">
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight">
            IIIF colour chart detection demo
          </h1>
          <p className="mt-0.5 text-[12px] text-white/70">
            A prototype by{" "}
            <a
              href="https://www.cogapp.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-white hover:underline"
            >
              Cogapp
            </a>
            .
          </p>
        </div>
        {props.canReDetect && (
          <button
            type="button"
            onClick={props.onReDetect}
            title="Re-run detection on current image"
            className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <RefreshCw className="size-4" />
          </button>
        )}
      </header>

      <div className="px-4 py-4 space-y-3">
        <ManifestForm onLoad={props.onLoadManifest} disabled={props.busy} />
        <Separator />
        <FileUpload onSelect={props.onSelectFile} disabled={props.busy} />
      </div>

      <Separator />

      <div className="flex-1 min-h-0 flex flex-col">
        {props.manifest ? (
          <ManifestPanel
            manifest={props.manifest}
            selectedImageId={props.selectedImageId}
            statuses={props.imageStatuses}
            detectionCounts={props.detectionCounts}
            busy={props.busy}
            onSelect={props.onSelectImage}
            onRunAll={props.onRunAll}
            onClear={props.onClearManifest}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center px-4 text-center">
            <p className="text-xs text-muted-foreground">
              Load a IIIF manifest to see thumbnails here.
            </p>
          </div>
        )}
      </div>

      <Separator />

      <div className="px-4 py-4 space-y-2">
        {/* Model label + info toggle */}
        <div className="flex items-center justify-between">
          <Label className="text-xs">Active model</Label>
          <button
            type="button"
            onClick={() => setModelInfoOpen((v) => !v)}
            title={modelInfoOpen ? "Hide model info" : "Show model info"}
            className={[
              "rounded p-0.5 transition-colors",
              modelInfoOpen
                ? "text-foreground bg-muted"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
          >
            <Info className="size-3.5" />
          </button>
        </div>

        {/* Model selector buttons */}
        <div className="grid grid-cols-2 gap-2">
          {MODEL_OPTIONS.map((opt) => (
            <Button
              key={opt.type}
              size="sm"
              variant={props.modelType === opt.type ? "default" : "outline"}
              disabled={props.busy || props.modelLoading}
              onClick={() => props.onModelChange(opt.type)}
            >
              {opt.label}
            </Button>
          ))}
        </div>

        {/* Expandable model info panel */}
        {modelInfoOpen && (
          <div className="rounded-md border bg-muted/40 divide-y text-[12px]">
            {MODEL_OPTIONS.map(({ type, label }) => {
              const info = MODEL_INFO[type];
              const isCurrent = props.modelType === type;
              return (
                <div
                  key={type}
                  className={[
                    "px-2.5 py-2 space-y-0.5",
                    isCurrent ? "bg-muted" : "",
                  ].join(" ")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {info.speed} · {info.size}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span className="leading-tight">{info.bestFor}</span>
                    <span className="shrink-0">{info.license}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <ModelStatus loading={props.modelLoading} ready={props.modelReady} />
      </div>
    </aside>
  );
}
