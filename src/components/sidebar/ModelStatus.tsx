import { CheckCircle2, Loader2 } from "lucide-react";

export default function ModelStatus({ loading, ready }: { loading: boolean; ready: boolean }) {
  if (loading) {
    return (
      <p className="text-xs text-muted-foreground inline-flex items-center gap-1">
        <Loader2 className="size-3 animate-spin" /> Loading model…
      </p>
    );
  }
  if (ready) {
    return (
      <p
        className="text-xs text-green-600 inline-flex items-center gap-1"
        title="Inference runs locally in your browser."
      >
        <CheckCircle2 className="size-3" /> Model ready
      </p>
    );
  }
  return <p className="text-xs text-muted-foreground">Model not loaded.</p>;
}
