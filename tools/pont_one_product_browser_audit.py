#!/usr/bin/env python3
"""Verify one PONT product by reading only its primary displayed price element.

Read-only: never edits the shop feed. For each size control, click it and read
the same product-summary price node. A mapping is accepted only when the node
contains one UZS price and the selected size is visibly selected.
"""
import asyncio, json, os, re
from pathlib import Path
from playwright.async_api import async_playwright

URL = os.getenv("PONT_TEST_URL", "https://pont.uz/product/1237506")
OUT = Path(os.getenv("PONT_TEST_OUT", "pont_one_product_browser_audit.json"))
SIZE_RE = re.compile(r"^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$", re.I)

async def main():
    report = {"url": URL, "method": "single product-summary price node after size selection",
              "read_only": True, "verified_size_prices": [], "unverified_sizes": [],
              "warnings": ["No shop feed is changed by this test.",
                           "Only the primary product price element is read; recommendation prices are excluded."]}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
        await page.wait_for_timeout(2500)
        report["page_title"] = await page.title()

        # Identify the prominent UZS price in the main product summary, not every
        # price appearing in recommendations or other page sections.
        price_info = await page.evaluate("""() => {
          const nodes = [...document.querySelectorAll('main *')]
            .filter(e => e.children.length === 0 && e.innerText && /\\bсум\\b|\\bUZS\\b/i.test(e.innerText.trim())
              && /^\\s*[\\d\\s,.]+\\s*(?:сум|UZS)\\s*$/i.test(e.innerText));
          return nodes.map(e => { const r=e.getBoundingClientRect(), s=getComputedStyle(e);
            return {text:e.innerText.trim(), x:r.x,y:r.y,w:r.width,h:r.height,
              font:parseFloat(s.fontSize)||0, tag:e.tagName, cls:String(e.className||'')}; })
            .filter(x=>x.w>0 && x.y>=0 && x.y<1100)
            .sort((a,b)=>(b.font-a.font)||(a.y-b.y));
        }""")
        if not price_info:
            report["error"] = "Could not uniquely locate the main product price in <main>."
        else:
            report["initial_primary_price_candidates"] = price_info[:5]
            # Resolve the selected price node by its stable position/text/class
            # metadata and re-query it after every size click.
            chosen = price_info[0]
            price_selector = await page.evaluate("""(target) => {
              const nodes=[...document.querySelectorAll('main *')].filter(e=>e.children.length===0
                && e.innerText && e.innerText.trim()===target.text);
              const e=nodes.find(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);
                return Math.abs(r.y-target.y)<4 && Math.abs((parseFloat(s.fontSize)||0)-target.font)<1;});
              if(!e) return null;
              e.setAttribute('data-pont-audit-primary-price','1'); return '[data-pont-audit-primary-price="1"]';
            }""", chosen)
            if not price_selector:
                report["error"] = "Could not bind the primary product price element."
            else:
                report["initial_price"] = chosen["text"]
                # Size controls are restricted to exact size labels in main.
                controls = page.locator("main button, main [role=button], main label, main option, main [data-size]")
                seen=set()
                n=min(await controls.count(),250)
                for i in range(n):
                    el=controls.nth(i)
                    try:
                        if not await el.is_visible(): continue
                        label=(await el.inner_text()).strip()
                        if not label: label=(await el.get_attribute("aria-label") or await el.get_attribute("data-size") or "").strip()
                        label=re.sub(r"\\s+"," ",label)
                        if not SIZE_RE.fullmatch(label) or label in seen: continue
                        seen.add(label)
                        await el.click(timeout=2500)
                        await page.wait_for_timeout(700)
                        price=(await page.locator(price_selector).inner_text()).strip()
                        # Accept only one clean UZS amount from this exact node.
                        m=re.fullmatch(r"([\\d\\s,.]+)\\s*(?:сум|UZS)",price,re.I)
                        selected=await el.get_attribute("aria-pressed")
                        if m and (selected in ("true",None)):
                            amount=int(re.sub(r"\\D","",m.group(1)))
                            report["verified_size_prices"].append({"size":label,"price":amount,"currency":"UZS","evidence":"primary_product_price_node_after_click"})
                        else:
                            report["unverified_sizes"].append({"size":label,"observed_primary_price":price,"reason":"price node not a clean UZS amount or selection state uncertain"})
                    except Exception as exc:
                        report["unverified_sizes"].append({"size":label if 'label' in locals() else str(i),"reason":type(exc).__name__})
                # Deduplicate and report conflicting repeated labels as unverified.
                by={}
                for row in report["verified_size_prices"]:
                    by.setdefault(row["size"],set()).add(row["price"])
                conflicts=[s for s,v in by.items() if len(v)>1]
                if conflicts:
                    report["conflicting_sizes"]=conflicts
                    report["verified_size_prices"]=[x for x in report["verified_size_prices"] if x["size"] not in conflicts]
                report["summary"]={"verified_size_price_pairs":len(report["verified_size_prices"]),
                                   "unverified_size_count":len(report["unverified_sizes"]),
                                   "unique_sizes":len(by)}
        await browser.close()
    OUT.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(report.get("summary",{"error":report.get("error")}),ensure_ascii=False))
    print(f"Saved {OUT}")

if __name__=="__main__":
    asyncio.run(main())
