"use client";

import { useCallback, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ManifestForm({
  onLoad,
  disabled,
}: {
  onLoad: (url: string) => void | Promise<void>;
  disabled: boolean;
}) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = url.trim();
      if (!trimmed || loading) return;
      setLoading(true);
      setError(null);
      try {
        await onLoad(trimmed);
        setUrl("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load manifest");
      } finally {
        setLoading(false);
      }
    },
    [url, loading, onLoad],
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Label htmlFor="manifest-url" className="text-xs">
        IIIF manifest URL
      </Label>
      <div className="flex gap-2">
        <Input
          id="manifest-url"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://…/manifest"
          disabled={disabled || loading}
          className="text-xs"
        />
        <Button type="submit" size="sm" disabled={disabled || loading || !url.trim()}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : "Load"}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive break-words">{error}</p>}
    </form>
  );
}
