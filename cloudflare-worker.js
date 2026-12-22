// G&Dllars — Cloudflare Worker proxy for Poparce (poizon-api.com). Deployed as empty-hill-838d.klanskloint.workers.dev.
// Paste into Cloudflare → Workers & Pages → empty-hill-838d → Edit code → Deploy.
const APIS = ["https://poparce.ru/api/dewu", "https://poizon-api.com/api/dewu"];
const ALLOWED_PATHS = ["/searchProducts", "/productDetail", "/productsDetailSimple", "/getCategories"];

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "x-api-key, content-type, accept",
      "Access-Control-Expose-Headers": "x-upstream"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(request.url);
    const shihuo = /^\/shihuo\/(by-article|price)\/[^/]+$/.test(url.pathname);
    if (!shihuo && !ALLOWED_PATHS.includes(url.pathname)) {
      return new Response(JSON.stringify({ error: "path not allowed" }), { status: 404, headers: { ...cors, "content-type": "application/json" } });
    }
    const key = env.POPARCE_API_KEY || "";
    url.searchParams.delete("key");
    if (!key) return new Response(JSON.stringify({ error: "API secret is not configured" }), { status: 503, headers: { ...cors, "content-type": "application/json" } });
    if (shihuo) { url.searchParams.set("apiKey", key); url.searchParams.set("api_key", key); }
    const reqBody = request.method === "POST" ? await request.text() : undefined;
    const bases = shihuo ? ["https://poparce.ru/api"] : APIS;
    let last = null, lastBody = "", lastApi = "";
    for (const api of bases) {
      const res = await fetch(api + url.pathname + url.search, {
        method: request.method,
        headers: {
          "x-api-key": key,
          "x-service-api-key": key,
          "authorization": "Bearer " + key,
          "cookie": "accessToken=" + key,
          "accept": "application/json",
          "content-type": request.headers.get("content-type") || "application/json",
          "user-agent": "Mozilla/5.0 (G&Dllars shop)"
        },
        body: reqBody
      });
      last = res; lastBody = await res.text(); lastApi = api;
      if (res.status !== 403 && res.status !== 404 && res.status < 500) break;
    }
    return new Response(lastBody, {
      status: last.status,
      headers: { ...cors, "x-upstream": lastApi, "content-type": last.headers.get("content-type") || "application/json", "cache-control": "public, max-age=600" }
    });
  }
};
