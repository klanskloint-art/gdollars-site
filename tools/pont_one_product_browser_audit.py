#!/usr/bin/env python3
"""Read one public PONT product and safely merge verified size-price pairs."""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

URL=os.getenv("PONT_TEST_URL","https://pont.uz/product/1237506")
OUT=Path(os.getenv("PONT_TEST_OUT","pont_one_product_browser_audit.json"))
FEED=Path("data/feed.js")
SIZE_RE=re.compile(r"^(?:\\d{2,3}(?:\\.\\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$",re.I)

async def main():
 report={"url":URL,"read_only":False,"verified_size_prices":[],"unverified_sizes":[]}
 async with async_playwright() as p:
  browser=await p.chromium.launch()
  page=await browser.new_page()
  await page.goto(URL,wait_until="domcontentloaded",timeout=60000)
  await page.wait_for_timeout(3000)
  report["page_title"]=await page.title()
  # Select a visible, leaf price node in the product detail region. PONT may
  # render without a semantic <main>, so use the page layout and typography.
  candidates=await page.evaluate("""() => [...document.querySelectorAll('body *')]
   .filter(e=>e.children.length===0 && e.innerText && /(?:сум|UZS)/i.test(e.innerText.trim())
    && /^\\s*[\\d\\s,.]+\\s*(?:сум|UZS)\\s*$/i.test(e.innerText.trim()))
   .map(e=>{let r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return {text:e.innerText.trim(),x:r.x,y:r.y,w:r.width,h:r.height,
     font:parseFloat(s.fontSize)||0,tag:e.tagName,cls:String(e.className||'')};})
   .filter(x=>x.w>0&&x.h>0&&x.y>=0&&x.y<1200)
   .sort((a,b)=>b.font-a.font)""")
  if not candidates:
   report["error"]="No visible primary UZS price element found."
  else:
   chosen=candidates[0]
   selector=await page.evaluate("""t=>{
    const es=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&e.innerText&&e.innerText.trim()===t.text);
    const e=es.find(e=>{let r=e.getBoundingClientRect(),s=getComputedStyle(e);return Math.abs(r.y-t.y)<3&&Math.abs((parseFloat(s.fontSize)||0)-t.font)<1});
    if(!e)return null;e.setAttribute('data-pont-primary-price','true');return '[data-pont-primary-price="true"]'}""",chosen)
   if not selector: report["error"]="Could not bind the primary price node."
   else:
    report["initial_price"]=chosen["text"]
    controls=page.locator("button,[role=button],label,option,[data-size],input")
    seen=set()
    for i in range(min(await controls.count(),350)):
     el=controls.nth(i)
     try:
      if not await el.is_visible(): continue
      label=(await el.inner_text()).strip()
      if not label: label=(await el.get_attribute("aria-label") or await el.get_attribute("data-size") or await el.get_attribute("value") or "").strip()
      label=re.sub(r"\\s+"," ",label)
      if not SIZE_RE.fullmatch(label) or label in seen: continue
      seen.add(label)
      await el.click(timeout=2500)
      await page.wait_for_timeout(800)
      price=(await page.locator(selector).inner_text()).strip()
      m=re.fullmatch(r"([\\d\\s,.]+)\\s*(?:сум|UZS)",price,re.I)
      if m:
       amount=int(re.sub(r"\\D","",m.group(1)))
       report["verified_size_prices"].append({"size":label,"price":amount,"currency":"UZS","evidence":"same_visible_primary_price_node_after_size_click"})
      else: report["unverified_sizes"].append({"size":label,"price_text":price})
     except Exception as e:
      report["unverified_sizes"].append({"size":label if 'label' in locals() else str(i),"error":type(e).__name__})
  await browser.close()
 # Merge only confirmed values for this one product; never delete existing mappings.
 report["feed_update"]={"attempted":False,"updated":False}
 if report["verified_size_prices"]:
  txt=FEED.read_text(encoding="utf-8")
  m=re.search(r"window\\.GD_FEED\\s*=\\s*(\\[.*\\])\\s*;?",txt,re.S)
  if not m: raise SystemExit("Cannot parse data/feed.js; refusing to write.")
  feed=json.loads(m.group(1))
  item=next((x for x in feed if isinstance(x,dict) and x.get("sourceUrl")==URL),None)
  if item is None: raise SystemExit("Target product not found in feed; refusing to write.")
  existing=item.get("sizePrices") if isinstance(item.get("sizePrices"),dict) else {}
  merged=dict(existing)
  allowed={str(s) for s in item.get("sizes",[])}
  for pair in report["verified_size_prices"]:
   if pair["size"] in allowed:
    merged[pair["size"]]={"price":pair["price"],"currency":"UZS"}
  report["feed_update"]["attempted"]=True
  if merged!=existing:
   item["sizePrices"]=merged
   item["sizePriceMode"]="exact_variant"
   FEED.write_text("// Updated only from browser-observed PONT size selections.\\nwindow.GD_FEED = "+json.dumps(feed,ensure_ascii=False,indent=2)+";\\n",encoding="utf-8")
   report["feed_update"]["updated"]=True
  report["feed_update"]["merged_size_count"]=len(merged)
  report["feed_update"]["product_id"]=item.get("id")
 OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
 print(json.dumps({"verified_pairs":len(report["verified_size_prices"]),"feed_update":report["feed_update"],"error":report.get("error")},ensure_ascii=False))

if __name__=="__main__": asyncio.run(main())
