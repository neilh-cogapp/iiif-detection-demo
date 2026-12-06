import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import { buildDerivedView, type CanvasAnalysis } from "../src/lib/iiif-derived-manifest";

/**
 * IIIF Presentation API validator round-trip — uses the *offline* validator
 * (https://github.com/IIIF/presentation-validator) installed locally with `uv`.
 *
 * Two-step coverage:
 *  1. The source cookbook manifest validates as IIIF Presentation 3.
 *  2. The *derived* manifest produced by `buildDerivedView` (clone-and-layer
 *     with tagging annotations + best-crop highlight, each carrying
 *     `generator` and a structured-JSON body) also validates as v3 — so the
 *     `xywh=percent:` targets, body array, and provenance fields don't break
 *     the schema.
 *
 * Plus structural assertions that ensure downstream tools can pick out our
 * annotations cleanly (filter by `generator.id`, read class/confidence/bbox
 * from the `purpose: "describing"` body without parsing display text).
 *
 * Env: set `IIIF_VALIDATOR_DIR` to override the path to the validator repo;
 * defaults to a sibling working-copy. Tests skip cleanly if it's not present.
 */

const VALIDATOR_DIR = process.env.IIIF_VALIDATOR_DIR ?? "/Users/neilh/w/presentation-validator";

// Cookbook recipe 0001 — Minimum Viable Manifest, a canonical valid v3 source.
const COOKBOOK_MANIFEST = "https://iiif.io/api/cookbook/recipe/0001-mvm-image/manifest.json";

interface ValidatorResult {
  okay: 0 | 1;
  warnings: string[];
  error: string;
  errorList: unknown[];
  url?: string;
}

const execFileP = promisify(execFile);

async function runValidator(source: string): Promise<ValidatorResult> {
  // `uv run` resolves the validator's own deps from VALIDATOR_DIR. We pass
  // --version 3.0 explicitly — the CLI's auto-detect is reliable, but pinning
  // makes a failure point straight at v3-spec drift rather than a guessing bug.
  const { stdout } = await execFileP(
    "uv",
    ["run", "iiif-validator", "validate", "--version", "3.0", source],
    { cwd: VALIDATOR_DIR, maxBuffer: 4 * 1024 * 1024 },
  );
  return JSON.parse(stdout) as ValidatorResult;
}

async function validatorAvailable(): Promise<boolean> {
  try {
    await execFileP("uv", ["run", "iiif-validator", "--help"], { cwd: VALIDATOR_DIR });
    return true;
  } catch {
    return false;
  }
}

