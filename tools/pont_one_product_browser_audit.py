#!/usr/bin/env python3
"""One-product PONT diagnostic: capture size controls and price candidates only.
No feed writes. A price-size pair is emitted only if a single visible price node
changes after clicking one exact size control.
"""
import asyncio,json,os,re
from pathlib import Path
from playwright.async_api import async_playwright
URL=os.getenv("PONT_TEST_URL","https://pont.uz/product/1237506")
OUT=Path(os.getenv("PONT_TEST_OUT","pont_one_product_browser_audit.json"))
SIZE_RE=re.compile(r"^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$",re.I)
PRICE_RE=re.compile(r"(?<!\d)(\d[\d\s.,]{3,})\s*(?:сум|UZS)",re.I)
async def main():
 report={"url":URL,"read_only":True,"verified_size_prices":[],"unverified_sizes":[],"diagnostics":{}}
 async with async_playwright() as p:
  browser=await p.chromium.launch()
  page=await browser.new_page(viewport={"width":1365,"height":1200})
  await page.goto(URL,wait_until="domcontentloaded",timeout=60000)
  await page.wait_for_timeout(5000)
  report["title"]=await page.title()
  report["body_excerpt"]=(await page.locator("body").inner_text())[:16000]
  candidates=await page.evaluate("""() => [...document.querySelectorAll('body *')]
   .filter(e=>e.children.length===0 && e.innerText && /(?:сум|UZS)/i.test(e.innerText.trim()))
   .map(e=>{let r=e.getBoundingClientRect(),s=getComputedStyle(e);return {text:e.innerText.trim(),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),font:s.fontSize,tag:e.tagName,cls:String(e.className||'').slice(0,160)}})
   .filter(x=>x.w>0&&x.h>0&&x.y<1800).slice(0,100)""")
  report["diagnostics"]["price_candidates"]=candidates
  controls=page.locator("button,[role=button],label,[data-size],option")
  seen=set()
  for i in range(min(await controls.count(),350)):
   el=controls.nth(i)
   try:
    if not await el.is_visible(): continue
    label=(await el.inner_text()).strip()
    if not label: label=(await el.get_attribute("aria-label") or await el.get_attribute("data-size") or "").strip()
    label=re.sub(r"\s+"," ",label)
    if not SIZE_RE.fullmatch(label) or label in seen: continue
    seen.add(label)
    before=await page.evaluate("""() => [...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.innerText&&/(?:сум|UZS)/i.test(e.innerText.trim())).map(e=>({text:e.innerText.trim(),x:Math.round(e.getBoundingClientRect().x),y:Math.round(e.getBoundingClientRect().y),font:getComputedStyle(e).fontSize})).filter(x=>x.y<1800&&x.x<1000).slice(0,20)""")
    await el.click(timeout=2500)
    await page.wait_for_timeout(900)
    after=await page.evaluate("""() => [...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.innerText&&/(?:сум|UZS)/i.test(e.innerText.trim())).map(e=>({text:e.innerText.trim(),x:Math.round(e.getBoundingClientRect().x),y:Math.round(e.getBoundingClientRect().y),font:getComputedStyle(e).fontSize})).filter(x=>x.y<1800&&x.x<1000).slice(0,20)""")
    # Keep evidence for review; do not auto-attribute ambiguous page-wide changes.
    report["unverified_sizes"].append({"size":label,"price_nodes_before":before,"price_nodes_after":after})
   except Exception as e:
    report["unverified_sizes"].append({"size":label if 'label' in locals() else str(i),"error":type(e).__name__})
  report["diagnostics"]["size_controls_found"]=len(seen)
  report["summary"]={"size_controls_found":len(seen),"verified_size_price_pairs":0,"reason":"Diagnostic capture only; requires unambiguous primary price-node identification before writing a mapping."}
  await browser.close()
 OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
 print(json.dumps(report["summary"],ensure_ascii=False))
 print(f"Saved {OUT}")
if __name__=="__main__": asyncio.run(main())
