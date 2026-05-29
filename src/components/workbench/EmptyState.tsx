"use client";

import { useState } from "react";

import { ArrowRight, Crop, ImagePlus, Loader2, ScanSearch, ShieldCheck } from "lucide-react";

import { EXAMPLE_MANIFESTS } from "@/lib/example-manifests";
import { Button } from "@/components/ui/button";

const STEPS = [
  {
    icon: ImagePlus,
    title: "Add an image",
    body: "Paste a IIIF manifest URL in the sidebar. You can also upload just a single image to try it out the tool.",
  },
  {
    icon: ScanSearch,
    title: "Detect",
    body: "Detection starts automatically, and runs in the browser.",
  },
  {
    icon: Crop,
    title: "Use the result",
    body: "Get a suggested crop for an image and copy, export or share the outputs via the IIIF APIs.",
  },
];

function ChartMotif() {
  return (
    <div className="relative w-44 aspect-square shrink-0 select-none" aria-hidden="true">
      <div className="motion-box absolute inset-0 rounded-md p-2 ring-1 ring-white/10 bg-white/[0.03]">
        {/* Detection box, matching the app's green crop styling. */}
        <span className="motion-box pointer-events-none absolute inset-1 rounded-md border-2 border-dashed border-green-400" />
      </div>
    </div>
  );
}

export default function EmptyState({
  onLoadExample,
}: {
  onLoadExample: (url: string) => Promise<void>;
}) {
  const [loadingUrl, setLoadingUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async (url: string) => {
    setLoadingUrl(url);
    setError(null);
    try {
      await onLoadExample(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load manifest");
    } finally {
      setLoadingUrl(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      {/* Three-step tour. */}
      <div className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((step, i) => {
          const Icon = step.icon;
          return (
            <div
              key={step.title}
              className="animate-in fade-in slide-in-from-bottom-2 fill-mode-both rounded-lg border bg-card p-4"
              style={{ animationDelay: `${120 + i * 90}ms`, animationDuration: "500ms" }}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
                  <Icon className="size-4" />
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  0{i + 1}
                </span>
              </div>
              <h3 className="mt-3 text-sm font-semibold">{step.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {step.body}
              </p>
            </div>
          );
        })}
      </div>

      {/* Examples. */}
      <div
        className="animate-in fade-in fill-mode-both space-y-3"
        style={{ animationDelay: "420ms", animationDuration: "500ms" }}
      >
        <p className="text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Or try an example
        </p>
        <ul className="space-y-2">
          {EXAMPLE_MANIFESTS.map((ex) => (
            <li key={ex.url}>
              <Button
                type="button"
                variant="outline"
                className="group w-full justify-start h-auto py-3 px-4"
                disabled={loadingUrl !== null}
                onClick={() => void handleClick(ex.url)}
              >
                <div className="flex min-w-0 flex-1 flex-col items-start text-left">
                  <span className="w-full truncate text-sm font-medium">{ex.label}</span>
                  <span className="text-xs text-muted-foreground">{ex.source}</span>
                </div>
                {loadingUrl === ex.url ? (
                  <Loader2 className="ml-2 size-4 shrink-0 animate-spin" />
                ) : (
                  <ArrowRight className="ml-2 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                )}
              </Button>
            </li>
          ))}
        </ul>
        {error && <p className="text-center text-xs text-destructive">{error}</p>}
      </div>

      {/* Fine print. */}
      <div className="space-y-1.5 text-center text-xs text-muted-foreground">
        <p className="flex items-center justify-center gap-1.5">
          <ShieldCheck className="size-3.5 shrink-0" />
          All inference runs in the browser — any uploaded images never leave your device.
        </p>
        <p>
          Detection isn’t perfect (sadly!) — try adjusting the confidence slider to a lower threashold if
          charts are missed or higher if you get false positives.
        </p>
      </div>
    </div>
  );
}
