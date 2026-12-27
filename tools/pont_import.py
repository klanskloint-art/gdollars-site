#!/usr/bin/env python3
"""Conservative PONT.uz public-catalog exporter for G&Dllars.

Catalog commits are merged by product ID to preserve concurrent updates.

The workflow can import up to 5000 new unique products per run.

This tool only reads pages that PONT publicly exposes and permits in robots.txt.
It does not bypass login, CAPTCHA, bot checks, rate limits, or private APIs.
It exports Product JSON-LD fields to data/feed.js. Missing fields are not guessed.

Run from repository root:
  python tools/pont_import.py
Optional:
  PONT_DELAY=2.5 python tools/pont_import.py
"""
# Sequential queue kickoff: 5000 initial plus ten follow-up batches.\nimport json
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
BATCH_SIZE = max(1, int(os.getenv("PONT_BATCH_SIZE", "1000")))
REFRESH_EXISTING_ONLY = os.getenv("PONT_REFRESH_EXISTING_ONLY", "1").lower() in {"1", "true", "yes"}
BATCH_OFFSET_RAW = os.getenv("PONT_BATCH_OFFSET", "0").strip().lower()
AUTO_BATCH_OFFSET = BATCH_OFFSET_RAW == "auto"
BATCH_OFFSET = 0 if AUTO_BATCH_OFFSET else max(0, int(BATCH_OFFSET_RAW))
STATE_PATH = "data/pont-refresh-state.json"
MIN_PRODUCT_IMAGES = 1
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
        self.meta = {}
        self.images = []
        self.text_parts = []
        self.button_active = False
        self.button_parts = []
        self.button_labels = []
        self.sold_out_labels = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        tag = tag.lower()
        if tag == "meta":
            key = (attrs.get("property") or attrs.get("name") or attrs.get("itemprop") or "").lower()
            value = attrs.get("content")
            if key and value:
                self.meta.setdefault(key, value.strip())
        # Collect gallery images from public img/source/link and lazy-load attributes.
        image_keys = ("src", "data-src", "data-original", "data-lazy-src", "data-zoom-image", "data-image", "data-large-image", "data-full", "data-original-src", "href")
        if tag in {"img", "source", "a"}:
            for key in image_keys:
                value = attrs.get(key, "")
                if value.startswith("https://") and re.search(r"\.(?:jpe?g|png|webp|avif)(?:[?#]|$)", value, re.I):
                    self.images.append(value)
            for key in ("srcset", "data-srcset", "imagesrcset"):
                for candidate in attrs.get(key, "").split(","):
                    url = candidate.strip().split(" ")[0]
                    if url.startswith("https://"):
                        self.images.append(url)
        for key, value in attrs.items():
            if key.startswith("data-") and isinstance(value, str):
                for url in re.findall(r"https://[^\s\"<>]+", value):
                    url = url.rstrip("),;]")
                    if re.search(r"\.(?:jpe?g|png|webp|avif)(?:[?#]|$)", url, re.I):
                        self.images.append(url)
        for url in re.findall(r"url\((?:['\"]?)(https://[^)'\"]+)", attrs.get("style", ""), re.I):
            if re.search(r"\.(?:jpe?g|png|webp|avif)(?:[?#]|$)", url, re.I):
                self.images.append(url)
        if tag == "button":
            self.button_active, self.button_parts = True, []
            self.button_is_sold_out = (
                "disabled" in attrs
                or str(attrs.get("aria-disabled", "")).lower() == "true"
                or bool(re.search(r"(?:sold[-_ ]?out|out[-_ ]?of[-_ ]?stock|unavailable|disabled)", attrs.get("class", ""), re.I))
            )
            for key in ("aria-label", "title", "data-size", "value"):
                value = attrs.get(key, "")
                if value:
                    self.button_labels.append(value.strip())
        if tag == "script":
            self.active, self.parts = True, []
    def handle_data(self, data):
        if self.active:
            self.parts.append(data)
        if data.strip():
            self.text_parts.append(data.strip())
        if self.button_active:
            self.button_parts.append(data.strip())
    def handle_endtag(self, tag):
        if tag.lower() == "button" and self.button_active:
            value = " ".join(x for x in self.button_parts if x).strip()
            if value:
                self.button_labels.append(value)
                if getattr(self, "button_is_sold_out", False):
                    self.sold_out_labels.append(value)
            self.button_active = False
        if tag.lower() == "script" and self.active:
            value = "".join(self.parts).strip()
            if value:
                self.blocks.append(value)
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
        ("shoes", r"shoe|sneaker|trainer|footwear|boot|sandal|кроссов|ботин|обув|кед|air force|air jordan|dunk|samba|gazelle|campus|nite jogger|xt[- ]?(?:whisper|6|4)|speedcross|ultraboost|superstar|stan smith|574|530|2002r|990v|9060|2002r|gel[- ]?(?:1130|kayano|nyc)|novablast|vomero|pegasus|vomero"),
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

