#!/usr/bin/env python3
"""Read-only one-product PONT browser test. No shop data is modified."""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

URL=os.getenv("PONT_TEST_URL","https://pont.uz/product/1237506")
OUT=Path(os.getenv("PONT_TEST_OUT","pont_one_product_browser_audit.json"))
SIZE_RE=re.compile(r"^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$",re.I)

async def main():
    report={"url":URL,"method":"visible primary price near product title","read_only":True,
            "verified_size_prices":[],"unverified_sizes":[]}
    async with async_playwright() as p:
        browser=await p.chromium.launch()
        page=await browser.new_page()
        await page.goto(URL,wait_until="domcontentloaded",timeout=60000)
        await page.wait_for_timeout(3000)
        report["page_title"]=await page.title()
        # PONT may render without a semantic <main>. Find the product heading,
        # then select the closest prominent visible UZS leaf in the same viewport.
        chosen=await page.evaluate("""() => {
          const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&r.top>=0&&r.top<1400};
          const hs=[...document.querySelectorAll('h1,[role=heading]')].filter(vis);
          const h=hs.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top)[0];
          const hr=h?h.getBoundingClientRect():{top:180,left:0};
          const nodes=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&vis(e)&&/сум|UZS/i.test(e.innerText||'')&&/^\s*[\d\s\u00a0\u202f,.]+\s*(?:сум|UZS)\s*$/i.test(e.innerText));
          const rows=nodes.map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {text:e.innerText.trim(),y:r.top,x:r.left,font:parseFloat(s.fontSize)||0,area:r.width*r.height};});
          rows.sort((a,b)=>(Math.abs(a.y-hr.top)-Math.abs(b.y-hr.top))||(b.font-a.font));
          if(!rows.length)return null;
          const best=rows[0];
          const all=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0&&(e.innerText||'').trim()===best.text&&vis(e));
          const el=all.sort((a,b)=>{const ra=a.getBoundingClientRect(),rb=b.getBoundingClientRect();return Math.abs(ra.top-best.y)-Math.abs(rb.top-best.y)})[0];
          if(!el)return null;el.setAttribute('data-pont-audit-price','primary');return {text:best.text,y:best.y,font:best.font};
        }""")
        if not chosen:
            report["error"]="No visible primary UZS price candidate found on product page."
        else:
            report["initial_price"]=chosen["text"]
            controls=page.locator("button,[role=button],label,[data-size],option")
            seen=set()
            for i in range(min(await controls.count(),350)):
                el=controls.nth(i)
                try:
                    if not await el.is_visible():continue
                    label=(await el.inner_text()).strip()
                    if not label:label=(await el.get_attribute("aria-label") or await el.get_attribute("data-size") or "").strip()
                    label=re.sub(r"\s+"," ",label)
                    if not SIZE_RE.fullmatch(label) or label in seen:continue
                    seen.add(label)
                    await el.click(timeout=2500)
                    await page.wait_for_timeout(900)
                    price=(await page.locator('[data-pont-audit-price="primary"]').inner_text()).strip()
                    m=re.fullmatch(r"([\d\s\u00a0\u202f,.]+)\s*(?:сум|UZS)",price,re.I)
                    if m:
                        amount=int(re.sub(r"\D","",m.group(1)))
                        report["verified_size_prices"].append({"size":label,"price":amount,"currency":"UZS","evidence":"primary visible price node after selecting size"})
                    else:report["unverified_sizes"].append({"size":label,"observed_price":price})
                except Exception as e:
                    report["unverified_sizes"].append({"size":label if 'label' in locals() else str(i),"error":type(e).__name__})
            report["summary"]={"verified_pairs":len(report["verified_size_prices"]),"unverified_sizes":len(report["unverified_sizes"])}
        await browser.close()
    OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(report.get("summary",{"error":report.get("error")}),ensure_ascii=False))
if __name__=="__main__":asyncio.run(main())
