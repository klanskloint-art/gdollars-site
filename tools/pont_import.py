#!/usr/bin/env python3
"""Conservative PONT.uz public-catalog exporter for G&Dllars.

This tool only reads pages that PONT publicly exposes and permits in robots.txt.
It does not bypass login, CAPTCHA, bot checks, rate limits, or private APIs.
It exports Product JSON-LD fields to data/feed.js. Missing fields are not guessed.

Run from repository root:
  python tools/pont_import.py
Optional:
  PONT_DELAY=2.5 python tools/pont_import.py
"""
import json
import os
import re
import time
import urllib.robotparser
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

BASE = "https://pont.uz"
OUT = "data/feed.js"
UA = "GDollars-PublicCatalogImporter/1.0"
DELAY = float(os.getenv("PONT_DELAY", "0.35"))
BATCH_SIZE = max(1, int(os.getenv("PONT_BATCH_SIZE", "1")))
BATCH_OFFSET = max(0, int(os.getenv("PONT_BATCH_OFFSET", "0")))
HEADERS = {"User-Agent": UA, "Accept": "text/html,application/xml;q=0.9,*/*;q=0.8"}

def fetch(url):
    req = Request(url, headers=HEADERS)
    with urlopen(req, timeout=12) as response:
        return response.read(), response.headers.get_content_type()

class JsonLdScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.active = False
        self.parts = []
        self.blocks = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() == "script" and attrs.get("type", "").lower() == "application/ld+json":
            self.active, self.parts = True, []
    def handle_data(self, data):
        if self.active:
            self.parts.append(data)
    def handle_endtag(self, tag):
        if tag.lower() == "script" and self.active:
            self.blocks.append("".join(self.parts))
            self.active = False

def products_in(value):
    if isinstance(value, list):
        for item in value:
            yield from products_in(item)
    elif isinstance(value, dict):
        typ = value.get("@type", [])
        if typ == "Product" or (isinstance(typ, list) and "Product" in typ):
            yield value
        for key, child in value.items():
            if key != "@context":
                yield from products_in(child)

def scalar(value):
    if isinstance(value, dict):
        return value.get("name") or value.get("@value") or ""
    return value if isinstance(value, (str, int, float)) else ""

def category_for(obj, name):
    raw = str(scalar(obj.get("category"))).lower()
    text = (raw + " " + name.lower())
    rules = [
        ("shoes", r"shoe|sneaker|boot|sandal|кроссов|ботин|обув|кед"),
        ("hoodies", r"hoodie|sweatshirt|худи|толстов"),
        ("tshirts", r"t-shirt|tee|футбол"),
        ("jackets", r"jacket|куртк|ветров"),
        ("coats", r"coat|пальто"),
        ("pants", r"pants|trouser|джинс|брюк"),
        ("shorts", r"shorts|шорт"),
        ("bags", r"bag|backpack|сумк|рюкзак"),
        ("caps", r"cap|hat|кепк|панам"),
        ("watches", r"watch|час"),
        ("eyewear", r"glass|sunglass|очки"),
        ("socks", r"sock|носк"),
        ("belts", r"belt|ремень"),
    ]
    for category, pattern in rules:
        if re.search(pattern, text):
            return category
    return "accessories"

def extract_sizes(obj):
    """Collect explicitly labelled sizes from public structured product data."""
    found = []
    def add(value):
        if isinstance(value, (str, int, float)):
            value = str(value).strip()
            if value and len(value) <= 24 and value.lower() not in {"one size", "onesize", "универсальный"}:
                found.append(value)
        elif isinstance(value, list):
            for part in value:
                add(part)
        elif isinstance(value, dict):
            for key in ("name", "value", "@value"):
                if key in value:
                    add(value[key])
    def walk(node):
        if isinstance(node, list):
            for child in node:
                walk(child)
        elif isinstance(node, dict):
            for key, value in node.items():
                low = str(key).lower()
                if low in {"size", "sizevalue", "sizes"}:
                    add(value)
                elif low in {"size_specification", "sizespecification"}:
                    if isinstance(value, dict):
                        add(value.get("name") or value.get("size") or value.get("value"))
                    else:
                        add(value)
                elif low in {"additionalproperty", "additional_properties"}:
                    props = value if isinstance(value, list) else [value]
                    for prop in props:
                        if isinstance(prop, dict):
                            label = str(prop.get("name") or prop.get("propertyID") or "").lower()
                            if "size" in label or "размер" in label:
                                add(prop.get("value") or prop.get("valueReference"))
                elif low in {"hasvariant", "offers", "itemlistelement"}:
                    walk(value)
    walk(obj)
    result = []
    for value in found:
        value = re.sub(r"\s+", " ", value).strip()
        if value not in result:
            result.append(value)
    return result

