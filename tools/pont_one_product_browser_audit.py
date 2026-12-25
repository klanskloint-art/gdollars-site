#!/usr/bin/env python3
"""Read-only browser audit of one public PONT product's size-dependent prices.

This test does not modify data/feed.js and does not infer a size price from the
card's headline price. It records visible price changes and public network
responses after selecting each visible size.
"""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

URL = os.getenv("PONT_TEST_URL", "https://pont.uz/product/1237506")
OUT = Path(os.getenv("PONT_TEST_OUT", "pont_one_product_browser_audit.json"))
PRICE_RE = re.compile(r"(?:\d[\d\s.,]{3,})\s*(?:сум|UZS)?", re.I)

def visible_prices(text):
    vals = []
    for m in PRICE_RE.finditer(text or ""):
        s = re.sub(r"\s+", " ", m.group(0)).strip()
        if s not in vals: vals.append(s)
    return vals

async def main():
    report = {"url": URL, "method": "browser size-selection audit", "read_only": True,
              "headline_prices": [], "sizes": [], "network_price_evidence": [],
              "limitations": ["Only publicly visible page behavior and same-session responses are inspected.",
                              "No undocumented endpoint is called directly.",
                              "A price is attributed to a size only when it changes after that size is selected or a response explicitly pairs size and price."]}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        responses = []
        async def on_response(resp):
            try:
                ct = (await resp.all_headers()).get("content-type", "")
                if "json" in ct or "text" in ct:
                    body = await resp.text()
                    if len(body) < 1_000_000 and re.search(r"price|amount|variant|size", body, re.I):
                        responses.append({"url": resp.url, "status": resp.status, "body_excerpt": body[:12000]})
            except Exception:
                pass
        page.on("response", on_response)
        await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
        await page.wait_for_timeout(3500)
        report["page_title"] = await page.title()
        report["headline_prices"] = visible_prices(await page.locator("body").inner_text())
        # Gather clickable size-like controls, excluding generic navigation controls.
        candidates = page.locator("button, [role=button], label, option, [data-size], [aria-label]")
        count = min(await candidates.count(), 300)
        seen = set()
        for i in range(count):
            el = candidates.nth(i)
            try:
                if not await el.is_visible(): continue
                label = (await el.inner_text()).strip()
                if not label: label = (await el.get_attribute("aria-label") or await el.get_attribute("data-size") or "").strip()
                label = re.sub(r"\s+", " ", label)
                if not re.fullmatch(r"(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)", label, re.I): continue
                if label in seen: continue
                seen.add(label)
                before = visible_prices(await page.locator("body").inner_text())
                try:
                    await el.click(timeout=2500)
                except Exception:
                    continue
                await page.wait_for_timeout(900)
                after = visible_prices(await page.locator("body").inner_text())
                report["sizes"].append({"size": label, "prices_before": before, "prices_after": after,
                                        "visible_price_changed": before != after})
            except Exception:
                continue
        report["network_price_evidence"] = responses[-40:]
        report["summary"] = {
            "sizes_clicked": len(report["sizes"]),
            "sizes_with_visible_price_change": sum(1 for x in report["sizes"] if x["visible_price_changed"]),
            "headline_prices": report["headline_prices"]
        }
        await browser.close()
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False))
    print(f"Saved {OUT}")

if __name__ == "__main__":
    asyncio.run(main())
