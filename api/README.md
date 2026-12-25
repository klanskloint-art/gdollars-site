# AVENUE GLOBAL — PONT Price API

Read-only API that opens public PONT product pages in Chromium and reads the visible size/price changes. It does not log in, place orders, or call undocumented private APIs.

## Deploy on Render
1. Create a new **Blueprint** from this GitHub repository.
2. Render reads `render.yaml` and builds `api/Dockerfile`.
3. Wait for the service health check at `/health`.
4. Set the resulting public service URL as `GD_PONT_API_BASE` in the AVENUE frontend configuration (the URL is assigned by Render after deployment).

## Endpoints
- `GET /health`
- `GET /api/products/{PONT_PRODUCT_ID}/variants`
- Add `?refresh=true` to bypass the 5-minute in-memory cache.

The response includes only variant prices for which at least two visible PONT price nodes changed to the same value after selecting a size. Unverified variants are returned separately and must not be sold using a guessed price.