def gender_for(obj, name, description, category, sizes=None):
    """Return a conservative audience label using PONT's public product metadata."""
    candidates = []
    if isinstance(obj, dict):
        for key in ("gender", "audience", "targetGender", "target_gender",
                    "suggestedGender", "suggested_gender", "ageGroup", "age_group"):
            value = obj.get(key)
            if isinstance(value, dict):
                value = value.get("name") or value.get("value") or ""
            if isinstance(value, (str, int, float)):
                candidates.append(str(value))
    raw = " ".join(candidates).strip().casefold()
    if re.search(r"\b(women|woman|female|ladies|girls|女)\b|женск|для женщин", raw):
        return "women"
    if re.search(r"\b(men|man|male|gentlemen|boys|男)\b|мужск|для мужчин", raw):
        return "men"
    if re.search(r"\b(unisex|all genders|男女同款)\b|унисекс", raw):
        return "unisex"

    text = " ".join(str(x or "") for x in (name, description)).casefold()
    if re.search(r"\b(both men and women|men and women|unisex)\b|для мужчин и женщин|подходят как для мужчин, так и для женщин", text):
        return "unisex"
    women = bool(
        re.search(r"\b(womens?|woman|female|ladies|girls?)\b|женск|девочк", text)
        or re.search(r"\b(dress|dresses|skirt|skirts|bralette|sports bra|bra|bikini|swimsuit|maternity)\b|плать|юбк|бюстгальтер|купальник", text)
    )
    men = bool(
        re.search(r"\b(mens?|man|male|gentlemen|boys?)\b|мужск|мальчик", text)
        or re.search(r"\b(boxer briefs?|boxers|trunks|jockstrap)\b|мужские?\s+(трусы|боксеры|белье)", text)
    )
    if women and men:
        return "unisex"
    if women:
        return "women"
    if men:
        return "men"

    # A selected EU size in PONT's footwear title is a useful, conservative clue.
    # Do not classify overlapping sizes 40–41.5 by guess.
    if category == "shoes":
        match = re.search(r"размер\s*(\d{2}(?:[.,]\d)?)", str(name), re.I)
        if match:
            size = float(match.group(1).replace(",", "."))
            if size <= 39:
                return "women"
            if size >= 42:
                return "men"
    return "unisex"


def brand_from_name(name):
    known = [
        "New Balance", "Adidas Originals", "The North Face", "Under Armour",
        "U.S. Polo Assn.", "US Polo Assn", "Polo Ralph Lauren", "Ralph Lauren",
        "Hugo Boss", "Armani Exchange", "Emporio Armani", "Gant", "Tommy Jeans",
        "Tommy Hilfiger", "Calvin Klein", "Michael Kors", "A BATHING APE",
        "Stone Island", "Carhartt WIP", "Louis Vuitton", "Ralph Lauren",
        "Dr. Martens", "Birkenstock", "Timberland", "On Running",
        "Nike", "Jordan", "Adidas", "Puma", "Salomon", "Asics", "Skechers",
        "ANTA", "Converse", "Vans", "Reebok", "Zara", "Lacoste", "Levi's",
        "Guess", "Gucci", "Prada", "Coach", "New Era", "Uniqlo", "Loro Piana", "Versace", "Burberry", "Diesel", "Lacoste",
    ]
    title = re.sub(r"^[\W_]+", "", str(name or "").strip(), flags=re.UNICODE)
    folded = title.casefold()
    for brand in sorted(known, key=len, reverse=True):
        candidate = brand.casefold()
        if folded == candidate or folded.startswith(candidate + " ") or folded.startswith(candidate + "-"):
            return brand
    # Some catalogue titles start with a model or product type; match a whole brand token anywhere.
    for brand in sorted(known, key=len, reverse=True):
        if re.search(r"(?<![a-z0-9])" + re.escape(brand) + r"(?![a-z0-9])", title, re.I):
            return brand
    return "Unknown"

