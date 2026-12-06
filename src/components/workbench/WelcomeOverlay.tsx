"use client";

import { useEffect } from "react";

import NProgress from "nprogress";
import "nprogress/nprogress.css";

import { Button } from "@/components/ui/button";

// Drive the bar from real download progress: no auto-trickle, no spinner.
// NProgress renders into document.body (its default parent) — binding it to a
// conditionally-rendered element instead crashes done() once that element
// unmounts (querySelector returns null inside NProgress's render()).
NProgress.configure({ showSpinner: false, trickle: false, minimum: 0.05 });

interface WelcomeOverlayProps {
  /** Whether the model is currently downloading. */
  loading: boolean;
  /** Model-weight download progress, 0–1. */
  progress: number;
  /** Whether the model has finished loading. */
  ready: boolean;
  /** Any load error. */
  error: Error | null;
  /** Begin loading the model. */
  onBegin: () => void;
}

/**
 * Full-screen gate shown on first visit. The model weights + ONNX runtime are a
 * sizeable download, so loading is deferred behind an explicit click rather
 * than firing on mount.
 */
export function WelcomeOverlay({ loading, progress, ready, error, onBegin }: WelcomeOverlayProps) {
  // Map the real 0–1 weight-download fraction onto 5–95% of the bar, leaving
  // headroom for the un-instrumented tail (ONNX runtime fetch + session init).
  useEffect(() => {
    if (loading && !ready) NProgress.set(0.05 + progress * 0.9);
  }, [loading, progress, ready]);

  // Complete the bar once the model is ready, and clear it if the overlay
  // unmounts mid-load for any other reason.
  useEffect(() => {
    if (ready) NProgress.done();
  }, [ready]);
  useEffect(
    () => () => {
      NProgress.done();
    },
    [],
  );

  if (ready) return null;

  const percent = Math.round(progress * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 rounded-xl border bg-card text-card-foreground p-8 shadow-lg">
        <div className="space-y-2 text-center">
          <p>
            This prototype detects calibration charts and similar items in cultural heritage images.
            It uses a small, fine-tuned object detection model that runs directly in your web
            browser. Click below to start a one-time download of the model (~25MB).
          </p>
        </div>

        <div className="mt-6 text-center">
          {error ? (
            <>
              <p className="mb-3 text-sm text-destructive">Couldn’t load model: {error.message}</p>
              <Button onClick={onBegin}>Try again</Button>
            </>
          ) : loading ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              Downloading model… {percent}%
            </p>
          ) : (
            <Button size="lg" onClick={onBegin}>
              Ready to begin
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