def parse_product(obj, page_url):
    offers = obj.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    price = offers.get("price") or offers.get("lowPrice")
    try:
        price = float(re.sub(r"[^0-9.]", "", str(price)))
    except Exception:
        return None
    name = str(scalar(obj.get("name"))).strip()
    brand = str(scalar(obj.get("brand"))).strip()
    sku = str(obj.get("sku") or obj.get("mpn") or obj.get("productID") or "").strip()
    images = obj.get("image") or []
    if isinstance(images, str):
        images = [images]
    images = [str(scalar(x)) for x in images if str(scalar(x)).startswith("https://")]
    if not name or not images:
        return None
    ident = sku or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return {
        "id": "pont-" + ident[:70],
        "source": "pont",
        "category": category_for(obj, name),
        "brand": brand or "Unknown",
        "name": name,
        "article": sku,
        "basePrice": price,
        "currency": "UZS",
        "images": list(dict.fromkeys(images))[:12],
        "sizes": extract_sizes(obj),
        "description": str(scalar(obj.get("description")))[:1500],
        "sourceUrl": page_url
    }

def sitemap_locations(url, seen=None):
    seen = seen or set()
    if url in seen:
        return []
    seen.add(url)
    try:
        raw, _ = fetch(url)
        root = ET.fromstring(raw)
    except Exception as exc:
        print("Cannot read sitemap:", url, exc)
        return []
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    if root.tag.endswith("sitemapindex"):
        result = []
        for loc in root.findall(".//sm:sitemap/sm:loc", ns):
            result.extend(sitemap_locations((loc.text or "").strip(), seen))
        return result
    return [(loc.text or "").strip() for loc in root.findall(".//sm:loc", ns) if loc.text]

def main():
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(urljoin(BASE + "/", "robots.txt"))
    try:
        rp.read()
    except Exception as exc:
        raise SystemExit("robots.txt could not be checked; stopping safely: " + str(exc))
    sm_url = urljoin(BASE + "/", "sitemap.xml")
    if not rp.can_fetch(UA, sm_url):
        raise SystemExit("robots.txt does not permit sitemap access; stopping.")
    urls = sitemap_locations(sm_url)
    host = urlparse(BASE).netloc
    product_urls = []
    for url in dict.fromkeys(urls):
        parsed = urlparse(url)
        if parsed.netloc == host and "/product/" in parsed.path and rp.can_fetch(UA, url):
            product_urls.append(url)
    total_urls = len(product_urls)
    product_urls = product_urls[BATCH_OFFSET:BATCH_OFFSET + BATCH_SIZE]
    print(f"Permitted product URLs found: {total_urls}; processing batch {BATCH_OFFSET + 1}-{BATCH_OFFSET + len(product_urls)}")
    rows, seen_ids = [], set()
    existing = []
    if os.path.exists(OUT):
        try:
            previous = open(OUT, encoding="utf-8").read()
            match = re.search(r"window\.GD_FEED\s*=\s*(\[.*\])\s*;?", previous, re.S)
            if match:
                existing = json.loads(match.group(1))
        except Exception as exc:
            print("Could not read previous feed:", exc)
    for index, url in enumerate(product_urls, 1):
        try:
            raw, kind = fetch(url)
            if "html" not in kind:
                continue
            parser = JsonLdScripts()
            parser.feed(raw.decode("utf-8", "replace"))
            for block in parser.blocks:
                try:
                    data = json.loads(block)
                except Exception:
                    continue
                for obj in products_in(data):
                    item = parse_product(obj, url)
                    if item and item["id"] not in seen_ids:
                        rows.append(item)
                        seen_ids.add(item["id"])
                        break
            if index % 20 == 0:
                print(f"Checked {index}/{len(product_urls)} pages; parsed {len(rows)} products")
        except Exception as exc:
            print("Skipped", url, exc)
        time.sleep(DELAY)
    previous_by_id = {item.get("id"): item for item in existing if isinstance(item, dict) and item.get("id")}
    full_sync = os.getenv("PONT_FULL_SYNC", "0").lower() in {"1", "true", "yes"}
    merged = {} if full_sync else dict(previous_by_id)
    for item in rows:
        prior = previous_by_id.get(item["id"], {})
        if not item.get("sizes") and prior.get("sizes"):
            item["sizes"] = prior["sizes"]
        if item.get("brand") in {"", "Unknown"} and prior.get("brand") not in {"", "Unknown", None}:
            item["brand"] = prior["brand"]
        merged[item["id"]] = {**prior, **item}
    final_rows = list(merged.values())
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write("// Generated from permitted public PONT product pages. Review before publishing.\n")
        handle.write("window.GD_FEED = " + json.dumps(final_rows, ensure_ascii=False, indent=2) + ";\n")
    print(f"Exported/retained {len(final_rows)} products; parsed {len(rows)} this batch; scanned {len(product_urls)} pages from offset {BATCH_OFFSET} of {total_urls}.")

if __name__ == "__main__":
    main()
