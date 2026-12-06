import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Per-model detection checks — one independent test per model so each gives a
 * discrete pass/fail signal. Each runs real in-browser inference: it downloads
 * the model, loads it, runs detection on a fixture, and asserts an output.
 *
 * fixtures/chart.jpg is a coco-v8 test image containing one colour chart, so a
 * correctly wired model must report at least one detection.
 *
 * Slower than the UI suite (model download + WASM inference), but a healthy
 * model still loads and runs well within the config timeout — target one with
 * `-g "RF-DETR n"` for a quick single check.
 */

const FIXTURE = path.join(__dirname, "fixtures", "chart.jpg");

// button label -> the inference engine it exercises (named in the test title
// so a failure points straight at the engine that broke).
const MODELS = [
  { button: "RF-DETR nano", engine: "transformers.js AutoModel" },
  { button: "RF-DETR small", engine: "transformers.js AutoModel" },
];

// Loading a IIIF manifest must kick off detection on its own — no "Run on
// all" click. Uses the default model and the first example manifest.
test("auto-runs detection when a manifest loads", async ({ page }) => {
  test.setTimeout(180_000);
  const LOAD_TIMEOUT = 90_000;

  await page.goto("/");
  await page.getByRole("button", { name: "Ready to begin" }).click();
  await expect(page.getByText("Model ready")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });

  // Load an example manifest — and deliberately do NOT click "Run on all".
  await page.getByRole("button", { name: /Holy Family/ }).click();

  // Detection should start and finish unprompted: the result view reports a
  // count for the auto-selected first image ("{n} detection(s) · {ms}ms").
  const found = page.getByText(/\d+ detections? · \d+ms/);
  const detectionError = page.getByText("Detection error");
  await expect(found.or(detectionError)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(
    detectionError,
    "auto-start inference threw a detection error",
  ).toBeHidden();
});

for (const { button, engine } of MODELS) {
  // Pending a fixture image we have the rights to publish.
  test.fixme(`${button} detects a colour chart [${engine}]`, async ({ page }) => {
    // Two cold model loads (default + the one under test) plus inference can
    // legitimately take a couple of minutes — the global 45s timeout is for
    // the fast UI suite, so override it here. A *thrown* error still surfaces
    // fast: detection races the result against the "Detection error" alert.
    test.setTimeout(180_000);
    const LOAD_TIMEOUT = 90_000;

    await page.goto("/");
    // The welcome overlay defers model loading until "Ready to begin" is
    // clicked — nothing downloads before that.
    await page.getByRole("button", { name: "Ready to begin" }).click();
    // Default model load — confirms the app is interactive.
    await expect(page.getByText("Model ready")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });

    // Select the model under test; switching resets readiness.
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByText("Model ready")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });

    await page.setInputFiles('input[type="file"]', FIXTURE);

    // Race the success text against the error alert — whichever appears first.
    // This fails fast on a thrown error instead of waiting out the timeout.
    const found = page.getByText(/\d+ detections? · \d+ms/);
    const detectionError = page.getByText("Detection error");
    await expect(found.or(detectionError)).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(
      detectionError,
      `${button} inference threw a detection error`
    ).toBeHidden();

    // "{N} detection(s) · {ms}ms" — N is the count the model reported.
    const count = Number(
      (await found.textContent())?.match(/(\d+) detections? ·/)?.[1] ?? "0"
    );
    expect(
      count,
      `${button} should detect at least one chart in the fixture`
    ).toBeGreaterThan(0);
  });
}