def unique_images(values):
    result = []
    for value in values or []:
        url = str(scalar(value)).strip()
        if url.startswith("https://") and url not in result:
            result.append(url)
    return result

def product_is_complete(item):
    # Optional fields may be absent on PONT; keep the product and preserve missing values.
    return bool(item.get("category") and item.get("name") and item.get("basePrice") and item.get("images"))


def apply_shared_public_size_price(item):
    """Apply the one public product price to listed sizes when PONT exposes no variant prices.

    This is explicitly marked as a shared product price, not a claim that PONT
    publishes different prices for each size. Never overwrite exact variant prices.
    """
    sizes = [str(size).strip() for size in (item.get("sizes") or []) if str(size).strip()]
    if not sizes or item.get("sizePrices"):
        return False
    try:
        price = float(item.get("basePrice") or 0)
    except (TypeError, ValueError):
        return False
    if price <= 0:
        return False
    currency = str(item.get("currency") or "UZS").upper()
    item["sizePrices"] = {size: {"price": price, "currency": currency} for size in sizes}
    item["sizePriceMode"] = "shared_public_price"
    return True


def existing_product_needs_refresh(item):
    """Refresh known PONT items; source-less legacy records are treated as PONT."""
    source = str(item.get("source") or "pont").lower()
    return source == "pont" and (bool(item.get("sourceUrl")) or not item.get("source"))

def extract_sizes(obj):
    """Collect explicit sizes from all nested public product variant data."""
    found = []
    def add(value):
        if isinstance(value, (str, int, float)):
            value = re.sub(r"\s+", " ", str(value)).strip()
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
            # PONT pages may nest variants under product attributes, SKU data,
            # JSON-LD offers, or framework state. Inspect every nested object,
            # but only collect values from explicitly size-named fields.
            for key, value in node.items():
                low = re.sub(r"[^a-z]", "", str(key).lower())
                if low in {"size", "sizevalue", "sizevalues", "sizes", "sizename", "sizelabel"}:
                    add(value)
                walk(value)
    walk(obj)
    result = []
    for value in found:
        if value not in result:
            result.append(value)
    return result

