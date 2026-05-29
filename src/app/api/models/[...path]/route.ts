import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextResponse } from "next/server";

// Serves model artifacts from a private R2 bucket. Model ONNX files are too
// large to commit to Git, so they live in R2; this route presigns a
// time-limited GET URL and 302-redirects the browser to it. transformers.js's
// fetch follows the redirect transparently, so the client never sees the R2
// credentials.
//
// The bucket needs a CORS policy allowing GET from the app's origin — the
// browser reads the redirected response body cross-origin. Configure it once
// in the Cloudflare dashboard (R2 → bucket → Settings → CORS Policy).

// Model keys the web app may request — mirrors DEFAULT_MODELS in
// detector-unified.ts and WEB_MODEL_KEYS in the training pipeline. Acts as an
// allowlist so this route can't be used to presign arbitrary bucket objects.
const ALLOWED_MODELS = new Set([
  // transformers>=5.9.0 (native rf_detr) exports — the keys the web app's
  // RF-DETR models point at (DEFAULT_MODELS in detector-unified.ts).
  "rfdetr-nano-hf",
  "rfdetr-small-hf",
  // Legacy raw rfdetr exports — no longer selected by the app, kept as backup.
  "rfdetr-nano",
  "rfdetr-small",
]);

// Presigned URL lifetime. Long enough to download a ~190 MB model on a slow
// connection without the signature expiring mid-transfer.
const PRESIGN_EXPIRES_IN = 60 * 60; // 1 hour

let cachedClient: S3Client | null = null;

function getClient(): S3Client {
  if (cachedClient) return cachedClient;

  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "R2 storage is not configured — set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID " +
        "and R2_SECRET_ACCESS_KEY (see apps/web/.env.example).",
    );
  }

  cachedClient = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return cachedClient;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const [modelKey, ...rest] = path;

  if (!modelKey || !ALLOWED_MODELS.has(modelKey)) {
    return NextResponse.json({ error: "Unknown model" }, { status: 404 });
  }
  // Reject path traversal — every remaining segment must be a plain name.
  if (rest.length === 0 || rest.some((seg) => seg === ".." || seg === "")) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  const key = `${modelKey}/${rest.join("/")}`;

  let url: string;
  try {
    url = await getSignedUrl(
      getClient(),
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET || "models",
        Key: key,
      }),
      { expiresIn: PRESIGN_EXPIRES_IN },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Presign failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.redirect(url, 302);
}
