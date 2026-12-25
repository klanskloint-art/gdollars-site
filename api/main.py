import asyncio
import os
import re
import time
from typing import Any
from collections import Counter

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
    """Read visible, non-struck UZS price nodes with stable DOM paths."""
    return await page.evaluate("""() => {
      const priceRe = /^\\s*(?:от\\s*)?[\\d\\s.,]+\\s*(?:сум|UZS)\\s*$/i;
      const pathFor = (e) => {
        const path = [];
        let node = e;
        for (let depth = 0; node && depth < 7; depth++, node = node.parentElement) {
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
          let node = e, struck = !!e.closest('s,del');
          while (node && !struck) {
            if (getComputedStyle(node).textDecorationLine.includes('line-through')) struck = true;
            node = node.parentElement;
          }
          return {
            text: e.innerText.trim(),
            path: pathFor(e),
            struck,
            visible: r.width > 0 && r.height > 0
          };
        })
        .filter(x => x.visible && !x.struck);
    }""")

async def control_state(el):
    return await el.evaluate("""e => ({
      ariaPressed: e.getAttribute('aria-pressed') || '',
      ariaSelected: e.getAttribute('aria-selected') || '',
      ariaChecked: e.getAttribute('aria-checked') || '',
      dataState: e.getAttribute('data-state') || '',
      dataSelected: e.getAttribute('data-selected') || '',
      className: typeof e.className === 'string' ? e.className : '',
      style: e.getAttribute('style') || ''
    })""")

def selected_state(state: dict[str, str]) -> bool:
    if any(str(state.get(k, "")).lower() in {"true", "selected", "checked", "active", "on"}
           for k in ("ariaPressed", "ariaSelected", "ariaChecked", "dataState", "dataSelected")):
        return True
    return bool(re.search(r"(?:^|[\\s_-])(active|selected|checked|is-active|is-selected)(?:$|[\\s_-])",
                          str(state.get("className", "")).lower()))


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
        "sizes": [],
        "variants": [],
        "unverified": [],
        "complete": False,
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
        page = await browser.new_page(viewport={"width": 1440, "height": 1600})
        page.set_default_timeout(7000)
        await page.route("**/*", block_heavy_assets)
        try:
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(5000)
            result["title"] = await page.title()

            controls = page.locator("button,[role=button],label,[data-size],option")
            seen: set[str] = set()
            size_order: list[str] = []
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
                    if not SIZE_RE.fullmatch(label) or label in seen:
                        continue

                    seen.add(label)
                    size_order.append(label)
                    before_state = await control_state(el)
                    before = await snapshot_prices(page)

                    await el.click(timeout=5000)
                    await page.wait_for_timeout(2200)
                    stable_a = await snapshot_prices(page)
                    await page.wait_for_timeout(1000)
                    stable_b = await snapshot_prices(page)
                    if stable_a != stable_b:
                        await page.wait_for_timeout(1800)
                        stable_b = await snapshot_prices(page)
                    after_state = await control_state(el)

                    old_nodes = {x["path"]: x for x in before}
                    new_nodes = {x["path"]: x for x in stable_b}
                    changed = [
                        {"path": path, "before": old_nodes[path]["text"], "after": new_nodes[path]["text"]}
                        for path in old_nodes.keys() & new_nodes.keys()
                        if old_nodes[path]["text"] != new_nodes[path]["text"]
                    ]
                    state_changed = before_state != after_state
                    selection_confirmed = selected_state(after_state) or state_changed or bool(changed)

                    values = [amount(x["text"]) for x in stable_b if amount(x["text"]) and amount(x["text"]) > 0]
                    counts = Counter(values)
                    price = None
                    if counts:
                        most_common = counts.most_common()
                        if len(most_common) == 1 or most_common[0][1] > most_common[1][1]:
                            price = most_common[0][0]
                        elif changed:
                            changed_values = [amount(x["after"]) for x in changed if amount(x["after"])]
                            changed_counts = Counter(changed_values)
                            if changed_counts:
                                changed_common = changed_counts.most_common()
                                if len(changed_common) == 1 or changed_common[0][1] > changed_common[1][1]:
                                    price = changed_common[0][0]

                    if price and selection_confirmed and stable_a == stable_b:
                        result["variants"].append({
                            "size": label,
                            "price": price,
                            "currency": "UZS",
                            "verified": True,
                            "price_text": next((x["text"] for x in stable_b if amount(x["text"]) == price), str(price)),
                            "selected_confirmed": True,
                            "changed_price_nodes": len(changed),
                        })
                    else:
                        result["unverified"].append({
                            "size": label,
                            "reason": "PONT did not provide a stable, size-confirmed price",
                            "selected_confirmed": selection_confirmed,
                            "visible_price_nodes": len(stable_b),
                            "changed_price_nodes": len(changed),
                        })
                except Exception as exc:
                    result["unverified"].append({"size": label, "reason": type(exc).__name__})

            result["sizes"] = size_order
            verified_sizes = {str(v["size"]) for v in result["variants"]}
            result["complete"] = bool(size_order) and len(verified_sizes) == len(size_order)
            result["summary"] = {
                "size_controls": len(size_order),
                "verified": len(result["variants"]),
                "unverified": len(result["unverified"]),
                "complete": result["complete"],
            }
            print("PONT_VARIANT_CHECK", product_id, result["summary"])
            if not size_order:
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
        if data["complete"]:
            _cache[product_id] = (time.time(), data)
        return {**data, "cached": False}
