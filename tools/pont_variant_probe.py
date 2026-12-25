#!/usr/bin/env python3
"""Audit public PONT product pages for complete size -> price data.

This is a discovery/audit tool, separate from the production catalog importer.
It reads only public HTML and same-origin JavaScript assets linked by that HTML.
It does not guess API endpoints, submit requests, click purchase controls, or
bypass robots.txt, authentication, CAPTCHA, or rate limits.

Usage:
  PONT_PROBE_URLS="https://pont.uz/product/123,https://pont.uz/product/456" \
    python tools/pont_variant_probe.py
  PONT_PROBE_LIMIT=100 python tools/pont_variant_probe.py
"""
import json
import os
import re
import time
import urllib.robotparser
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

BASE = "https://pont.uz"
UA = "GDollars-PublicVariantAudit/1.0"
DELAY = max(0.5, float(os.getenv("PONT_PROBE_DELAY", "1.0")))
LIMIT = max(1, int(os.getenv("PONT_PROBE_LIMIT", "20")))
OUT = os.getenv("PONT_PROBE_OUT", "data/pont_variant_probe.json")
HEADERS = {"User-Agent": UA, "Accept": "text/html,application/javascript,*/*;q=0.8"}
SIZE_RE = re.compile(r"^(?:[1-9]\d{0,2}|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$", re.I)
SIZE_KEYS = {"size", "sizevalue", "size_value", "sizename", "size_name", "sizelabel", "size_label", "variantname", "variant_name"}
PRICE_KEYS = {"price", "saleprice", "sale_price", "finalprice", "final_price", "currentprice", "current_price", "discountprice", "discount_price", "amount"}

def fetch(url):
    req = Request(url, headers=HEADERS)
    with urlopen(req, timeout=20) as response:
        return response.read(), response.headers.get_content_type()

def numeric_price(value):
    if isinstance(value, dict):
        value = value.get("amount") or value.get("value")
    if value is None or isinstance(value, bool):
        return None
    raw = re.sub(r"[^0-9.,]", "", str(value)).replace(" ", "")
    if not raw:
        return None
    # PONT prices are integer UZS; decimal punctuation is not expected in displayed prices.
    raw = raw.replace(",", "")
    try:
        result = float(raw)
        return result if result > 0 else None
    except ValueError:
        return None

def clean_size(value):
    if isinstance(value, dict):
        value = value.get("name") or value.get("value") or value.get("@value")
    if value is None:
        return ""
    value = re.sub(r"\s+", " ", str(value)).strip()
    return value if SIZE_RE.fullmatch(value) else ""

class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts, self.script_srcs = [], []
        self.inline = False
        self.inline_parts = []
        self.nodes = []
        self.stack = []
        self.title_parts = []
        self.in_title = False
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag == "script":
            src = a.get("src")
            if src:
                self.script_srcs.append(src)
            else:
                self.inline, self.inline_parts = True, []
        # Capture public variant controls and any size/price attributes on the same element.
        if tag in {"button", "option", "label", "div", "li", "input"}:
            size = clean_size(a.get("data-size") or a.get("data-variant-size") or a.get("aria-label") or a.get("value"))
            price = numeric_price(a.get("data-price") or a.get("data-final-price") or a.get("data-sale-price"))
            if size and price:
                self.nodes.append({"size": size, "price": price, "source": "same_dom_element"})
        self.stack.append(tag)
    def handle_data(self, data):
        if self.inline:
            self.inline_parts.append(data)
        if self.in_title:
            self.title_parts.append(data)
    def handle_endtag(self, tag):
        if tag == "script" and self.inline:
            self.scripts.append("".join(self.inline_parts))
            self.inline = False
        if tag == "title":
            self.in_title = False
        if self.stack:
            self.stack.pop()

def collect_pairs(obj, output):
    if isinstance(obj, list):
        for child in obj:
            collect_pairs(child, output)
        return
    if not isinstance(obj, dict):
        return
    normalized = {re.sub(r"[^a-z_]", "", str(k).lower()): v for k, v in obj.items()}
    size = ""
    for key in SIZE_KEYS:
        if key in normalized:
            size = clean_size(normalized[key])
            if size:
                break
    price = None
    for key in PRICE_KEYS:
        if key in normalized:
            price = numeric_price(normalized[key])
            if price:
                break
    if size and price:
        currency = str(normalized.get("currency") or normalized.get("pricecurrency") or "UZS").upper()
        output.append({"size": size, "price": price, "currency": currency, "source": "embedded_public_json"})
    for value in obj.values():
        collect_pairs(value, output)

def unique_pairs(pairs):
    result, seen = [], set()
    for item in pairs:
        key = (item["size"], item["price"], item.get("currency", "UZS"))
        if key not in seen:
            seen.add(key)
            result.append(item)
    return result

def robots_parser():
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(urljoin(BASE + "/", "robots.txt"))
    rp.read()
    return rp