def extract_size_prices(obj):
    """Extract explicit size/price pairs from public product and variant JSON.

    PONT can expose variants in several shapes: size + offers.price, sizeValue +
    price, or named size/price fields. Only objects that contain both a
    recognizable size and an explicit numeric price are accepted.
    """
    result = {}
    size_keys = {
        "size", "sizevalue", "size_value", "sizename", "size_name",
        "sizelabel", "size_label", "variantname", "variant_name"
    }
    price_keys = {
        "price", "saleprice", "sale_price", "finalprice", "final_price",
        "currentprice", "current_price", "discountprice", "discount_price"
    }
    currency_keys = {"pricecurrency", "price_currency", "currency"}
    def clean_size(value):
        if isinstance(value, dict):
            value = value.get("name") or value.get("value") or value.get("@value")
        if not isinstance(value, (str, int, float)):
            return ""
        value = re.sub(r"\s+", " ", str(value)).strip()
        if not value or len(value) > 24 or value.lower() in {
            "one size", "onesize", "универсальный", "размер"
        }:
            return ""
        return value
    def numeric_price(value):
        if isinstance(value, dict):
            value = value.get("amount") or value.get("value")
        if value is None or isinstance(value, bool):
            return None
        try:
            parsed = float(re.sub(r"[^0-9.]", "", str(value)))
            return parsed if parsed > 0 else None
        except Exception:
            return None
    def walk(node):
        if isinstance(node, list):
            for child in node:
                walk(child)
            return
        if not isinstance(node, dict):
            return
        normalized = {re.sub(r"[^a-z_]", "", str(k).lower()): v for k, v in node.items()}
        size = ""
        for key in size_keys:
            if key in normalized:
                size = clean_size(normalized[key])
                if size:
                    break
        offers = node.get("offers") or node.get("offer") or node.get("priceSpecification") or {}
        offer_list = offers if isinstance(offers, list) else [offers]
        for offer in offer_list:
            if not isinstance(offer, dict):
                continue
            offer_norm = {re.sub(r"[^a-z_]", "", str(k).lower()): v for k, v in offer.items()}
            offer_size = size
            if not offer_size:
                for key in size_keys:
                    if key in offer_norm:
                        offer_size = clean_size(offer_norm[key])
                        if offer_size:
                            break
            raw_price = None
            for key in price_keys:
                if key in offer_norm:
                    raw_price = offer_norm[key]
                    if raw_price is not None:
                        break
            price = numeric_price(raw_price)
            if offer_size and price:
                currency = "UZS"
                for key in currency_keys:
                    if offer_norm.get(key):
                        currency = str(offer_norm[key]).upper()
                        break
                result[offer_size] = {"price": price, "currency": currency}
        # Some frontends store size and price side-by-side on each variant.
        if size:
            raw_price = None
            for key in price_keys:
                if key in normalized:
                    raw_price = normalized[key]
                    if raw_price is not None:
                        break
            price = numeric_price(raw_price)
            if price:
                currency = next(
                    (str(normalized[k]).upper() for k in currency_keys if normalized.get(k)),
                    "UZS"
                )
                result[size] = {"price": price, "currency": currency}
        for value in node.values():
            walk(value)
    walk(obj)
    return result

def find_values(node, names):
    values = []
    if isinstance(node, dict):
        for key, value in node.items():
            if str(key).lower() in names:
                if isinstance(value, (str, int, float)):
                    values.append(value)
                elif isinstance(value, list):
                    values.extend(x for x in value if isinstance(x, (str, int, float)))
            values.extend(find_values(value, names))
    elif isinstance(node, list):
        for value in node:
            values.extend(find_values(value, names))
    return values