/** Write a manifest object to a fresh temp dir as `manifest.json` for the CLI. */
async function writeManifestTmp(
  manifest: unknown,
): Promise<{ file: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(tmpdir(), "iiif-derived-"));
  const file = path.join(dir, "manifest.json");
  await writeFile(file, JSON.stringify(manifest, null, 2), "utf8");
  return { file, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test.describe("IIIF v3 validator round-trip", () => {
  test.beforeAll(async () => {
    if (await validatorAvailable()) return;

    // Warn loudly but don't fail — the validator is a local dev tool, not a
    // hard build requirement. CI without it will see "skipped" + this banner.
    const banner =
      "\n" +
      "──────────────────────────────────────────────────────────────────\n" +
      `  WARN: Offline IIIF validator not found at ${VALIDATOR_DIR}.\n` +
      "  Skipping validator round-trip tests.\n" +
      "  Install: https://github.com/IIIF/presentation-validator\n" +
      "  Override path with IIIF_VALIDATOR_DIR=/path/to/presentation-validator\n" +
      "──────────────────────────────────────────────────────────────────\n";
    process.stderr.write(banner);
    test.skip(true, "Offline IIIF validator not available — see stderr above.");
  });

  test("source cookbook manifest validates as IIIF v3", async () => {
    const result = await runValidator(COOKBOOK_MANIFEST);
    expect(result, JSON.stringify(result)).toMatchObject({ okay: 1 });
  });

  test("derived manifest validates as IIIF v3", async () => {
    const sourceResp = await fetch(COOKBOOK_MANIFEST);
    expect(sourceResp.ok).toBe(true);
    const source = await sourceResp.json();
    const canvasId: string = source.items[0].id;

    const perCanvas = new Map<string, CanvasAnalysis>([
      [
        canvasId,
        {
          cropRegion: { x: 100, y: 100, width: 200, height: 200 },
          detections: [
            {
              id: "d0",
              rect: { x: 50, y: 50, width: 80, height: 80 },
              label: "calibration-target 87%",
              className: "calibration-target",
              confidence: 0.87,
            },
          ],
          imageServiceUrl:
            "https://iiif.io/api/image/3.0/example/reference/918ecd18c2592080851777620de9bcb5-gottingen",
        },
      ],
    ]);

    const derived = buildDerivedView({
      source,
      perCanvas,
      generator: {
        id: "https://github.com/cogapp/color-chart-detect",
        name: "color-chart-detect (test)",
      },
    }).manifest;

    const { file, cleanup } = await writeManifestTmp(derived);
    try {
      const result = await runValidator(file);
      expect(result, JSON.stringify(result, null, 2)).toMatchObject({ okay: 1 });
    } finally {
      await cleanup();
    }
  });

  test("derived manifest preserves source ids and exposes structured detection data", async () => {
    const sourceResp = await fetch(COOKBOOK_MANIFEST);
    const source = await sourceResp.json();
    const canvasId: string = source.items[0].id;

    const perCanvas = new Map<string, CanvasAnalysis>([
      [
        canvasId,
        {
          cropRegion: { x: 100, y: 100, width: 200, height: 200 },
          detections: [
            {
              id: "d0",
              rect: { x: 50, y: 50, width: 80, height: 80 },
              label: "calibration-target 87%",
              className: "calibration-target",
              confidence: 0.87,
            },
          ],
          imageServiceUrl:
            "https://iiif.io/api/image/3.0/example/reference/918ecd18c2592080851777620de9bcb5-gottingen",
        },
      ],
    ]);

    const derived = buildDerivedView({
      source,
      perCanvas,
      generator: {
        id: "https://github.com/cogapp/color-chart-detect",
        name: "color-chart-detect (test)",
      },
    }).manifest as unknown as {
      id: string;
      thumbnail?: Array<{
        id: string;
        type: string;
        format: string;
        width: number;
        height: number;
      }>;
      items: Array<{
        id: string;
        thumbnail?: Array<{
          id: string;
          type: string;
          format: string;
          width: number;
          height: number;
        }>;
        annotations?: Array<{
          type: string;
          items: Array<{
            motivation: string[];
            generator?: { id: string; type: string; name: string };
            body: unknown;
            target: {
              type: string;
              source: { id: string; type: string };
              selector: { type: string; value: string };
            };
          }>;
        }>;
      }>;
    };

    expect(derived.id).toBe(source.id);
    expect(derived.items[0].id).toBe(canvasId);

    // Canvas thumbnail uses the suggested-crop Image API URL with `pct:`
    // region (Image API form, not Media Fragments `percent:`).
    const canvasThumb = derived.items[0].thumbnail?.[0];
    expect(canvasThumb).toBeDefined();
    expect(canvasThumb!.type).toBe("Image");
    expect(canvasThumb!.format).toBe("image/jpeg");
    expect(canvasThumb!.id).toMatch(/\/pct:[\d.,]+\/\d+,\/0\/default\.jpg$/);

    // Manifest-level thumbnail reuses the first canvas's crop thumbnail.
    expect(derived.thumbnail?.[0]?.id).toBe(canvasThumb!.id);

    const pages = derived.items[0].annotations ?? [];
    const page = pages[pages.length - 1];
    expect(page.type).toBe("AnnotationPage");
    expect(page.items.length).toBe(2);

    // Motivation is an array (Clover's documented shape), not a string.
    const det = page.items.find((a) => a.motivation.includes("tagging"))!;
    expect(det.generator?.id).toBe("https://github.com/cogapp/color-chart-detect");

    // Target is a SpecificResource with canvas source + FragmentSelector.
    // Pixel xywh — Clover substitutes this value verbatim into IIIF Image API
    // region requests when fetching annotation thumbnails. Percent form would
    // produce a broken `percent:` Image API URL.
    expect(det.target.type).toBe("SpecificResource");
    expect(det.target.source.id).toBe(canvasId);
    expect(det.target.source.type).toBe("Canvas");
    expect(det.target.selector.type).toBe("FragmentSelector");
    expect(det.target.selector.value).toMatch(/^xywh=\d+,\d+,\d+,\d+$/);

    const bodies = det.body as Array<{ purpose?: string; value: string; format?: string }>;
    expect(bodies.length).toBe(2);
    const structured = bodies.find((b) => b.purpose === "describing")!;
    expect(structured.format).toBe("application/json");
    const parsed = JSON.parse(structured.value);
    expect(parsed).toMatchObject({
      kind: "detection",
      className: "calibration-target",
      confidence: 0.87,
      bboxPixel: { x: 50, y: 50, width: 80, height: 80 },
    });
  });
});
