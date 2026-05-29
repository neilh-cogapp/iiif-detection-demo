import { expect, test } from "@playwright/test";

/**
 * Structural checks: page loads, model buttons render, viewer route shows the
 * empty-state alert when no session is in localStorage. All run in seconds
 * with no ML and no overlay dismissal.
 */

const MODEL_BUTTONS = ["RF-DETR nano", "RF-DETR small"];

test("page loads with the welcome screen", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/chart/i);
  await expect(
    page.getByRole("heading", { name: "IIIF colour chart detection demo" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ready to begin" })
  ).toBeVisible();
});

// One test per model button so a missing/renamed button names itself in the
// failure output. The buttons render behind the welcome overlay — still
// asserted as present in the DOM, no interaction needed.
for (const label of MODEL_BUTTONS) {
  test(`model button present: ${label}`, async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: label, exact: true })
    ).toBeVisible();
  });
}

// The viewer route's empty-state path needs no model and no network — visiting
// /viewer with localStorage empty must render the "No viewer session" alert
// without throwing. Catches build-time issues (dynamic import path, SSR
// mistakes) in seconds.
test("viewer route renders no-session empty state", async ({ page }) => {
  await page.goto("/viewer");
  await expect(page.getByText(/No viewer session found/i)).toBeVisible();
  await expect(page.getByRole("link", { name: /Back to workbench/i })).toBeVisible();
});

// An invalid `?iiif-content=` token must fail gracefully with the error notice
// rather than throwing — fully offline, no manifest fetch.
test("viewer route rejects an invalid content state", async ({ page }) => {
  await page.goto("/viewer?iiif-content=not-a-valid-token");
  await expect(page.getByText(/Could not open the viewer/i)).toBeVisible();
  await expect(page.getByRole("link", { name: /Back to workbench/i })).toBeVisible();
});

// Pre-seed a synthetic viewer session in localStorage and confirm the page
// gets past the "no session" gate, renders the header chrome (manifest label,
// model badge, threshold slider) and mounts the OpenSeadragon viewer container.
// The synthetic image URLs don't resolve, but the page chrome + viewer mount
// rendering proves the OSD viewer wiring is intact.
test("viewer route renders the OSD viewer with a seeded session", async ({ page }) => {
  await page.addInitScript(() => {
    const session = {
      v: 1,
      manifestUrl: "https://example.test/manifest.json",
      manifest: {
        id: "https://example.test/manifest.json",
        label: "Smoke test manifest",
        version: 3,
        images: [
          {
            id: "img-1",
            label: "Plate 1",
            thumbnailUrl: null,
            imageServiceUrl: "https://example.test/iiif/img-1",
            width: 1000,
            height: 800,
            canvasId: "https://example.test/canvas/1",
          },
        ],
      },
      results: {
        "img-1": {
          detections: [
            {
              id: "d1",
              bbox: { x: 800, y: 600, width: 180, height: 180 },
              classId: 0,
              className: "calibration-target",
              confidence: 0.9,
            },
          ],
          cropSuggestion: {
            bbox: { x: 0, y: 0, width: 780, height: 580 },
            percentage: { x: 0, y: 0, width: 78, height: 72.5 },
            iiifRegion: "pct:0,0,78,72.5",
          },
          imageSize: { width: 1000, height: 800 },
          inferenceTime: 42,
        },
      },
      modelType: "rfdetr-nano",
      confidenceThreshold: 0.5,
      savedAt: Date.now(),
    };
    window.localStorage.setItem("cc-viewer-session", JSON.stringify(session));
  });

  await page.goto("/viewer");
  await expect(page.getByText("Smoke test manifest")).toBeVisible();
  await expect(page.getByText(/1 of 1 image analysed/i)).toBeVisible();
  await expect(page.getByText("rfdetr-nano")).toBeVisible();
  await expect(page.getByRole("link", { name: /Source manifest/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Share/i })).toBeVisible();
  await expect(page.getByTestId("osd-viewer")).toBeVisible();
  // The seeded image has a crop → derived manifest interleaves a cropped
  // canvas before the original, so the first canvas is the cropped one.
  await expect(page.getByText("Cropped", { exact: true })).toBeVisible();
});