def parse_page(parser, page_url):
    """Extract product data from JSON-LD, embedded public JSON and standard metadata."""
    candidates = []
    for block in parser.blocks:
        try:
            data = json.loads(block)
        except Exception:
            continue
        candidates.extend(products_in(data))
        if not candidates:
            candidates.extend(x for x in data if isinstance(x, dict)) if isinstance(data, list) else None
    for obj in candidates:
        item = parse_product(obj, page_url, parser.images)
        if item:
            # Product variants may be represented as nested public JSON rather than JSON-LD fields.
            # JSON-LD can describe only the currently selected variant while
            # the public product page exposes the complete size selector as buttons.
            # Merge both sources instead of letting a single JSON-LD size hide the
            # full list visible on the product page.
            button_sizes = [
                x.strip() for x in parser.button_labels
                if re.fullmatch(r"(?:\d{1,3}(?:[.,]\d+)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)", x.strip(), re.I)
            ]
            sizes = list(dict.fromkeys(extract_sizes(obj) + button_sizes))
            if sizes:
                item["sizes"] = sizes
                item["sizeDataVerified"] = True
            sold_out = [x for x in parser.sold_out_labels if re.fullmatch(r"(?:\d{1,3}(?:[.,]\d+)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)", x.strip(), re.I)]
            if sold_out:
                item["soldOut"] = list(dict.fromkeys(sold_out))
            elif sizes:
                item["soldOut"] = []
            size_prices = extract_size_prices(obj)
            if size_prices:
                item["sizePrices"] = size_prices
                item["sizePriceMode"] = "exact_variant"
            else:
                apply_shared_public_size_price(item)
            if product_is_complete(item):
                return item
    meta = parser.meta
    name = (meta.get("og:title") or meta.get("twitter:title") or meta.get("title") or "").strip()
    description = (meta.get("og:description") or meta.get("description") or "").strip()
    image = meta.get("og:image") or meta.get("twitter:image")
    images = unique_images(([image] if image else []) + parser.images)
    price_raw = (meta.get("product:price:amount") or meta.get("og:price:amount") or
                 meta.get("price") or meta.get("product:price"))
    currency = (meta.get("product:price:currency") or meta.get("og:price:currency") or "UZS").upper()
    try:
        price = float(re.sub(r"[^0-9.]", "", str(price_raw)))
    except Exception:
        price = None
    if not name or len(images) < MIN_PRODUCT_IMAGES or not price:
        return None
    clean_name = re.sub(r"\s*[|–—-]\s*(PONT.*)$", "", name, flags=re.I).strip()
    article = ""
    match = re.search(r"(?:артикул|article|sku)\s*[:#№]?\s*([A-Za-z0-9-]+)", " ".join(parser.text_parts), re.I)
    if match:
        article = match.group(1)
    item = {
        "id": "pont-" + (article or re.sub(r"[^a-z0-9]+", "-", clean_name.lower()).strip("-"))[:70],
        "source": "pont", "category": category_for({}, clean_name),
        "gender": gender_for({}, clean_name, description, category_for({}, clean_name)),
        "brand": brand_from_name(clean_name), "name": clean_name, "article": article,
        "basePrice": price, "currency": currency, "images": images[:30],
        "sizes": list(dict.fromkeys(x for x in parser.button_labels if re.fullmatch(r"(?:\d{1,3}(?:[.,]\d+)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)", x.strip(), re.I))), "description": description[:3000], "sourceUrl": page_url
    }
    if item.get("sizes"):
        item["sizeDataVerified"] = True
        apply_shared_public_size_price(item)
    sold_out = [x for x in parser.sold_out_labels if re.fullmatch(r"(?:\d{1,3}(?:[.,]\d+)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)", x.strip(), re.I)]
    if sold_out:
        item["soldOut"] = list(dict.fromkeys(sold_out))
    elif item.get("sizeDataVerified"):
        item["soldOut"] = []
    return item if product_is_complete(item) else None

