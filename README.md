# Web App

Next.js 16 app for Color Chart Detector. All ML inference runs in the browser
on ONNX Runtime Web — images never leave the device.

## Development

```bash
pnpm install          # from the repo root
pnpm dev              # http://localhost:3000 (uses --webpack)
pnpm build            # production build
pnpm lint             # ESLint
pnpm test:e2e         # Playwright e2e suite
```

## Configuration

All environment variables are optional. Copy the example and edit if needed:

```bash
cp .env.example .env.local
```

| Variable                 | Purpose                                          |
|--------------------------|--------------------------------------------------|
| `NEXT_PUBLIC_MODEL_TYPE` | Startup default model (switchable live in the UI) |
| `NEXT_PUBLIC_DEBUG_LOG`  | Set to `1` to POST detections to `/api/debug-log` |

`NEXT_PUBLIC_*` values are inlined at build time — rebuild after changing them.

## Architecture

See [`docs/web-app.md`](../../docs/web-app.md) for the detection engine, IIIF
support, hooks, and persistence layers. Repo-wide guidance lives in the
[root README](../../README.md) and [`CLAUDE.md`](../../CLAUDE.md).
