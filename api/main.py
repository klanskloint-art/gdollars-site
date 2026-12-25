import asyncio
import os
import re
import time
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from playwright.async_api import async_playwright

app = FastAPI(title="AVENUE GLOBAL PONT Price API", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)

_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_lock = asyncio.Lock()
TTL = int(os.getenv("CACHE_TTL_SECONDS", "300"))
PONT_BASE = "https://pont.uz/product/"
SIZE_RE = re.compile(
    r"^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$",
    re.I,
)


def amount(text: str) -> int | None:
    digits = re.sub(r"[^0-9]", "", text or "")
    return int(digits) if digits else None


async def snapshot_prices(page):
    """Read visible UZS price nodes together with stable DOM paths."""
    return await page.evaluate("""() => {
      const priceRe = /^\\s*[\\d\\s.,  ]+\\s*(?:сум|UZS)\\s*$/i;
      const pathFor = (e) => {
        const path = [];
        let node = e;
        for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
          let nth = 1;
          let prev = node;
          while ((prev = prev.previousElementSibling)) {
            if (prev.tagName === node.tagName) nth++;
          }
          path.unshift(node.tagName.toLowerCase() + ':nth-of-type(' + nth + ')');
        }
        return path.join(' > ');
      };
      return [...document.querySelectorAll('body *')]
        .filter(e => e.children.length === 0 && e.innerText && priceRe.test(e.innerText.trim()))
        .map(e => {
          const r = e.getBoundingClientRect();
          return {
            text: e.innerText.trim(),
            path: pathFor(e),
            x: Math.round(r.x), y: Math.round(r.y),
            w: Math.round(r.width), h: Math.round(r.height),
            visible: r.width > 0 && r.height > 0
          };
        })
        .filter(x => x.visible);
    }""")


async def block_heavy_assets(route):
    if route.request.resource_type in {"image", "media", "font"}:
        await route.abort()
    else:
        await route.continue_()


async def scrape_product(product_id: str):
    url = PONT_BASE + product_id
    result = {
        "source": "PONT",
        "product_id": product_id,
        "source_url": url,
        "currency": "UZS",
        "variants": [],
        "unverified": [],
        "updated_at": int(time.time()),
    }

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=[
                "--disable-dev-shm-usage",
                "--disable-background-networking",
                "--disable-extensions",
                "--disable-gpu",
            ]
        )
        page = await browser.new_page(viewport={"width": 1440, "height": 1100})
        page.set_default_timeout(6000)
        await page.route("**/*", block_heavy_assets)
        try:
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(5000)
            result["title"] = await page.title()

            controls = page.locator("button,[role=button],label,[data-size],option")
            seen: set[str] = set()
            control_count = min(await controls.count(), 500)

            for i in range(control_count):
                label = "?"
                try:
                    el = controls.nth(i)
                    if not await el.is_visible() or not await el.is_enabled():
                        continue
                    label = (await el.inner_text()).strip()
                    if not label:
                        label = (
                            await el.get_attribute("aria-label")
                            or await el.get_attribute("data-size")
                            or await el.get_attribute("value")
                            or ""
                        ).strip()
                    label = re.sub(r"\s+", " ", label).replace(",", ".")
                    if not SIZE_RE.fullmatch(label):
                        continue
                    if label in seen:
                        continue
                    seen.add(label)

                    before = await snapshot_prices(page)
                    await el.click(timeout=5000)
                    await page.wait_for_timeout(2500)
                    stable_a = await snapshot_prices(page)
                    await page.wait_for_timeout(1200)
                    stable_b = await snapshot_prices(page)
                    if stable_a != stable_b:
                        await page.wait_for_timeout(1800)
                    after = await snapshot_prices(page)

                    old_nodes = {x["path"]: x for x in before}
                    new_nodes = {x["path"]: x for x in after}
                    changed = [
                        {
                            "path": path,
                            "before": old_nodes[path]["text"],
                            "after": new_nodes[path]["text"],
                        }
                        for path in old_nodes.keys() & new_nodes.keys()
                        if old_nodes[path]["text"] != new_nodes[path]["text"]
                    ]
                    pairs = {(x["before"], x["after"]) for x in changed}

                    # Accept only the same price change repeated in at least two
                    # visible PONT price nodes after selecting this exact size.
                    if len(changed) >= 2 and len(pairs) == 1:
                        before_text, price_text = next(iter(pairs))
                        price = amount(price_text)
                        if price and price > 0:
                            result["variants"].append(
                                {
                                    "size": label,
                                    "price": price,
                                    "currency": "UZS",
                                    "verified": True,
                                    "price_text": price_text,
                                    "before_price_text": before_text,
                                    "changed_nodes": len(changed),
                                    "evidence": "multiple synchronized PONT price nodes changed after selecting this size",
                                }
                            )
                            continue

                    result["unverified"].append(
                        {
                            "size": label,
                            "reason": "PONT did not show two synchronized price updates for this size",
                            "changed_price_nodes": changed,
                        }
                    )
                except Exception as exc:
                    result["unverified"].append(
                        {"size": label, "reason": type(exc).__name__}
                    )

            result["summary"] = {
                "size_controls": len(seen),
                "verified": len(result["variants"]),
                "unverified": len(result["unverified"]),
            }
            if not seen:
                raise HTTPException(
                    status_code=502,
                    detail="No public size controls detected on the PONT product page",
                )
            return result
        finally:
            await browser.close()


@app.get("/")
async def root():
    return {"service": "avenue-pont-price-api", "status": "ok"}


@app.get("/health")
async def health():
    return {"status": "ok", "service": "avenue-pont-price-api"}


@app.get("/api/products/{product_id}/variants")
async def variants(product_id: str, refresh: bool = False):
    if not re.fullmatch(r"\d{4,12}", product_id):
        raise HTTPException(400, "Invalid PONT product id")

    async with _lock:
        cached = _cache.get(product_id)
        if cached and not refresh and time.time() - cached[0] < TTL:
            return {**cached[1], "cached": True}

        data = await scrape_product(product_id)
        # Do not cache a completely unverified response: a later request may
        # succeed after a temporary PONT page or network issue.
        if data["variants"]:
            _cache[product_id] = (time.time(), data)
        return {**data, "cached": False}
