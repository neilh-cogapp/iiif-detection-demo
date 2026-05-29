// One-off: apply a CORS policy to the R2 bucket so the browser can fetch model
// files via the presigned-redirect /api/models/ route. Without this, the
// cross-origin fetch is blocked and transformers.js silently falls back to
// huggingface.co (yielding a misleading "Unauthorized" error).
//
// Reuses the S3 credentials from .env.local (R2 supports the S3 CORS API).
// Run from the web app dir:  node --env-file=.env.local scripts/set-r2-cors.mjs
import { PutBucketCorsCommand, GetBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET = "models" } = process.env;

if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
  throw new Error("Missing R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY");
}

const client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

await client.send(
  new PutBucketCorsCommand({
    Bucket: R2_BUCKET,
    CORSConfiguration: {
      CORSRules: [
        {
          AllowedOrigins: ["*"],
          AllowedMethods: ["GET", "HEAD"],
          AllowedHeaders: ["*"],
          ExposeHeaders: ["Content-Length", "Content-Range", "ETag"],
          MaxAgeSeconds: 3600,
        },
      ],
    },
  }),
);

const { CORSRules } = await client.send(new GetBucketCorsCommand({ Bucket: R2_BUCKET }));
console.log("CORS policy now on bucket", R2_BUCKET, JSON.stringify(CORSRules, null, 2));
