/**
 * IIIF Manifest Parser
 *
 * Uses @iiif/parser for v2→v3 upgrade and @iiif/presentation-3 for types.
 * After upgrade(), only IIIF Presentation v3 structure needs to be handled.
 */

import { upgrade } from "@iiif/parser/upgrader";
import type {
  Manifest,
  Canvas,
  AnnotationPage,
  Annotation,
  ContentResource,
} from "@iiif/presentation-3";

export interface IIIFImage {
  id: string;
  label: string;
  thumbnailUrl: string | null;
  imageServiceUrl: string;
  width: number;
  height: number;
  canvasId: string;
}

export interface IIIFManifest {
  id: string;
  label: string;
  images: IIIFImage[];
  version: 2 | 3;
  /**
   * Upgraded v3 manifest, kept verbatim. The viewer clones this and appends
   * annotation pages per canvas — that way per-canvas metadata, ranges,
   * behaviours, multiple painting bodies, etc. round-trip into the derived
   * manifest without our code having to enumerate every IIIF field.
   *
   * IIIF Cookbook recipe 0021 (tagging) is the canonical pattern for this:
   * keep the original canvas intact, add an `annotations` page to it.
   */
  raw: Manifest;
}

/**
 * Parse a IIIF manifest and extract image information.
 *
 * Fetches via the server-side proxy (/api/manifest) so that institutions
 * without CORS headers, or those that reject browser User-Agent strings in
 * preflight responses, work correctly in all browsers.
 *
 * Supports IIIF Presentation API v2 and v3. v2 manifests are upgraded to v3
 * before parsing so only one code path is needed.
 */
export async function parseManifest(url: string): Promise<IIIFManifest> {
  const proxyUrl = `/api/manifest?url=${encodeURIComponent(url)}`;
  const response = await fetch(proxyUrl);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(
      `Failed to fetch manifest: HTTP ${response.status} ${response.statusText}` +
        (text ? ` — ${text.slice(0, 500)}` : ""),
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    const contentType = response.headers.get("content-type") ?? "unknown";
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to parse manifest as JSON: HTTP ${response.status} ${response.statusText}` +
        ` (content-type: ${contentType}, ${text.length} bytes) — ${reason}` +
        (text ? ` — body: ${text.slice(0, 500)}` : ""),
    );
  }

  const isV2 = detectV2(raw);
  // upgrade() normalises v2 → v3: @id → id, sc:painting → painting, etc.
  const manifest = (isV2 ? upgrade(raw as Record<string, unknown>) : raw) as Manifest;

  const images: IIIFImage[] = [];
  for (const canvas of (manifest.items ?? []) as Canvas[]) {
    extractCanvasImages(canvas, images);
  }

  if (images.length === 0) {
    throw new Error("No images found in manifest");
  }

  return {
    id: manifest.id || url,
    label: labelToString(manifest.label) || "Untitled Manifest",
    images,
    version: isV2 ? 2 : 3,
    raw: manifest,
  };
}

function detectV2(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null) return false;
  const m = raw as Record<string, unknown>;
  const ctx = m["@context"];
  if (typeof ctx === "string") return ctx.includes("presentation/2");
  if (Array.isArray(ctx))
    return ctx.some((c) => typeof c === "string" && c.includes("presentation/2"));
  // Fallback: v2 uses @id instead of id
  return "@id" in m && !("id" in m);
}

type ImageBody = ContentResource & {
  service?: unknown;
  width?: number;
  height?: number;
};

function extractCanvasImages(canvas: Canvas, images: IIIFImage[]): void {
  const canvasWidth = (canvas.width as number) ?? 0;
  const canvasHeight = (canvas.height as number) ?? 0;
  const canvasLabel = labelToString(canvas.label);

  for (const page of (canvas.items ?? []) as AnnotationPage[]) {
    for (const annotation of (page.items ?? []) as Annotation[]) {
      // Accept "painting", "sc:painting", and "sc.painting" — the v2→v3
      // upgrader doesn't always strip the legacy `sc:` prefix.
      const motivation = (annotation.motivation as string | undefined)?.toLowerCase();
      if (!motivation?.endsWith("painting")) continue;

      const raw = annotation.body as unknown;
      const bodies: ImageBody[] = Array.isArray(raw)
        ? (raw as ImageBody[])
        : raw
          ? [raw as ImageBody]
          : [];

      for (const body of bodies) {
        const b = body as ImageBody;
        if ((b as { type?: string }).type !== "Image") continue;

        const serviceUrl = extractServiceUrl(b.service) ?? serviceFromInfoJson(b.id ?? "");
        if (!serviceUrl) continue;

        images.push({
          id: b.id ?? "",
          label: canvasLabel || `Image ${images.length + 1}`,
          thumbnailUrl: getThumbnailUrl(serviceUrl, 200),
          imageServiceUrl: serviceUrl,
          width: b.width ?? canvasWidth,
          height: b.height ?? canvasHeight,
          canvasId: canvas.id,
        });
      }
    }
  }
}

function extractServiceUrl(service: unknown): string | null {
  if (!service) return null;
  const services = Array.isArray(service) ? service : [service];

  for (const svc of services) {
    if (typeof svc !== "object" || svc === null) continue;
    const s = svc as Record<string, unknown>;
    const id = (s.id as string) || (s["@id"] as string);
    if (!id) continue;

    // Prefer explicitly typed image services
    const type = (s.type as string) || (s["@type"] as string);
    if (type?.toLowerCase().includes("imageservice")) return id;

    // Fall back to profile-based detection
    const profile = Array.isArray(s.profile) ? s.profile[0] : s.profile;
    if (typeof profile === "string" && profile.includes("iiif.io/api/image")) return id;
  }

  return null;
}

/** Some servers put info.json as body.id rather than the service root URL. */
function serviceFromInfoJson(id: string): string | null {
  return id.endsWith("/info.json") ? id.slice(0, -"/info.json".length) : null;
}

/** Extract a display string from a IIIF v3 LanguageMap / v2 label. */
function labelToString(label: unknown): string {
  if (!label) return "";
  if (typeof label === "string") return label;
  if (typeof label === "object") {
    const map = label as Record<string, string[]>;
    for (const lang of ["en", "none", Object.keys(map)[0]]) {
      if (map[lang]?.[0]) return map[lang][0];
    }
  }
  return "";
}

function getThumbnailUrl(serviceUrl: string, size: number): string {
  const base = serviceUrl.endsWith("/") ? serviceUrl.slice(0, -1) : serviceUrl;
  return `${base}/full/!${size},${size}/0/default.jpg`;
}

/**
 * Get a full-size image URL from a IIIF Image Service.
 */
export function getFullImageUrl(serviceUrl: string, maxSize = 1000): string {
  const base = serviceUrl.endsWith("/") ? serviceUrl.slice(0, -1) : serviceUrl;
  return `${base}/full/!${maxSize},${maxSize}/0/default.jpg`;
}

/**
 * Load an image from a URL and return an HTMLImageElement.
 */
export async function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}
