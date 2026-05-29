"use client";

/**
 * `/viewer` — reviews detection results in an embedded Clover IIIF viewer.
 *
 * The viewer renders a *derived* v3 manifest built from the workbench session
 * (localStorage handoff): each canvas is the original image with inline
 * detection + best-crop annotations drawn as overlays. See
 * `lib/iiif-derived-manifest.ts`.
 */
import { Suspense, useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { loadViewerSession, type ViewerSession } from "@/lib/viewer-session";
import { ResolvedViewer } from "@/components/viewer/ResolvedViewer";

type Mode =
  | { kind: "loading" }
  | { kind: "no-session" }
  | { kind: "session"; session: ViewerSession };

export default function ViewerPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Loading…
        </main>
      }
    >
      <ViewerInner />
    </Suspense>
  );
}

function ViewerInner() {
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [threshold, setThreshold] = useState(0.5);

  useEffect(() => {
    const session = loadViewerSession();
    if (!session) {
      queueMicrotask(() => {
        setMode({ kind: "no-session" });
      });
      return;
    }
    queueMicrotask(() => {
      setThreshold(session.confidenceThreshold);
      setMode({ kind: "session", session });
    });
  }, []);

  if (mode.kind === "loading") {
    return (
      <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading…
      </main>
    );
  }

  if (mode.kind === "no-session") {
    return (
      <CenteredNotice>
        <Alert variant="destructive" className="max-w-lg">
          <AlertTitle>No viewer session found</AlertTitle>
          <AlertDescription>
            Open the workbench, load a IIIF manifest, run detection on at least
            one image, then click <strong>Open in viewer</strong>.
          </AlertDescription>
        </Alert>
      </CenteredNotice>
    );
  }

  return <ResolvedViewer mode={mode} threshold={threshold} />;
}

function CenteredNotice({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 gap-4">
      {children}
    </main>
  );
}
