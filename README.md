# In-browser colour chart detection demo

## Development

```bash
pnpm install          # from the repo root
pnpm dev              # http://localhost:3000 (uses --webpack)
pnpm build            # production build
pnpm lint             # ESLint
pnpm test:e2e         # Playwright e2e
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