def parse_product(obj, page_url, page_images=None):
    offers = obj.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    price = offers.get("price") or offers.get("lowPrice")
    try:
        price = float(re.sub(r"[^0-9.]", "", str(price)))
    except Exception:
        return None
    name = str(scalar(obj.get("name"))).strip()
    raw_brand = str(scalar(obj.get("brand"))).strip()
    brand = raw_brand if raw_brand and raw_brand.casefold() not in {"unknown", "n/a"} else brand_from_name(name)
    if brand.casefold() in {"adidas originals", "adidas"}:
        brand = "Adidas"
    if brand.casefold() == "asics":
        brand = "Asics"
    sku = str(obj.get("sku") or obj.get("mpn") or obj.get("productID") or "").strip()
    try:
        original = float(re.sub(r"[^0-9.]", "", str(offers.get("highPrice") or "")))
    except Exception:
        original = None
    raw_images = obj.get("image") or []
    if not isinstance(raw_images, list):
        raw_images = [raw_images]
    images = unique_images(raw_images + (page_images or []))
    if not name or len(images) < MIN_PRODUCT_IMAGES:
        return None
    ident = sku or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return {
        "id": "pont-" + ident[:70],
        "source": "pont",
        "category": category_for(obj, name + " " + str(scalar(obj.get("description")))),
        "brand": brand or "Unknown",
        "gender": gender_for(obj, name, str(scalar(obj.get("description"))), category_for(obj, name + " " + str(scalar(obj.get("description")))), extract_sizes(obj)),
        "name": name,
        "article": sku,
        "basePrice": price,
        "currency": str(offers.get("priceCurrency") or "UZS").upper(),
        "originalPrice": original if original and original > price else None,
        "discountPercent": round((1 - price / original) * 100, 2) if original and original > price else None,
        "images": images[:30],
        "sizes": extract_sizes(obj),
        "sizePrices": extract_size_prices(obj),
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

def distributed_product_urls(urls, start=0, batch_size=1):
    """Return a deterministic, evenly spread traversal of the full sitemap.

    The previous contiguous slice clustered imports around adjacent sitemap
    entries. PONT can group entries by brand/category, so walk the sitemap
    with a coprime stride to sample across the whole catalog in every batch.
    The start offset rotates the order between runs without narrowing the pool.
    """
    import math
    total = len(urls)
    if total < 2:
        return list(urls)
    stride = max(1, total // max(1, int(batch_size)))
    while math.gcd(stride, total) != 1:
        stride += 1
    origin = int(start) % total
    return [urls[(origin + index * stride) % total] for index in range(total)]


def main():
    global BATCH_OFFSET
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
    if AUTO_BATCH_OFFSET:
        try:
            with open(STATE_PATH, encoding="utf-8") as handle:
                state = json.load(handle)
            if int(state.get("total_urls", -1)) == total_urls:
                BATCH_OFFSET = int(state.get("next_offset", 0))
        except (OSError, ValueError, TypeError):
            BATCH_OFFSET = 0
    product_urls = distributed_product_urls(product_urls, BATCH_OFFSET, BATCH_SIZE)
    mode = "EXISTING products to refresh" if REFRESH_EXISTING_ONLY else "NEW unique products"
    print(f"Permitted product URLs found: {total_urls}; distributed start: {BATCH_OFFSET}; target: {BATCH_SIZE} {mode}")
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
    previous_by_id = {item.get("id"): item for item in existing if isinstance(item, dict) and item.get("id")}
    # Repair labels and migrate products with one public PONT price plus size options.
    # The same published price is attached to each size and explicitly marked shared;
    # we do not fabricate size-specific price differences.
    for item in previous_by_id.values():
        if item.get("source") == "pont" and not item.get("sizePrices"):
            apply_shared_public_size_price(item)
        if str(item.get("source") or "").lower() == "pont" and not item.get("gender"):
            item["gender"] = gender_for(
                {}, item.get("name", ""), item.get("description", ""),
                item.get("category", ""), item.get("sizes") or []
            )
        title = item.get("name", "")
        if not item.get("brand") or str(item.get("brand")).casefold() in {"unknown", "n/a"}:
            item["brand"] = brand_from_name(title)
        if item.get("category") in {"", None, "accessories"}:
            item["category"] = category_for({}, title + " " + str(item.get("description", "")))
    existing_pont_ids = {key for key, value in previous_by_id.items() if value.get("source") == "pont"}
    def canonical_url(value):
        parsed = urlparse(str(value or ""))
        return (parsed.netloc.lower(), parsed.path.rstrip("/")) if parsed.netloc and parsed.path else None
    existing_by_url = {canonical_url(value.get("sourceUrl")): value for value in previous_by_id.values() if canonical_url(value.get("sourceUrl"))}
    skipped_complete = 0
    scanned = 0
    for url in product_urls:
        if len(rows) >= BATCH_SIZE:
            break
        scanned += 1
        known = existing_by_url.get(canonical_url(url))
        # In new-product mode, skip known PONT URLs before fetching them.
        # This keeps the batch target reserved for genuinely new catalog IDs.
        if not REFRESH_EXISTING_ONLY and known:
            continue
        if REFRESH_EXISTING_ONLY and not known:
            continue
        if known and not existing_product_needs_refresh(known):
            skipped_complete += 1
            if scanned % 20 == 0:
                print(f"Checked {scanned}/{total_urls} pages; found {len(rows)}/{BATCH_SIZE} new products; skipped {skipped_complete} already-complete products")
            continue
        try:
            raw, kind = fetch(url)
            if "html" not in kind:
                continue
            parser = JsonLdScripts()
            parser.feed(raw.decode("utf-8", "replace"))
            item = parse_page(parser, url)
            # Include both new products and known products explicitly selected for
            # refresh (currently missing public size-to-price mappings).
            if item and known and existing_product_needs_refresh(known):
                # Keep the original catalogue ID; a PONT page SKU may have changed.
                item["id"] = known["id"]
                if item["id"] not in seen_ids:
                    rows.append(item)
                    seen_ids.add(item["id"])
            elif item and not REFRESH_EXISTING_ONLY and item["id"] not in previous_by_id and item["id"] not in seen_ids:
                rows.append(item)
                seen_ids.add(item["id"])
            if scanned % 20 == 0:
                print(f"Checked {scanned}/{total_urls} pages; found {len(rows)}/{BATCH_SIZE} new products")
        except Exception as exc:
            print("Skipped", url, exc)
        time.sleep(DELAY)
    full_sync = os.getenv("PONT_FULL_SYNC", "0").lower() in {"1", "true", "yes"}
    merged = {} if full_sync else dict(previous_by_id)
    for item in rows:
        prior = previous_by_id.get(item["id"], {})
        combined = dict(prior)
        for key, value in item.items():
            if value not in (None, "", [], {}):
                if key == "images":
                    fresh_gallery = unique_images(value)
                    old_gallery = unique_images(prior.get(key) or [])
                    combined[key] = fresh_gallery[:30] if len(fresh_gallery) >= 3 else list(dict.fromkeys(fresh_gallery + old_gallery))[:30]
                elif key == "sizes":
                    combined[key] = list(dict.fromkeys(value)) if item.get("sizeDataVerified") else list(dict.fromkeys((prior.get(key) or []) + value))
                elif key == "sizePrices":
                    combined[key] = dict(value) if item.get("sizeDataVerified") else {**(prior.get(key) or {}), **value}
                elif key == "soldOut":
                    combined[key] = list(dict.fromkeys(str(x) for x in value))
                else:
                    combined[key] = value
        combined.pop("sizeDataVerified", None)
        merged[item["id"]] = combined
    final_rows = list(merged.values())
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        handle.write("// Generated from permitted public PONT product pages. Review before publishing.\n")
        handle.write("window.GD_FEED = " + json.dumps(final_rows, ensure_ascii=False, indent=2) + ";\n")
    refreshed = sum(1 for item in rows if item.get("id") in previous_by_id)
    added = len(rows) - refreshed
    brand_counts = {}
    category_counts = {}
    for item in rows:
        brand = str(item.get("brand") or "Unknown").strip() or "Unknown"
        category = str(item.get("category") or "other").strip() or "other"
        brand_counts[brand] = brand_counts.get(brand, 0) + 1
        category_counts[category] = category_counts.get(category, 0) + 1
    print(f"Batch brand distribution: {json.dumps(brand_counts, ensure_ascii=False, sort_keys=True)}")
    print(f"Batch category distribution: {json.dumps(category_counts, ensure_ascii=False, sort_keys=True)}")
    gallery_3plus = sum(1 for item in final_rows if len(unique_images(item.get("images") or [])) >= 3)
    gender_counts = {}
    for item in final_rows:
        gender = str(item.get("gender") or "missing")
        gender_counts[gender] = gender_counts.get(gender, 0) + 1
    if AUTO_BATCH_OFFSET:
        import math
        stride = max(1, total_urls // max(1, BATCH_SIZE))
        while total_urls > 1 and math.gcd(stride, total_urls) != 1:
            stride += 1
        next_offset = 0 if scanned >= total_urls else (BATCH_OFFSET + BATCH_SIZE * stride) % max(1, total_urls)
        os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
        with open(STATE_PATH, "w", encoding="utf-8") as handle:
            json.dump({"total_urls": total_urls, "next_offset": next_offset,
                       "last_scanned": scanned, "last_refreshed": refreshed,
                       "gallery_3plus": gallery_3plus, "updated_at": int(time.time())},
                      handle, ensure_ascii=False, indent=2)
        print(f"PONT_REFRESH_CURSOR next_offset={next_offset} total_urls={total_urls}")
    print(f"Exported/retained {len(final_rows)} products; refreshed {refreshed} existing products; added {added} new products; skipped {skipped_complete} already-complete product pages; scanned {scanned} pages of {total_urls}.")
    print(f"Products with 3+ distinct images: {gallery_3plus}/{len(final_rows)}; gender labels: {json.dumps(gender_counts, ensure_ascii=False, sort_keys=True)}")

if __name__ == "__main__":
    main()