def inspect(url, rp):
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != urlparse(BASE).netloc or "/product/" not in parsed.path:
        return {"url": url, "error": "Only same-origin public PONT product URLs are allowed"}
    if not rp.can_fetch(UA, url):
        return {"url": url, "error": "robots.txt disallows this page"}
    raw, kind = fetch(url)
    if "html" not in kind:
        return {"url": url, "error": "Product URL did not return HTML"}
    parser = PageParser()
    parser.feed(raw.decode("utf-8", "replace"))
    pairs = list(parser.nodes)
    for block in parser.scripts:
        try:
            data = json.loads(block)
        except Exception:
            continue
        collect_pairs(data, pairs)
    # Scan linked same-origin JS for embedded JSON objects; do not call discovered
    # API-looking URLs because their method, parameters, and access rules are unknown.
    js_assets = []
    for src in parser.script_srcs:
        asset = urljoin(url, src)
        ap = urlparse(asset)
        if ap.scheme != "https" or ap.netloc != parsed.netloc or not rp.can_fetch(UA, asset):
            continue
        js_assets.append(asset)
        try:
            body, content_type = fetch(asset)
            if "javascript" not in content_type and not asset.split("?")[0].endswith(".js"):
                continue
            text = body.decode("utf-8", "replace")
            # JSON-like blocks only: parse complete JSON script payloads; record
            # source asset names for later browser/network investigation.
            for match in re.finditer(r'(?<![A-Za-z0-9_$])(?:window\.__NEXT_DATA__|__INITIAL_STATE__|__NUXT__)\s*=\s*(\{.*?\})\s*;', text, re.S):
                try:
                    collect_pairs(json.loads(match.group(1)), pairs)
                except Exception:
                    pass
        except Exception:
            pass
        time.sleep(DELAY)
    pairs = unique_pairs(pairs)
    sizes = sorted({x["size"] for x in pairs})
    return {
        "url": url,
        "title": "".join(parser.title_parts).strip(),
        "html_bytes": len(raw),
        "linked_same_origin_js": js_assets,
        "exact_variant_pairs": pairs,
        "exact_sizes_with_prices": sizes,
        "result": "variant_prices_found" if pairs else "no_public_size_price_pairs_in_static_html_or_linked_js",
        "note": "A browser interaction may still reveal a public price change after selecting a size; this static probe does not invent or call undocumented endpoints."
    }

def main():
    feed_path = "data/feed.js"
    if os.path.exists(feed_path):
        with open(feed_path, encoding="utf-8") as handle:
            feed_text = handle.read()
        match = re.search(r"window\.GD_FEED\s*=\s*(\[.*\])\s*;?", feed_text, re.S)
        if not match:
            raise SystemExit("Could not parse data/feed.js; refusing to modify catalogue")
        feed = json.loads(match.group(1))
    else:
        feed = []
    urls = [x.strip() for x in os.getenv("PONT_PROBE_URLS", "").split(",") if x.strip()]
    batch_size = min(5000, max(1, int(os.getenv("PONT_PROBE_BATCH_SIZE", "5000"))))
    batch_offset = max(0, int(os.getenv("PONT_PROBE_BATCH_OFFSET", "0")))
    if not urls:
        urls = list(dict.fromkeys(str(item.get("sourceUrl")) for item in feed
            if isinstance(item, dict) and item.get("source") == "pont" and item.get("sourceUrl")))
        urls = urls[batch_offset:batch_offset + batch_size]
    else:
        urls = urls[:batch_size]
    if not urls:
        raise SystemExit("No PONT product URLs found for this batch.")
    rp = robots_parser()
    results, exact_pairs_total, updated_products = [], 0, 0
    by_url = {str(item.get("sourceUrl")): item for item in feed if isinstance(item, dict)}
    for index, url in enumerate(urls):
        try:
            result = inspect(url, rp)
            results.append(result)
            pairs = result.get("exact_variant_pairs", [])
            exact_pairs_total += len(pairs)
            item = by_url.get(url)
            if item is not None:
                listed_sizes = {str(x).strip() for x in item.get("sizes", [])}
                exact = {pair["size"]: {"price": pair["price"], "currency": pair.get("currency", "UZS")}
                         for pair in pairs if pair.get("size") in listed_sizes}
                item.pop("sizePrices", None)
                item.pop("sizePriceMode", None)
                if exact:
                    item["sizePrices"] = exact
                    item["sizePriceMode"] = "exact_variant"
                    updated_products += 1
        except Exception as exc:
            results.append({"url": url, "error": f"{type(exc).__name__}: {exc}"})
        if index + 1 < len(urls):
            time.sleep(DELAY)
        if (index + 1) % 100 == 0:
            print(f"Inspected {index + 1}/{len(urls)}; exact size-price pairs: {exact_pairs_total}")
    os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump({"source": "public PONT pages", "batch_offset": batch_offset,
                   "products": results}, handle, ensure_ascii=False, indent=2)
    if feed:
        with open(feed_path, "w", encoding="utf-8") as handle:
            handle.write("// Updated from exact per-variant prices observed on permitted public PONT pages.\n")
            handle.write("window.GD_FEED = " + json.dumps(feed, ensure_ascii=False, indent=2) + ";\n")
    print(f"Audited {len(results)} products; exact pairs found: {exact_pairs_total}; products with exact mappings: {updated_products}.")
    print("Unverified sizes are left without an individual price; no price is fabricated.")

if __name__ == "__main__":
    main()
