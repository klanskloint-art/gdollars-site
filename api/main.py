import asyncio, os, re, time
from typing import Any
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from playwright.async_api import async_playwright

app = FastAPI(title="AVENUE GLOBAL PONT Price API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"], allow_headers=["*"])
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_lock = asyncio.Lock()
TTL = int(os.getenv("CACHE_TTL_SECONDS", "300"))
PONT_BASE = "https://pont.uz/product/"

async def visible_prices(page):
    return await page.evaluate("""() => {
      const re = /^\\s*[\\d\\s.,]+\\s*(?:сум|UZS)\\s*$/i;
      return [...document.querySelectorAll('body *')]
        .filter(e => e.children.length === 0 && e.innerText && re.test(e.innerText.trim()))
        .map(e => { const r=e.getBoundingClientRect(); const s=getComputedStyle(e);
          return {text:e.innerText.trim(), x:Math.round(r.x), y:Math.round(r.y),
            w:Math.round(r.width), h:Math.round(r.height), font:parseFloat(s.fontSize)||0}; })
        .filter(x => x.w>0 && x.h>0);
    }""")

def amount(text):
    digits = re.sub(r"[^0-9]", "", text)
    return int(digits) if digits else None

async def scrape_product(product_id: str):
    url = PONT_BASE + product_id
    result = {"source":"PONT","product_id":product_id,"source_url":url,
              "currency":"UZS","variants":[],"unverified":[],"updated_at":int(time.time())}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page(viewport={"width":1440,"height":1200})
        try:
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(3500)
            controls = page.locator("button,[role=button],[data-size]")
            seen=set()
            for i in range(min(await controls.count(), 400)):
                el=controls.nth(i)
                try:
                    if not await el.is_visible(): continue
                    label=(await el.inner_text()).strip()
                    if not label:
                        label=(await el.get_attribute("data-size") or await el.get_attribute("aria-label") or "").strip()
                    label=re.sub(r"\\s+"," ",label)
                    if not re.fullmatch(r"(?:\\d{2,3}(?:\\.\\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)",label,re.I) or label in seen: continue
                    seen.add(label)
                    before=await visible_prices(page)
                    await el.click(timeout=4000)
                    await page.wait_for_timeout(2200)
                    a=await visible_prices(page)
                    await page.wait_for_timeout(1200)
                    b=await visible_prices(page)
                    if a != b:
                        await page.wait_for_timeout(1800)
                        b=await visible_prices(page)
                    # Only accept matching price nodes that changed in place after selecting this size.
                    old={ (x["x"],x["y"],x["w"],x["h"],x["font"]):x["text"] for x in before }
                    new={ (x["x"],x["y"],x["w"],x["h"],x["font"]):x["text"] for x in b }
                    changed=[(old[k],v) for k,v in new.items() if k in old and old[k]!=v]
                    pairs=set(changed)
                    if len(changed)>=2 and len(pairs)==1:
                        price=amount(changed[0][1])
                        if price: result["variants"].append({"size":label,"price":price,"currency":"UZS","verified":True})
                        else: result["unverified"].append({"size":label,"reason":"price parse failed"})
                    else:
                        result["unverified"].append({"size":label,"reason":"PONT page did not show two synchronized price updates"})
                except Exception as e:
                    result["unverified"].append({"size":locals().get("label","?"),"reason":type(e).__name__})
            result["summary"]={"verified":len(result["variants"]),"unverified":len(result["unverified"])}
            if not seen: raise HTTPException(502,"No size controls detected on PONT product page")
            return result
        finally:
            await browser.close()

@app.get("/health")
async def health():
    return {"status":"ok","service":"avenue-pont-price-api"}

@app.get("/api/products/{product_id}/variants")
async def variants(product_id: str, refresh: bool = False):
    if not re.fullmatch(r"\\d{4,12}", product_id):
        raise HTTPException(400,"Invalid PONT product id")
    async with _lock:
        cached=_cache.get(product_id)
        if cached and not refresh and time.time()-cached[0] < TTL:
            return {**cached[1],"cached":True}
        data=await scrape_product(product_id)
        _cache[product_id]=(time.time(),data)
        return {**data,"cached":False}
