# IIIF colour chart detection demo

Finds colour charts in IIIF images and suggests a crop that removes them. Detection runs in the browser with RF-DETR models, so images never leave the user's machine.

## Run it

```bash
pnpm install
cp .env.example .env.local   # then fill in the R2 values
pnpm dev                     # http://localhost:3000
```

Other scripts: `pnpm build`, `pnpm lint` (oxlint), `pnpm format` (oxfmt), `pnpm test:e2e`.

## Models

The app loads model weights through `/api/models`, which redirects to a private Cloudflare R2 bucket. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` in `.env.local`. The weights aren't in this repo.

See `.env.example` for the other optional settings.
