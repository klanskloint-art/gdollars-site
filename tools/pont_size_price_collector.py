#!/usr/bin/env python3
"""Collect size/price pairs from one public PONT product using its live page UI.

No checkout, login, hidden endpoints, or catalog writes. A pair is accepted only
when the same visible price element changes after a size is selected. Ambiguous
changes are retained as diagnostics and never promoted to verified pairs.
"""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

URL = os.getenv("PONT_TEST_URL", "https://pont.uz/product/1237506")
OUT = Path(os.getenv("PONT_TEST_OUT", "pont_one_product_browser_audit.json"))
SIZE_RE = re.compile(r"^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$", re.I)

async def snapshot(page):
    return await page.evaluate("""() => {
      const priceRe = /^\\s*[\\d\\s.,]+\\s*(?:сум|UZS)\\s*$/i;
      return [...document.querySelectorAll('body *')].filter(e => e.children.length===0 &&
        e.innerText && priceRe.test(e.innerText.trim())).map((e,i) => {
          const r=e.getBoundingClientRect(), s=getComputedStyle(e);
          const path=[]; let n=e;
          for(let k=0;n&&k<5;k++,n=n.parentElement) {
            let ix=1, p=n; while((p=p.previousElementSibling)) if(p.tagName===n.tagName) ix++;
            path.unshift(n.tagName.toLowerCase()+':nth-of-type('+ix+')');
          }
          return {text:e.innerText.trim(),x:Math.round(r.x),y:Math.round(r.y),
            w:Math.round(r.width),h:Math.round(r.height),font:parseFloat(s.fontSize)||0,
            path:path.join(' > '), visible:r.width>0&&r.height>0 };
        }).filter(x=>x.visible);
    }""")

async def main():
    report={"url":URL,"read_only":True,"verified_size_prices":[],"ambiguous":[],"errors":[]}
    async with async_playwright() as p:
        browser=await p.chromium.launch()
        page=await browser.new_page(viewport={"width":1440,"height":1200})
        await page.goto(URL,wait_until="domcontentloaded",timeout=60000)
        await page.wait_for_timeout(5000)
        report["title"]=await page.title()
        controls=page.locator("button,[role=button],label,[data-size],option")
        seen=set()
        count=min(await controls.count(),500)
        for i in range(count):
            el=controls.nth(i)
            try:
                if not await el.is_visible(): continue
                label=(await el.inner_text()).strip()
                if not label: label=(await el.get_attribute("aria-label") or await el.get_attribute("data-size") or await el.get_attribute("value") or "").strip()
                label=re.sub(r"\s+"," ",label)
                if not SIZE_RE.fullmatch(label) or label in seen: continue
                seen.add(label)
                before=await snapshot(page)
                await el.click(timeout=3000)
                await page.wait_for_timeout(2500)
                stable_a = await snapshot(page)
                await page.wait_for_timeout(1200)
                stable_b = await snapshot(page)
                if stable_a != stable_b:
                    await page.wait_for_timeout(1800)
                after=await snapshot(page)
                b={x["path"]:x for x in before}; a={x["path"]:x for x in after}
                changed=[{"path":k,"before":b[k]["text"],"after":a[k]["text"],"font":a[k]["font"],"y":a[k]["y"]}
                         for k in b.keys() & a.keys() if b[k]["text"]!=a[k]["text"]]
                # PONT renders the selected-variant price in multiple product-summary nodes.
                # Accept only synchronized changes where at least two nodes agree exactly.
                pairs={(x["before"],x["after"]) for x in changed}
                if len(changed)>=2 and len(pairs)==1:
                    before_text, after_text=next(iter(pairs))
                    report["verified_size_prices"].append({"size":label,"price_text":after_text,
                       "evidence":"multiple synchronized PONT price nodes changed to the same value after selecting this size",
                       "before_price_text":before_text,"changed_nodes":len(changed)})
                else:
                    report["ambiguous"].append({"size":label,"changed_price_nodes":changed,
                       "reason":"price nodes did not provide at least two synchronized matching changes"})
            except Exception as e:
                report["errors"].append({"control_index":i,"error":type(e).__name__})
        report["summary"]={"size_controls":len(seen),"verified_pairs":len(report["verified_size_prices"]),
                           "ambiguous":len(report["ambiguous"]),"errors":len(report["errors"])}
        await browser.close()
    OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(report["summary"],ensure_ascii=False))
    print("Saved",OUT)

if __name__=="__main__": asyncio.run(main())
