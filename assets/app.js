(function () {
  "use strict";

  const CFG = window.GD_CONFIG;
  const I18N = window.GD_I18N;
  const art = window.GD_ART;
  const CATS = ["shoes", "watches", "bags", "caps", "beanies", "eyewear", "belts", "luggage", "accessories", "hoodies", "tshirts", "pants", "shorts", "jackets", "coats", "beanies", "socks", "underwear", "bras"];
  const PONT_VARIANT_API = "https://avenue-pont-price-api.onrender.com";
  const PONT_VARIANT_CACHE_MS = 30 * 60 * 1000;
  const PONT_VARIANT_REQUESTS = new Map();
  const ACC = ["watches", "bags", "caps", "beanies", "eyewear", "belts", "luggage", "accessories"];          // separate "Аксессуары" department
  const WEAR = c => !ACC.includes(c);
  const CAT_COLORS = {
    shoes: "#F4F4EF", watches: "#C9C7C1", accessories: "#8A6040", bags: "#8A6040", caps: "#24304A", eyewear: "#1E1E1E", belts: "#5A3E2B", luggage: "#9A9D9B", hoodies: "#8E9290", shorts: "#B8895A", tshirts: "#2F6F4F", pants: "#3B4A6B", jackets: "#24342D", coats: "#B8895A",
    beanies: "#E2B23A", socks: "#F4F4EF", underwear: "#3A3A3A", bras: "#C9B2A1"
  };
  const NAV = [
    ["catalog", "nav_catalog"], ["brands", "nav_brands"], ["catalog-shoes", "cat_shoes"], ["catalog-hoodies", "cat_hoodies"], ["catalog-tshirts", "cat_tshirts"],
    ["catalog-jackets", "cat_jackets"], ["link", "nav_link"], ["favorites", "nav_favs"], ["orders", "nav_orders"], ["delivery", "nav_delivery"], ["contacts", "nav_contacts"]
  ];

  const ICON = {
    search: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4-4"/></svg>',
    bag: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 8h15l1 13h-17l1-13Z"/><path d="M8.5 8V6a3.5 3.5 0 0 1 7 0v2"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M21 4 3 11l7 2 2 7z"/><path d="m10 13 4-4"/></svg>',
    mail: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>'
  };

  const storage = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { }
    }
  };

  // base price × (1 + category markup) × rate of its currency, rounded up to roundTo
  function retailPrice(category, amount, currency) {
    const markup = typeof CFG.markups[category] === "number" ? CFG.markups[category] : (ACC.includes(category) ? CFG.markups.accessories : undefined);
    const rate = currency ? (CFG.rates || {})[String(currency).toUpperCase()] : CFG.cnyToUzs;
    if (typeof markup !== "number" || typeof amount !== "number" || !(amount > 0) || !(rate > 0)) return null;
    return Math.ceil((amount * (1 + markup) * rate) / CFG.roundTo) * CFG.roundTo;
  }

  // official retail − belowRetail, floored at Poizon cost + minMarginOverPoizon
  function officialBased(p) {
    const pr = CFG.pricing, usd = (CFG.rates || {}).USD;
    if (!pr || !(p.retailUsd > 0) || !(usd > 0)) return null;
    const target = p.retailUsd * usd * (1 - (pr.belowRetail || 0));
    const floor = p.dewuCny > 0 ? p.dewuCny * CFG.cnyToUzs * (1 + (pr.minMarginOverPoizon || 0)) : 0;
    return Math.ceil(Math.max(target, floor) / CFG.roundTo) * CFG.roundTo;
  }

  function accSub(p) {
    const n = (p.name || "").toLowerCase();
    if (p.category === "beanies" && /\bcap\b|bucket|кепк|панам/.test(n)) return "caps";
    if (p.category !== "accessories") return p.category;
    if (/cabin|luggage|suitcase|trolley|чемодан/.test(n)) return "luggage";
    if (/sunglass|wayfarer|glasses|eyewear|очки/.test(n)) return "eyewear";
    if (/belt|wallet|cardholder|card holder|ремень|кошел/.test(n)) return "belts";
    if (/cap\b|hat\b|bucket|кепк|панам/.test(n)) return "caps";
    if (/bag|backpack|tote|duffel|crossbody|shoulder|waist|pouch|сумк|рюкзак/.test(n)) return "bags";
    return "accessories";
  }
  // Real Poizon imports replace generated look-alikes of the same brand + model.
  const POIZON_ITEMS = window.GDPoizon ? window.GDPoizon.storeItems() : [];
  const PZ_KEYS = new Set(POIZON_ITEMS.map(p => (p.brand + "|" + p.name).toLowerCase()));
  // Saved Poizon data (photos, sizes, stock, price) — applied before prices are computed.
  const applyPP = p => {
    const d = (window.GD_PP || {})[p.id];
    if (!d) return p;
    return Object.assign({}, p, {
      images: d.images && d.images.length ? d.images : p.images,
      sizes: d.sizes && d.sizes.length ? d.sizes : p.sizes,
      sizeCny: d.sizeCny || p.sizeCny, soldOut: d.soldOut || p.soldOut,
      dewuCny: d.minCny > 0 ? d.minCny : p.dewuCny, spuId: d.spuId, article: p.article || d.article, est: false, live: true
    });
  };
  const isReal = p => !!((window.GD_PP || {})[p.id] || (p.images && p.images.length));
  const PZCAT = (window.GD_PZCAT || []).map(p => Object.assign({ gender: "unisex", tags: [], live: true }, p, { noPrice: !(p.dewuCny > 0) }));
  const BASE_ITEMS = (window.GD_PRODUCTS || []).filter(p => !(p.est && PZ_KEYS.has((p.brand + "|" + p.name).toLowerCase())))
    .filter(p => !CFG.onlyReal || isReal(p));
  function inferCatalogBrand(p) {
    if (p.brand && p.brand !== "Unknown") return p.brand;
    const n = [p.name, p.description, p.article, p.sourceUrl].filter(Boolean).join(" ");
    const rules = [
      ["New Balance", /new balance|\bNB\s?(?:530|550|574|2002|1906|9060|990|991|993|327|480)\b/i],
      ["adidas Originals", /adidas originals|samba|gazelle|campus(?: 00s)?|spezial|handball spezial/i],
      ["Adidas", /\badidas\b|ultraboost|superstar|stan smith|forum low/i],
      ["Nike", /\bnike\b|air force 1|af1|dunk low|dunk high|air max|p-6000|vomero|cortez|tech fleece|heritage 20l/i],
      ["Jordan", /\bair jordan\b|\bjordan\b|jumpman|jordan travel/i],
      ["Salomon", /\bsalomon\b|xt[- ]?(?:6|4|wing)/i], ["Puma", /\bpuma\b|speedcat|suede classic/i],
      ["ASICS", /\basics\b|gel[- ]?(?:1130|kayano|nyc|venture)/i], ["Converse", /\bconverse\b|chuck taylor/i],
      ["Vans", /\bvans\b|old skool|sk8-hi/i], ["Reebok", /\breebok\b|club c|classic leather/i],
      ["Uniqlo", /\buniqlo\b/i], ["A BATHING APE", /a bathing ape|\bbape\b/i],
      ["Stone Island", /stone island/i], ["Gucci", /\bgucci\b/i], ["Prada", /\bprada\b/i],
      ["Coach", /\bcoach\b/i], ["Louis Vuitton", /louis vuitton|\blv\b/i],
      ["Michael Kors", /michael kors/i], ["Carhartt WIP", /carhartt/i], ["New Era", /new era/i],
      ["The North Face", /the north face|\btnf\b/i], ["Arc'teryx", /arc'teryx|arcteryx/i],
      ["Burberry", /burberry/i], ["Balenciaga", /balenciaga/i], ["Dior", /\bdior\b/i],
      ["Fendi", /\bfendi\b/i], ["Lacoste", /lacoste/i], ["Under Armour", /under armour/i],
      ["Hugo Boss", /hugo boss/i], ["Tommy Hilfiger", /tommy hilfiger/i], ["Ralph Lauren", /ralph lauren|polo ralph/i]
    ];
    const hit = rules.find(([, re]) => re.test(n));
    return hit ? hit[0] : (p.brand || "Unknown");
  }
  function inferCatalogCategory(p) {
    // Use every public product text field: imported titles can omit the garment type
    // from the title while describing it in the public description/article.
    const n = [p.name, p.description, p.article, p.category].filter(Boolean).join(" ").toLowerCase();
    const brand = String(p.brand || "").toLowerCase();
    const rules = [
      // Footwear first: "Nite Jogger" is a shoe model, not a pair of jogger trousers.
      ["shoes", /\b(shoes?|sneakers?|boots?|sandals?|trainers?|air force|air jordan|dunk|samba|gazelle|campus|xt[- ]?[0-9]|speedcat|574|530|2002r|nite jogger|ultraboost|superstar|stan smith|forum low|gel[- ]?(?:1130|kayano|nyc)|990v[0-9])\b|кроссов|кед|обувь|ботин|сандал|тапоч|шлепан/i],
      ["backpacks", /\b(backpack|rucksack)\b|рюкзак/i],
      ["bags", /\b(bag|tote|duffel|crossbody|shoulder bag|handbag|purse)\b|сумк/i],
      ["jackets", /\b(jacket|windbreaker|puffer|bomber|track jacket)\b|куртк|ветров|пуховик|бомбер/i],
      ["coats", /\b(coat|trench|overcoat|parka)\b|пальто|парка/i],
      ["pants", /\b(pants|trousers?|jeans|sweatpants|track pants|jogger pants|cargo pants|leggings)\b|джинс|брюк|штаны/i],
      ["shorts", /\bshorts\b|шорт/i],
      ["hoodies", /\b(hoodie|sweatshirt|pullover)\b|худи|толстов|свитшот/i],
      ["tshirts", /\b(t-?shirt|tee shirt|tee|polo)\b|футболк|поло/i],
      ["socks", /\bsocks?\b|носк/i],
      ["underwear", /\b(underwear|briefs|boxers?)\b|белье|трусы/i],
      ["caps", /\b(cap|hat|beanie|bucket hat)\b|кепк|панам|шапк/i],
      ["watches", /\bwatch(es)?\b|часы/i],
      ["eyewear", /\b(sunglasses|eyewear|glasses)\b|очки/i],
      ["belts", /\b(belt|wallet|cardholder|card holder)\b|ремень|кошел/i]
    ];
    const hit = rules.find(([, re]) => re.test(n));
    if (hit) return hit[0];
    // Brand/model clue for shoe titles such as "Nite Jogger" with sparse metadata.
    if (/adidas|nike|jordan|new balance|asics|salomon|puma|reebok|converse|vans/.test(brand) && /\b(jogger|runner|running|trainer)\b/.test(n)) return "shoes";
    return p.category;
  }
  const PRODUCTS = POIZON_ITEMS.concat(PZCAT).concat(BASE_ITEMS).concat(window.GD_FEED || []).map(applyPP).map(p => Object.assign({}, p, { brand: inferCatalogBrand(p), gender: p.gender || (p.source === "pont" ? "unisex" : p.gender), category: (window.GD_FEED_CATEGORY_OVERRIDES || {})[p.id] || accSub(Object.assign({}, p, { category: inferCatalogCategory(p) })) }))
    .filter(p => !/^unk(?:n)?own$/i.test(String(p.brand || "").trim()))
    .map((p, i) => Object.assign({}, p, {
      price: p.source === "pont" && typeof p.basePrice === "number" ? (String(p.currency || "UZS").toUpperCase() === "UZS" ? p.basePrice : Math.ceil((p.basePrice * ((CFG.rates || {})[String(p.currency).toUpperCase()] || 0)) / CFG.roundTo) * CFG.roundTo || null) : (officialBased(p) || (typeof p.basePrice === "number" ? retailPrice(p.category, p.basePrice, p.currency) : retailPrice(p.category, p.dewuCny))),
      order: i, tags: p.tags || [], images: p.images || [], sizes: p.sizes && p.sizes.length ? p.sizes : (p.source === "pont" ? [] : ["One size"])
    }))
    .map(p => {
      const sale = CFG.sale || {};
      const pct = Number(p.sale || sale[p.id] || sale[p.brand] || sale[p.category] || 0);
      if (!(pct > 0 && pct < 90) || p.price === null) return p;
      return Object.assign(p, { oldPrice: p.price, salePct: pct, price: Math.ceil(p.price * (1 - pct / 100) / CFG.roundTo) * CFG.roundTo });
    })
    .map(p => {
      // Seed these four test cards with the latest browser-verified PONT pairs.
      // Verified local size/price pairs are immediately usable; no slow API refresh is needed for these test cards.
      const pontOverride = (window.GD_PONT_VARIANT_OVERRIDES || {})[p.id];
      if (["pont-156504542", "pont-628329117", "pont-642919133", "pont-627022554"].includes(p.id)) {
        if (pontOverride && Array.isArray(pontOverride.variants)) {
          p.sizePrices = {};
          pontOverride.variants.forEach(v => {
            if (v && v.verified === true && Number(v.price) > 0) {
              p.sizePrices[String(v.size)] = { price: Number(v.price), currency: "UZS", verified: true };
            }
          });
          p.sizes = pontOverride.variants.map(v => String(v.size));
          p.sizePriceMode = "exact_variant";
          p.defaultSize = String(pontOverride.defaultSize || p.sizes[0] || "");
          p.pontVerifiedCount = pontOverride.variants.length;
          const defaultPrice = p.sizePrices[p.defaultSize];
          if (defaultPrice) p.price = defaultPrice.price;
        } else {
          p.sizePrices = {};
          p.pontVerifiedCount = 0;
        }
        p.pontVariantsLoaded = !!(pontOverride && Array.isArray(pontOverride.variants) && pontOverride.variants.some(v => v && v.verified === true && Number(v.price) > 0));
        p.pontVariantError = !p.pontVariantsLoaded;
        delete p.oldPrice;
        delete p.salePct;
      }
      return p;
    })
    .filter(p => {
      // Temporarily hide PONT products until a real positive public price is available.
      if (p.source === "pont" && !(Number(p.price) > 0)) {
        console.warn("[Madison & Co] Temporarily hidden PONT product without a valid price:", p.id);
        return false;
      }
      if (!(Number(p.price) > 0)) {
        console.warn("[Madison & Co] Temporarily hidden product without a positive price:", p.id);
        return false;
      }
      return true;
    })
    .filter(p => Array.isArray(p.images) && p.images.some(src => typeof src === "string" && (src.trim().startsWith("https://") || src.trim().startsWith("http://"))));
  const byId = Object.fromEntries(PRODUCTS.map(p => [p.id, p]));
  // Load the large imported feed only after the storefront's first screen is painted.
  // The app can open immediately with its built-in catalogue, then merge the imported feed.
  window.__avenueAppendFeed = async function (feed, options) {
    options = options || {};
    if (!Array.isArray(feed) || (!feed.length && options.final === false)) return;
    if (window.__avenueFeedProcessing) return window.__avenueFeedProcessing;
    window.__avenueFeedProcessing = (async () => {
      const batchSize = 250;
      const sale = CFG.sale || {};
      const pontIds = new Set(["pont-156504542", "pont-628329117", "pont-642919133", "pont-627022554"]);
      let added = 0;
      // Transform and merge small batches, yielding to the browser between batches.
      // This keeps tab changes and taps responsive while the imported catalogue is processed.
      for (let start = 0; start < feed.length; start += batchSize) {
        const batch = feed.slice(start, start + batchSize);
        for (let i = 0; i < batch.length; i++) {
          let p = applyPP(batch[i]);
          p = Object.assign({}, p, {
            brand: inferCatalogBrand(p),
            gender: p.gender || (p.source === "pont" ? "unisex" : p.gender),
            category: (window.GD_FEED_CATEGORY_OVERRIDES || {})[p.id] || accSub(Object.assign({}, p, { category: inferCatalogCategory(p) }))
          });
          if (/^unk(?:n)?own$/i.test(String(p.brand || "").trim())) continue;
          const price = p.source === "pont" && typeof p.basePrice === "number"
            ? (String(p.currency || "UZS").toUpperCase() === "UZS" ? p.basePrice : Math.ceil((p.basePrice * ((CFG.rates || {})[String(p.currency).toUpperCase()] || 0)) / CFG.roundTo) * CFG.roundTo || null)
            : (officialBased(p) || (typeof p.basePrice === "number" ? retailPrice(p.category, p.basePrice, p.currency) : retailPrice(p.category, p.dewuCny)));
          p = Object.assign(p, {
            price,
            order: PRODUCTS.length,
            tags: p.tags || [],
            images: p.images || [],
            sizes: p.sizes && p.sizes.length ? p.sizes : (p.source === "pont" ? [] : ["One size"])
          });
          const pct = Number(p.sale || sale[p.id] || sale[p.brand] || sale[p.category] || 0);
          if (pct > 0 && pct < 90 && p.price !== null) {
            p.oldPrice = p.price;
            p.salePct = pct;
            p.price = Math.ceil(p.price * (1 - pct / 100) / CFG.roundTo) * CFG.roundTo;
          }
          const pontOverride = (window.GD_PONT_VARIANT_OVERRIDES || {})[p.id];
          if (pontIds.has(p.id)) {
            if (pontOverride && Array.isArray(pontOverride.variants)) {
              p.sizePrices = {};
              pontOverride.variants.forEach(v => {
                if (v && v.verified === true && Number(v.price) > 0) p.sizePrices[String(v.size)] = { price: Number(v.price), currency: "UZS", verified: true };
              });
              p.sizes = pontOverride.variants.map(v => String(v.size));
              p.sizePriceMode = "exact_variant";
              p.defaultSize = String(pontOverride.defaultSize || p.sizes[0] || "");
              p.pontVerifiedCount = pontOverride.variants.length;
              const defaultPrice = p.sizePrices[p.defaultSize];
              if (defaultPrice) p.price = defaultPrice.price;
            } else {
              p.sizePrices = {};
              p.pontVerifiedCount = 0;
            }
            p.pontVariantsLoaded = !!(pontOverride && Array.isArray(pontOverride.variants) && pontOverride.variants.some(v => v && v.verified === true && Number(v.price) > 0));
            p.pontVariantError = !p.pontVariantsLoaded;
            delete p.oldPrice;
            delete p.salePct;
          }
          if (!(Number(p.price) > 0)) continue;
          if (!Array.isArray(p.images) || !p.images.some(src => typeof src === "string" && (src.trim().startsWith("https://") || src.trim().startsWith("http://")))) continue;
          if (!p.id || byId[p.id]) continue;
          p.order = PRODUCTS.length;
          PRODUCTS.push(p);
          byId[p.id] = p;
          added++;
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      // As soon as the first usable products arrive, replace the temporary
      // white loading surface. Do not wait for the entire large feed to finish.
      if (PRODUCTS.length && !window.__avenueFeedFirstBatchReady) {
        window.__avenueFeedFirstBatchReady = true;
        homeViewCache.clear();
        state.keepScroll = true;
        state.keepFilters = true;
        rerender();
      }
      if (options.final !== false) {
        window.__avenueFeedReady = true;
        homeViewCache.clear();
        state.keepScroll = true;
        state.keepFilters = true;
        rerender();
      }
      return added;
    })();
    try { return await window.__avenueFeedProcessing; }
    finally { window.__avenueFeedProcessing = null; }
  };

  // Price per size, like on Poizon: common sizes cost the base price, rare ones a bit more.
  // Exact per-size Poizon prices can be given per product as sizeCny: { "40": 689, "45": 799 }.
  const APP_F = { XXS: 1.08, XS: 1.05, S: 1, M: 1, L: 1, XL: 1.04, XXL: 1.08, XXXL: 1.12, "2XL": 1.08, "3XL": 1.12 };
  function sizeFactor(p, z) {
    if (!z || !p.sizes || p.sizes.length < 2) return 1;
    const key = String(z).toUpperCase().trim();
    if (APP_F[key]) return APP_F[key];
    const n = parseFloat(String(z).replace(",", ".").replace(/^W/i, ""));
    if (isNaN(n)) return 1;
    if (/^W/i.test(String(z))) return n <= 28 ? 1.03 : n >= 36 ? 1.05 : 1;
    if (p.category === "shoes" && n >= 30 && n <= 50) {
      const d = n < 38 ? 38 - n : n > 43 ? n - 43 : 0;
      return 1 + 0.035 * d;
    }
    return 1;
  }
  function isPoizonPriced(p) {
    return !!(p && (p.spuId || p.sizeCny || p.source === "poizon" || p.source === "Poizon"));
  }
  function priceAt(p, z) {
    if (!p) return null;
    if (p.source === "pont") {
      const entry = z && p.sizePrices && p.sizePrices[String(z)];
      if (!entry || !(Number(entry.price) > 0)) return null;
      const currency = String(entry.currency || p.currency || "UZS").toUpperCase();
      const rate = currency === "UZS" ? 1 : Number((CFG.rates || {})[currency] || 0);
      // PONT already returns final UZS prices. Do not apply retail markup or rounding.
      return rate > 0 ? Number(entry.price) * rate : null;
    }
    if (isPoizonPriced(p)) {
      const cost = z && p.sizeCny && Number(p.sizeCny[String(z)]);
      if (!(cost > 0)) return null;
      let v = retailPrice(p.category, cost);
      if (v && p.salePct) v = Math.ceil(v * (1 - p.salePct / 100) / CFG.roundTo) * CFG.roundTo;
      return v || null;
    }
    if (z && p.sizeCny && p.sizeCny[z] > 0) {
      let v = retailPrice(p.category, p.sizeCny[z]);
      if (v && p.salePct) v = Math.ceil(v * (1 - p.salePct / 100) / CFG.roundTo) * CFG.roundTo;
      if (v) return v;
    }
    const f = sizeFactor(p, z);
    return f === 1 ? p.price : Math.ceil(p.price * f / CFG.roundTo) * CFG.roundTo;
  }
  // Sizes not available on Poizon right now: product field soldOut: ["36", "45"] or config.soldOut: { "s1": ["36"] }.
  const isSoldOut = (p, z) => !!((p.soldOut && p.soldOut.map(String).includes(String(z))) || ((CFG.soldOut || {})[p.id] || []).map(String).includes(String(z)));
  const hasSizePrices = p => !!(p && p.sizes && p.sizes.some(z => { const entry = p.sizePrices && p.sizePrices[String(z)]; return entry && Number(entry.price) > 0; }));

  function pontSourceProductId(p) {
    const url = String((p && p.sourceUrl) || "");
    const match = url.match(/\/product\/(\d+)(?:[/?#]|$)/i);
    if (match) return match[1];
    const article = String((p && (p.article || p.sku)) || "");
    return /^\d{4,12}$/.test(article) ? article : "";
  }

  function applyPontVariantData(p, data) {
    const variants = (Array.isArray(data && data.variants) ? data.variants : [])
      .filter(v => v && v.verified === true && String(v.size || "").trim() && Number(v.price) > 0);
    const factor = Number(CFG.pontPriceFactor);
    if (!(factor > 0)) throw new Error("Invalid PONT price factor");

    const map = Object.assign({}, p.sizePrices || {});
    const normalized = [];
    variants.forEach(v => {
      const size = String(v.size).trim().replace(",", ".");
      const currency = String(v.currency || data.currency || "UZS").toUpperCase();
      const rate = currency === "UZS" ? 1 : Number((CFG.rates || {})[currency] || 0);
      const sourcePrice = Number(v.price) * rate;
      if (!(sourcePrice > 0) || !(rate > 0)) return;
      map[size] = { price: sourcePrice, currency: "UZS", verified: true };
      normalized.push({ size: size, sourcePrice: sourcePrice, retailPrice: sourcePrice });
    });

    const sourceSizes = (Array.isArray(data && data.sizes) ? data.sizes : [])
      .map(z => String(z).trim().replace(",", "."))
      .filter(z => z && /^(?:\d{2,3}(?:\.\d)?|XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL)$/i.test(z));
    const allSizes = Array.from(new Set(sourceSizes.concat(normalized.map(v => v.size))));
    if (!normalized.length && !allSizes.length) throw new Error("PONT returned neither verified prices nor size list");

    p.sizePrices = map;
    p.sizes = allSizes;
    p.sizePriceMode = "exact_variant";
    p.pontVerifiedCount = normalized.length;
    p.pontVariantsLoaded = !!(data && data.complete === true && normalized.length > 0);
    p.pontVariantError = normalized.length === 0;

    if (normalized.length) {
      const cheapest = normalized.slice().sort((a, b) => a.sourcePrice - b.sourcePrice)[0];
      const defaultVariant = p.defaultSize
        ? normalized.find(v => String(v.size) === String(p.defaultSize))
        : null;
      // Keep the card's starting price tied to its displayed default size,
      // while each selectable size still uses its own exact PONT price.
      p.price = (defaultVariant || cheapest).sourcePrice;
      p.oldPrice = null;
      delete p.salePct;
    }

    if (state.sizes && state.sizes[p.id] && !allSizes.includes(String(state.sizes[p.id]))) {
      delete state.sizes[p.id];
    }
    return normalized.length;
  }

  function preparePontVariantData(p) {
    if (!p || p.source !== "pont" || p.pontVariantsLoaded) return;
    const productId = pontSourceProductId(p);
    if (!productId) {
      p.pontVariantError = true;
      return;
    }

    const cacheKey = "gd_pont_variants_v3_" + productId;
    if (!p._pontCacheChecked) {
      p._pontCacheChecked = true;
      const cached = storage.get(cacheKey, null);
      if (cached && cached.data && Number(cached.savedAt) > Date.now() - PONT_VARIANT_CACHE_MS) {
        try {
          applyPontVariantData(p, cached.data);
          return;
        } catch (e) { /* discard stale or malformed cache and ask PONT again */ }
      }
    }

    if (p._pontFetchStarted || PONT_VARIANT_REQUESTS.has(productId)) return;
    p._pontFetchStarted = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 110000);
    const request = fetch(PONT_VARIANT_API + "/api/products/" + encodeURIComponent(productId) + "/variants", {
      method: "GET",
      cache: "no-store",
      mode: "cors",
      signal: controller.signal
    })
      .then(response => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(data => {
        const count = applyPontVariantData(p, data);
        if (data && data.complete === true) {
          storage.set(cacheKey, { savedAt: Date.now(), data: data });
        }
        p.pontVariantError = !p.pontVariantsLoaded;
        if (location.hash === "#p-" + p.id) rerender();
        return count;
      })
      .catch(error => {
        p.pontVariantError = true;
        const status = $("#pontVariantStatus");
        if (status) status.textContent = state.lang === "ru"
          ? "PONT пока не подтвердил цены. Размеры временно недоступны."
          : "PONT has not confirmed the prices yet. Sizes are temporarily unavailable.";
      })
      .finally(() => {
        clearTimeout(timeout);
        p._pontFetchStarted = false;
        PONT_VARIANT_REQUESTS.delete(productId);
      });
    PONT_VARIANT_REQUESTS.set(productId, request);
  }

  function priceMarkup(p, size, retail) {
    if (!(Number(retail) > 0)) return state.lang === "ru" ? "Цена уточняется" : "Price on request";
    // PONT prices are displayed exactly as supplied by PONT: no crossed-out price or artificial discount.
    if (p && p.source === "pont") return money(retail);
    let original = 0;
    let discount = 0;
    if (p && Number(p.oldPrice) > 0) {
      original = Math.ceil((Number(p.oldPrice) * sizeFactor(p, size)) / CFG.roundTo) * CFG.roundTo;
      discount = Number(p.salePct) || 0;
    }
    return money(retail) + (original > retail
      ? " <s>" + money(original) + "</s>" + (discount > 0 ? ' <em class="sale-pct">−' + discount + '%</em>' : "")
      : "");
  }

  const COLOR_GROUPS = [
    ["black", "#1E1E1E", /^(чёрн|черн)/], ["white", "#F7F7F2", /^(бел)/], ["grey", "#9A9D9B", /^(сер)/],
    ["blue", "#2E4A8A", /^(син|тёмно-син|голуб|индиго)/], ["green", "#2F7A55", /^(зел|тёмно-зел|хаки)/],
    ["brown", "#8A6040", /^(корич|кэмел|каштан|песоч|беж)/], ["red", "#C0392B", /^(крас)/], ["yellow", "#E2B23A", /^(жёлт|желт|горчич)/]
  ];
  const colorGroup = p => {
    const n = String((p.colorName && (p.colorName.ru || p.colorName)) || "").toLowerCase();
    const g = COLOR_GROUPS.find(([, , re]) => re.test(n));
    return g ? g[0] : "other";
  };
  PRODUCTS.forEach(p => { p.colorGroup = colorGroup(p); });
  const PRICE_BANDS = { "lt1": [0, 1000000], "1-2": [1000000, 2000000], "2-5": [2000000, 5000000], "gt5": [5000000, Infinity] };
  const PREMIUM = new Set((window.GD_BRANDS || []).filter(b => b.premium).map(b => b.name));

  const savedCart = storage.get("gd_cart", []);
  const state = {
    lang: storage.get("gd_lang", "ru") === "en" ? "en" : "ru",
    cart: Array.isArray(savedCart) ? savedCart.filter(l => l && byId[l.id] && l.qty > 0) : [],
    filters: { cat: "all", gender: ["men", "women", "all"].includes(storage.get("gd_catalog_gender", "men")) ? storage.get("gd_catalog_gender", "men") : "men", brand: "all", sort: "popular", q: "", color: "all", size: "all", price: "all", tier: "all" },
    sizes: {},
    draft: null,
    order: null,
    route: "home",
    role: storage.get("gd_role", "manager"),
    adminAll: false,
    linkShot: null,
    addrs: (a => (Array.isArray(a) ? a.filter(x => x && x.address && x.name && x.phone) : []))(storage.get("gd_addrs", [])),
    addrSel: -1,
    favs: (s => (Array.isArray(s) ? s.filter(id => byId[id]) : []))(storage.get("gd_favs", [])),
    brView: storage.get("gd_br_view", "list") === "tiles" ? "tiles" : "list",
    brGroup: "all",
    brandCat: "all",
    brTab: "all",
    brLetter: "all",
    brQ: "",
    homeGender: storage.get("gd_home_gender", "men") === "women" ? "women" : "men",
    showSlide: null,
    keepFilters: false,
    keepScroll: false
  };

  // Two-language helper used by the storefront templates.
  function L(ru, en) { return state.lang === "en" ? en : ru; }

  let sliderTimer = null;
  let sliderRaf = 0;
  let adTimer = null;
  let revealObs = null;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // Reliable capture-phase catalogue size picker. It runs before legacy delegated
  // handlers so the catalogue button always opens this modal on touch and desktop.
  document.addEventListener("click", function avenueCatalogSizePicker(e) {
    const trigger = e.target && e.target.closest ? e.target.closest('[data-action="size-filter-open"]') : null;
    const modalAction = e.target && e.target.closest ? e.target.closest('[data-avenue-size-action]') : null;
    if (trigger) {
      e.preventDefault();
      e.stopImmediatePropagation();
      document.getElementById("shoeSizeOverlay")?.remove();
      const known = typeof sizesFor === "function" ? sizesFor(state.filters.cat) : [];
      const shoeRange = ["34","34.5","35","35.5","36","36.5","37","37.5","38","38.5","39","39.5","40","40.5","41","41.5","42","42.5","43","43.5","44","44.5","45","45.5","46","46.5","47","47.5","48","48.5","49","49.5","50","51","52"];
      const shoeCategory = ["shoes","footwear","sneakers","boots"].includes(String(state.filters.cat || "").toLowerCase()) || /обув|shoe|sneaker|boot/i.test(String(state.filters.cat || ""));
      const values = shoeCategory || state.filters.cat === "all"
        ? Array.from(new Set([...shoeRange, ...known])).sort((a,b) => Number(a)-Number(b))
        : known;
      const overlay = document.createElement("div");
      overlay.id = "shoeSizeOverlay";
      overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.58)";
      overlay.innerHTML = '<section role="dialog" aria-modal="true" aria-labelledby="avenueSizeTitle" style="position:relative;width:100%;max-width:760px;height:min(82dvh,900px);min-height:70dvh;box-sizing:border-box;display:flex;flex-direction:column;padding:42px 28px 20px;border-radius:30px 30px 0 0;background:#fff;color:#171717;box-shadow:0 -12px 50px #0002;font-family:Inter,Arial,sans-serif"><button type="button" data-avenue-size-action="close" aria-label="Закрыть" style="position:absolute;right:22px;top:16px;border:0;background:transparent;color:#171717;font-size:38px;font-weight:300">×</button><h2 id="avenueSizeTitle" style="font-size:34px;line-height:1.15;margin:0 0 44px;font-weight:700">Размер</h2><nav id="avenueSizeTabs" style="display:grid;grid-template-columns:repeat(4,1fr);margin-bottom:28px"></nav><div id="avenueSizeGrid" style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px 8px;overflow:auto;align-content:start;flex:1;padding-bottom:16px"></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;padding-top:16px;background:#fff"><button type="button" data-avenue-size-action="reset" style="height:62px;border:1px solid #e7e7e7;border-radius:15px;background:#fff;color:#171717;font-size:18px;font-weight:600">Сбросить</button><button type="button" data-avenue-size-action="apply" style="height:62px;border:1px solid #c6ff20;border-radius:15px;background:#c6ff20;color:#171717;font-size:18px;font-weight:600">Применить</button></div></section>';
      document.body.appendChild(overlay);
      state.avenueSizeDraft = state.filters.size && state.filters.size !== "all" ? String(state.filters.size) : "";
      state.avenueSizeScale = "EU";
      const convert = value => {
        const n = Number(String(value).replace(",", "."));
        if (!Number.isFinite(n)) return value;
        if (state.avenueSizeScale === "RU") return String(n + 1).replace(/\.0$/, "");
        if (state.avenueSizeScale === "US") return String(Math.max(1, n - 30.5)).replace(/\.0$/, "");
        if (state.avenueSizeScale === "UK") return String(Math.max(1, n - 31.5)).replace(/\.0$/, "");
        return String(value);
      };
      const draw = () => {
        const tabs = overlay.querySelector("#avenueSizeTabs");
        const grid = overlay.querySelector("#avenueSizeGrid");
        tabs.innerHTML = ["EU","US","RU","UK"].map(scale => '<button type="button" data-avenue-size-action="tab" data-scale="'+scale+'" style="height:50px;border:0;border-bottom:'+(state.avenueSizeScale===scale?'3px solid #222':'3px solid transparent')+';background:#fff;color:#171717;font-size:21px">'+scale+'</button>').join("");
        grid.innerHTML = values.length ? values.map(value => '<button type="button" data-avenue-size-action="pick" data-size="'+String(value).replace(/"/g,"&quot;")+'" style="min-height:52px;border:1px solid '+(state.avenueSizeDraft===String(value)?'#171717':'#e7e7e7')+';border-radius:999px;background:'+(state.avenueSizeDraft===String(value)?'#f5f5f5':'#fff')+';color:#222;font-size:17px;font-weight:'+(state.avenueSizeDraft===String(value)?'700':'400')+'">'+convert(value)+'</button>').join("") : '<p style="grid-column:1/-1;color:#777">Размеры для этой категории не найдены</p>';
      };
      draw();
      return;
    }
    if (!modalAction) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const action = modalAction.dataset.avenueSizeAction;
    const overlay = document.getElementById("shoeSizeOverlay");
    if (!overlay) return;
    if (action === "close") {
      overlay.remove();
      delete state.avenueSizeDraft;
      delete state.avenueSizeScale;
    } else if (action === "tab") {
      state.avenueSizeScale = modalAction.dataset.scale || "EU";
      const grid = overlay.querySelector("#avenueSizeGrid");
      const tabs = overlay.querySelector("#avenueSizeTabs");
      const values = (typeof sizesFor === "function" ? sizesFor(state.filters.cat) : []);
      const shoeRange = ["34","34.5","35","35.5","36","36.5","37","37.5","38","38.5","39","39.5","40","40.5","41","41.5","42","42.5","43","43.5","44","44.5","45","45.5","46","46.5","47","47.5","48","48.5","49","49.5","50","51","52"];
      const all = Array.from(new Set([...shoeRange,...values])).sort((a,b)=>Number(a)-Number(b));
      const cv = v => { const n=Number(v); if(!Number.isFinite(n))return v; if(state.avenueSizeScale==="RU")return String(n+1).replace(/\.0$/,""); if(state.avenueSizeScale==="US")return String(Math.max(1,n-30.5)).replace(/\.0$/,""); if(state.avenueSizeScale==="UK")return String(Math.max(1,n-31.5)).replace(/\.0$/,""); return v; };
      tabs.innerHTML=["EU","US","RU","UK"].map(scale=>'<button type="button" data-avenue-size-action="tab" data-scale="'+scale+'" style="height:50px;border:0;border-bottom:'+(state.avenueSizeScale===scale?'3px solid #222':'3px solid transparent')+';background:#fff;color:#171717;font-size:21px">'+scale+'</button>').join("");
      grid.innerHTML=all.map(v=>'<button type="button" data-avenue-size-action="pick" data-size="'+v+'" style="min-height:52px;border:1px solid '+(state.avenueSizeDraft===v?'#171717':'#e7e7e7')+';border-radius:999px;background:'+(state.avenueSizeDraft===v?'#f5f5f5':'#fff')+';color:#222;font-size:17px">'+cv(v)+'</button>').join("");
    } else if (action === "pick") {
      state.avenueSizeDraft = modalAction.dataset.size || "";
      const tab = state.avenueSizeScale || "EU";
      const tabs = overlay.querySelector("#avenueSizeTabs");
      const grid = overlay.querySelector("#avenueSizeGrid");
      const vals = Array.from(grid.querySelectorAll('[data-avenue-size-action="pick"]')).map(b=>b.dataset.size);
      const cv = v => { const n=Number(v); if(!Number.isFinite(n))return v; if(tab==="RU")return String(n+1).replace(/\.0$/,""); if(tab==="US")return String(Math.max(1,n-30.5)).replace(/\.0$/,""); if(tab==="UK")return String(Math.max(1,n-31.5)).replace(/\.0$/,""); return v; };
      grid.innerHTML=vals.map(v=>'<button type="button" data-avenue-size-action="pick" data-size="'+v+'" style="min-height:52px;border:1px solid '+(state.avenueSizeDraft===v?'#171717':'#e7e7e7')+';border-radius:999px;background:'+(state.avenueSizeDraft===v?'#f5f5f5':'#fff')+';color:#222;font-size:17px;font-weight:'+(state.avenueSizeDraft===v?'700':'400')+'">'+cv(v)+'</button>').join("");
    } else if (action === "reset") {
      state.avenueSizeDraft = "";
      overlay.querySelectorAll('[data-avenue-size-action="pick"]').forEach(b=>{b.style.borderColor="#e7e7e7";b.style.background="#fff";b.style.fontWeight="400";});
    } else if (action === "apply") {
      state.filters.size = state.avenueSizeDraft || "all";
      overlay.remove();
      delete state.avenueSizeDraft;
      delete state.avenueSizeScale;
      state.keepFilters = true;
      rerender();
    }
  }, true);

  // Independent, capture-phase brand picker: keeps it isolated from the catalogue's legacy click handler.
  document.addEventListener("click", function avenueBrandPicker(e) {
    const trigger = e.target && e.target.closest ? e.target.closest('[data-action="brand-modal-open"]') : null;
    const actionEl = e.target && e.target.closest ? (e.target.closest('[data-brand-picker-action]') || (e.target.closest('label') && e.target.closest('label').querySelector('[data-brand-picker-action]'))) : null;
    if (trigger) {
      e.preventDefault(); e.stopImmediatePropagation();
      document.getElementById("brandSelectOverlay")?.remove();
      const chosen = Array.isArray(state.filters.brands) ? state.filters.brands.slice() : (state.filters.brand !== "all" ? [state.filters.brand] : []);
      const allBrands = brandsFor(state.filters.cat);
      const overlay = document.createElement("div");
      overlay.id = "brandSelectOverlay";
      overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:flex-end;background:rgba(0,0,0,.48)";
      overlay.innerHTML = '<section style="width:100%;height:min(82dvh,760px);background:#fff;color:#171717;border-radius:28px 28px 0 0;display:flex;flex-direction:column;padding:34px 24px 20px;box-sizing:border-box;font-family:Arial,sans-serif;box-shadow:0 -8px 35px #0002"><header style="display:flex;align-items:center;justify-content:space-between;margin-bottom:24px"><h2 style="font-size:34px;margin:0">Бренды</h2><button type="button" data-brand-picker-action="close" style="border:0;background:none;font-size:36px">×</button></header><input id="avenueBrandSearch" type="search" placeholder="Поиск бренда" style="height:58px;flex:none;border:1px solid #ddd;border-radius:8px;padding:0 18px;font-size:18px;margin-bottom:14px"><nav style="display:flex;gap:7px;overflow-x:auto;padding-bottom:14px;border-bottom:1px solid #ddd"><button type="button" data-brand-picker-action="tab" data-tab="all" style="border:0;border-radius:22px;padding:9px 14px;background:#111;color:#fff;white-space:nowrap">⌘ Все</button><button type="button" data-brand-picker-action="tab" data-tab="top" style="border:0;border-radius:22px;padding:9px 14px;background:#eee;white-space:nowrap">♨ Топ</button><button type="button" data-brand-picker-action="tab" data-tab="premium" style="border:0;border-radius:22px;padding:9px 14px;background:#eee;white-space:nowrap">♛ Премиум</button><button type="button" data-brand-picker-action="tab" data-tab="budget" style="border:0;border-radius:22px;padding:9px 14px;background:#eee;white-space:nowrap">◇ Бюджетные</button></nav><div id="avenueBrandList" style="overflow:auto;flex:1;padding:10px 0"></div><footer style="display:flex;gap:14px;padding-top:14px"><button type="button" data-brand-picker-action="reset" style="height:64px;flex:1;border:1px solid #ddd;border-radius:16px;background:#fff;font-size:18px;font-weight:600">Сбросить</button><button type="button" data-brand-picker-action="apply" style="height:64px;flex:1;border:0;border-radius:16px;background:#c5ff32;font-size:18px;font-weight:700">Применить</button></footer></section>';
      document.body.appendChild(overlay);
      const model = {selected:chosen,tab:"all",query:""};
      const top = ["Nike","Adidas","New Balance","Puma","Skechers","Crocs","The North Face","Salomon","Vans","UGG","Timberland","Under Armour","Hoka One One","Stone Island","Arc'teryx","Calvin Klein","A BATHING APE","YEEZY"];
      const premium = ["Stone Island","Arc'teryx","Salomon","Hoka One One","The North Face","A BATHING APE","YEEZY"];
      const budget = ["Skechers","Crocs","Vans","Puma","Adidas","Under Armour","Calvin Klein"];
      const draw = () => {
        const list = document.getElementById("avenueBrandList"); if (!list) return;
        const pool = allBrands.filter(b => (!model.query || b.toLowerCase().includes(model.query.toLowerCase())) && (model.tab==="all" || (model.tab==="top" ? top.includes(b) : model.tab==="premium" ? premium.includes(b) : budget.includes(b))));
        list.innerHTML = pool.map(b => '<label style="display:flex;align-items:center;gap:12px;min-height:38px;font-size:18px"><input type="checkbox" data-brand-picker-action="toggle" data-brand="'+esc(b)+'" '+(model.selected.includes(b)?"checked":"")+' style="width:24px;height:24px;accent-color:#111"><span>'+esc(b)+'</span></label>').join("") || '<p style="color:#777">Бренды не найдены</p>';
        overlay.querySelectorAll('[data-brand-picker-action="tab"]').forEach(btn => {const active=btn.dataset.tab===model.tab;btn.style.background=active?"#111":"#eee";btn.style.color=active?"#fff":"#222";});
      };
      overlay._avenueBrandModel=model; overlay._avenueBrandDraw=draw; draw();
      overlay.querySelector("#avenueBrandSearch").addEventListener("input",ev=>{model.query=ev.target.value;draw();});
      document.body.classList.add("noscroll");
      return;
    }
    const overlay = document.getElementById("brandSelectOverlay");
    if (!overlay || !actionEl) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const model=overlay._avenueBrandModel;
    if (actionEl.dataset.brandPickerAction==="close") {overlay.remove();document.body.classList.remove("noscroll");return;}
    if (actionEl.dataset.brandPickerAction==="tab") {model.tab=actionEl.dataset.tab;overlay._avenueBrandDraw();return;}
    if (actionEl.dataset.brandPickerAction==="toggle") {
      const b=actionEl.dataset.brand;
      const willCheck=!actionEl.checked; model.selected=willCheck?[...new Set(model.selected.concat(b))]:model.selected.filter(x=>x!==b);
      return;
    }
    if (actionEl.dataset.brandPickerAction==="reset") {model.selected=[];overlay._avenueBrandDraw();return;}
    if (actionEl.dataset.brandPickerAction==="apply") {
      state.filters.brands=model.selected.slice();
      state.filters.brand=model.selected.length===1?model.selected[0]:"all";
      overlay.remove();document.body.classList.remove("noscroll");state.keepFilters=true;rerender();return;
    }
  }, true);


  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function t(key, vars) {
    const dict = I18N[state.lang] || I18N.ru;
    let s = dict[key] != null ? dict[key] : (I18N.ru[key] != null ? I18N.ru[key] : key);
    if (vars) for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }

  function plural(n, base) {
    if (state.lang === "en") return t(base + (n === 1 ? "_one" : "_many"), { n });
    const m10 = n % 10, m100 = n % 100;
    const form = m10 === 1 && m100 !== 11 ? "_one" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "_few" : "_many");
    return t(base + form, { n });
  }

  function num(n) {
    return new Intl.NumberFormat(state.lang === "ru" ? "ru-RU" : "en-US").format(n);
  }

  function money(n) {
    return num(n) + " " + t("currency");
  }

  const catName = c => t("cat_" + c);
  const sizeLabel = s => (s === "One size" ? t("one_size") : s);
  const code = p => p.article ? String(p.article) : "GD-" + String(p.id).toUpperCase();
  const count = () => state.cart.reduce((s, l) => s + l.qty, 0);
  const cartTotal = () => state.cart.reduce((s, l) => s + priceAt(byId[l.id], l.size) * l.qty, 0);

  function colorName(p) {
    const c = p.colorName;
    if (!c) return "";
    return typeof c === "string" ? c : (c[state.lang] || c.ru || "");
  }

  function tgUrl(text) {
    return "https://t.me/" + encodeURIComponent(CFG.contacts.telegram) + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function mailUrl(subject, body) {
    return "mailto:" + CFG.contacts.email + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  }
  const telUrl = () => "tel:" + CFG.contacts.phone;

  // Poizon CDN (Aliyun OSS) can resize on the fly: much lighter pictures, no lag.
  function imgUrl(src, w) {
    if (!/^https:\/\/cdn\.poizon\.com\//.test(src) || /x-oss-process/.test(src)) return src;
    return src + (src.includes("?") ? "&" : "?") + "x-oss-process=image/resize,w_" + w + "/format,webp";
  }
  function media(p, cls, eager) {
    const label = esc(p.brand + " " + p.name);
    if (!p.images.length && window.GDPoparce && GDPoparce.on) { const c = GDPoparce.cachedImage(p); if (c) p.images = [c]; }
    if (p.images.length) {
      return `<div class="${cls}"><img src="${esc(imgUrl(p.images[0], cls === "pdp-media" ? 1200 : (window.matchMedia("(min-width: 761px)").matches ? 640 : 480)))}" alt="${label}" ${eager ? "" : 'loading="lazy"'} decoding="async" data-orig="${esc(p.images[0])}" data-pid="${esc(p.id)}" referrerpolicy="no-referrer"></div>`;
    }
    return `<div class="${cls} pic" role="img" aria-label="${label}">${art(p.category, p.color)}</div>`;
  }

  document.addEventListener("error", e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.dataset.orig && img.src !== img.dataset.orig && /x-oss-process/.test(img.src)) { img.src = img.dataset.orig; return; }
    if (!(img instanceof HTMLImageElement) || !img.dataset.pid) return;
    const p = byId[img.dataset.pid];
    const box = img.parentElement;
    if (!p || !box) return;
    if (box.classList.contains("thumb")) { box.hidden = true; return; }
    // A failed image is not a product photo: remove the product tile instead of showing an illustration.
    const tile = img.closest(".card, .htag, .rail-card, .home-product");
    if (tile) tile.remove();
    else box.remove();
  }, true);

  const LOGO_MARK = '<svg class="logo-mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#0B0F0C"/><text x="20" y="26.5" text-anchor="middle" font-family="Unbounded, Arial Black, sans-serif" font-weight="800" font-size="15" letter-spacing="-0.6" fill="#D5D5D5">MC</text></svg>';
  function logoHtml() {
    return `<span class="logo-word">${esc(CFG.brand || "Madison & Co")}</span>`;
  }

  const ICON_HEART = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 20.3c-.3 0-.6-.1-.8-.3C7.6 17 3 13.4 3 9.1 3 6.3 5.1 4.2 7.7 4.2c1.8 0 3.3.9 4.3 2.4 1-1.5 2.5-2.4 4.3-2.4 2.6 0 4.7 2.1 4.7 4.9 0 4.3-4.6 7.9-8.2 10.9-.2.2-.5.3-.8.3Z"/></svg>';
  const ICON_GEM = '<svg class="gem" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M7 4h10l4 5-9 11L3 9l4-5Z"/><path d="M3 9h18"/><path d="M9.5 4 8 9l4 11 4-11-1.5-5"/></svg>';
  const ICON_TRUCK = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M2 6h11v10H2zM13 9h4.5l3.5 3.5V16h-8z"/><circle cx="6" cy="17.5" r="1.8" fill="var(--bg)"/><circle cx="17" cy="17.5" r="1.8" fill="var(--bg)"/></svg>';
  const isFav = id => state.favs.includes(id);
  function favBtn(p) {
    const on = isFav(p.id);
    return `<button type="button" class="fav" data-action="fav" data-id="${esc(p.id)}" aria-pressed="${on}" aria-label="${t(on ? "fav_remove" : "fav_add")}">${ICON_HEART}</button>`;
  }
  function splitLine(price) {
    const sp = CFG.split;
    if (!sp || !(sp.parts > 1)) return "";
    const part = Math.ceil(price / sp.parts / 100) * 100;
    return `<span class="card-split"><span class="split-chip">${money(part)} × ${sp.parts}</span><span class="muted">${t("split_word")}</span></span>`;
  }

  const DESC = {
    ru: {
      shoes: "{bn} — модель на каждый день: подходит к джинсам, брюкам и спортивной одежде. Размеры по европейской сетке (EU).",
      watches: "{bn} — часы на каждый день. Длину ремешка или браслета можно подогнать под руку.",
      accessories: "{bn} — аксессуар, который дополнит повседневный образ.",
      hoodies: "{bn} — тёплый верх на прохладную погоду, хорошо сочетается с джинсами и спортивными брюками.",
      tshirts: "{bn} — базовая вещь для гардероба: носится сама по себе и под куртку или худи.",
      pants: "{bn} — брюки на каждый день, сочетаются с кроссовками и любым верхом.",
      shorts: "{bn} — шорты для тёплой погоды, спорта и прогулок.",
      jackets: "{bn} — верхняя одежда на межсезонье и прохладную погоду.",
      coats: "{bn} — пальто для холодного сезона, собирает строгий и повседневный образ.",
      beanies: "{bn} — головной убор на прохладную погоду.",
      socks: "{bn} — носки на каждый день.",
      underwear: "{bn} — бельё на каждый день.",
      bras: "{bn} — топ на каждый день и для спорта."
    },
    en: {
      shoes: "{bn} is an everyday pair that goes with jeans, trousers and sportswear. Sizes are EU.",
      watches: "{bn} is an everyday watch. The strap or bracelet can be adjusted to fit.",
      accessories: "{bn} is an accessory that finishes an everyday outfit.",
      hoodies: "{bn} is a warm layer for cooler days that pairs with jeans and joggers.",
      tshirts: "{bn} is a wardrobe basic, worn on its own or under a jacket or hoodie.",
      pants: "{bn} are everyday trousers that go with sneakers and any top.",
      shorts: "{bn} are shorts for warm weather, sport and walks.",
      jackets: "{bn} is outerwear for mid-season and cool weather.",
      coats: "{bn} is a coat for the cold season, for smart and casual outfits.",
      beanies: "{bn} is headwear for cooler weather.",
      socks: "{bn} are everyday socks.",
      underwear: "{bn} is everyday underwear.",
      bras: "{bn} is a top for every day and for sport."
    }
  };
  function describe(p) {
    if (p.source === "pont" && (!p.description || p.description.trim() === p.name.trim())) return state.lang === "ru" ? "Описание уточняется" : "Description to be confirmed";
    if (p.description) return typeof p.description === "string" ? p.description : (p.description[state.lang] || p.description.ru || "");
    const L = state.lang === "en" ? "en" : "ru";
    const base = (DESC[L][p.category] || DESC[L].tshirts).replace("{bn}", p.brand + " " + p.name);
    const col = colorName(p);
    const who = p.gender === "men" ? t("desc_men") : p.gender === "women" ? t("desc_women") : t("desc_unisex");
    return [base, col ? t("desc_color", { c: col.toLowerCase() }) : "", who, t("desc_original")].filter(Boolean).join(" ");
  }

  // Keep catalog titles concise: show the model, not size/colour/variant metadata.
  function shortCatalogName(value) {
    let name = String(value || "").replace(/\s+/g, " ").trim();
    name = name.replace(/[,;|]?\s*(?:размер|size|разм\.?|размерность)\s*[:№#-]?\s*[A-ZА-Я0-9./+ -]*(?:[,;|].*)?$/i, "");
    name = name.split(/\s*,\s*(?=(?:размер|size|цвет|color|цветовой|размерность)\b)/i)[0];
    return name.replace(/[\s,;|–—-]+$/g, "").trim() || String(value || "").trim();
  }

  function card(p) {
    if (!Array.isArray(p.images) || !p.images.some(src => typeof src === "string" && src.trim())) return "";
    const flag = p.tags.includes("new") ? t("flag_new") : "";
    const originalLabel = state.lang === "ru" ? "Оригинал" : "Original";
    return `<div class="card">
      <a class="card-link" href="#p-${esc(p.id)}">
        <div class="card-art-wrap">${media(p, "card-art")}${p.salePct ? `<span class="sale-badge">−${p.salePct}%</span>` : ""}${flag ? `<span class="flag${p.tags.includes("new") ? "" : " flag-hit"}">${flag}</span>` : ""}</div>
        ${flag ? `<span class="card-label">${flag}</span>` : ""}
        <span class="card-brand">${esc(p.brand)}</span>
        <span class="card-name"><span class="cn-brand">${esc(p.brand)} </span>${esc(shortCatalogName(p.name))}</span>
        <span class="card-price${p.oldPrice ? " is-sale" : ""}"${!p.price ? " hidden" : ""}>${hasSizePrices(p) ? `<small class="from">${state.lang === "ru" ? "от" : "from"}</small> ` : ""}${money(p.price)}${p.oldPrice ? ` <s>${money(p.oldPrice)}</s>` : ""}</span>
        <span class="card-original" aria-label="${originalLabel}"><span class="card-original-check" aria-hidden="true">✓</span>${originalLabel}</span>
      </a>
    </div>`;
  }

  function compactListingName(p) { let n = String(p.name || "").trim(); n = n.replace(/\s*\([^)]*(?:арт\.?|артикул|размер|sku)[^)]*\)/gi, ""); n = n.replace(/[,;|]?\s*(?:арт\.?|артикул|размер|size|sku)\s*[:№#-]?\s*[^,;|]*/gi, ""); return n.replace(/\s{2,}/g, " ").replace(/[ ,;|–-]+$/g, "").trim() || String(p.brand || ""); }

  function listingCard(p) {
    if (!Array.isArray(p.images) || !p.images.length) return "";
    const flag = p.tags.includes("new") ? t("flag_new") : "";
    return `<div class="card listing-card">
      <a class="card-link" href="#p-${esc(p.id)}">
        <span class="card-brand">${esc(p.brand)}<span class="card-brand-check" aria-label="Проверено">✓</span></span>
        <div class="card-art-wrap listing-art-wrap">${media(p, "card-art")}${p.salePct ? `<span class="sale-badge">−${p.salePct}%</span>` : ""}${flag ? `<span class="flag">${flag}</span>` : ""}</div>
        <span class="card-price${p.oldPrice ? " is-sale" : ""}">${hasSizePrices(p) ? `<small class="from">${state.lang === "ru" ? "от" : "from"}</small> ` : ""}${money(p.price)}${p.oldPrice ? ` <s>${money(p.oldPrice)}</s>` : ""}</span>
        <span class="card-name"><span class="cn-brand">${esc(p.brand)} </span>${esc(compactListingName(p))}</span>
        
      </a>
    </div>`;
  }

  function field(id, label, control) {
    return `<div class="field"><label for="${id}">${label}</label>${control}<span class="field-err" id="${id}Err" hidden></span></div>`;
  }

  function stepsHtml() {
    return `<ol class="steps">${[1, 2, 3, 4].map(n => `<li class="step"><span class="step-n">0${n}</span><h3>${t("how_" + n + "_t")}</h3><p>${t("how_" + n + "_d", { days: CFG.deliveryDays })}</p></li>`).join("")}</ol>`;
  }

  function sendPanel(text, subject) {
    const c = CFG.contacts;
    return `<div class="send">
      <pre class="order-text" id="sendText" tabindex="0">${esc(text)}</pre>
      <div class="send-actions">
        <button class="btn btn-tag" type="button" data-action="copy" data-target="sendText">${ICON.copy}${t("copy")}</button>
        <a class="btn btn-primary" href="${esc(tgUrl(text))}" target="_blank" rel="noopener">${ICON.send}${t("send_tg")}</a>
        <a class="btn btn-ghost" href="${esc(mailUrl(subject, text))}">${ICON.mail}${t("send_mail")}</a>
      </div>
      <p class="small muted" id="copyMsg" role="status"></p>
      <p class="small">${t("send_hint")}</p>
      <ul class="clist">
        <li>Telegram: <span class="sel">@${esc(c.telegram)}</span></li>
        <li>${t("email")}: <span class="sel">${esc(c.email)}</span></li>
        <li>${t("phone")}: <span class="sel">${esc(c.phoneDisplay)}</span></li>
      </ul>
    </div>`;
  }

  /* Shell */

  function renderShell() {
    document.documentElement.lang = state.lang;
    const c = CFG.contacts;
    $("#app").innerHTML = `
      <header class="hdr">
        <div class="wrap hdr-row">
          <a class="menubtn" href="#shop" data-action="drawer-open" aria-label="${t("menu")}" aria-controls="drawer" aria-expanded="false"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></a>
          <a class="logo" href="#home" aria-label="${esc(CFG.brand)}, ${t("home")}">${logoHtml()}</a>
          <nav class="hdr-links" aria-label="${t("nav_label")}">
            <a href="#brands">${t("nav_brands")}</a>
            <a href="#delivery">${t("del_short")}</a>
            <a href="#catalog-shoes">${t("cat_shoes")}</a>
            <a href="#catalog-wear">${t("nav_wear")}</a>
            <a href="#catalog-acc">${t("dept_acc")}</a>
            <a href="#delivery">${state.lang === "ru" ? "Оплата" : "Payment"}</a>
            <a href="#contacts">${state.lang === "ru" ? "Помощь" : "Help"}</a>
          </nav>
          <form class="search" id="searchForm" role="search">
            <input id="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="${t("search_ph")}" aria-label="${t("search_ph")}" value="${esc(state.filters.q)}">
            <button type="submit" aria-label="${t("search")}">${ICON.search}</button>
          </form>
          <div class="hdr-tools">
            <a class="cartbtn" href="#cart" aria-label="${t("cart")}">${ICON.bag}<span class="cart-count" id="cartCount" hidden></span></a>
            <a class="profbtn" href="#account" aria-label="${t("tab_account")}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M5 20c1.3-3.6 4-5.4 7-5.4s5.7 1.8 7 5.4"/></svg></a>
          </div>
        </div>
        <nav class="wrap nav" aria-label="${t("nav_label")}">${NAV.map(([h, k]) => `<a href="#${h}" data-nav="${h}">${t(k)}</a>`).join("")}</nav>
      </header>
      
      <div class="drawer" id="drawer" hidden>
        <div class="drawer-back" data-action="drawer-close"></div>
        <nav class="drawer-panel" role="dialog" aria-modal="true" aria-label="${t("menu")}">
          <div class="drawer-head">
            <a class="logo drawer-logo" href="#home" data-action="drawer-close">${logoHtml()}</a>
            <button type="button" class="drawer-x" data-action="drawer-close" aria-label="${t("close")}"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
          <ul class="drawer-list">
            ${(() => {
              const I = {
                home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
                shop: '<path d="M5 8h14l-1.2 12H6.2z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
                fav: '<path d="M12 20s-7.5-4.6-9.3-9.2C1.5 7.6 3.6 4.5 6.9 4.5c2 0 3.6 1.1 5.1 3 1.5-1.9 3.1-3 5.1-3 3.3 0 5.4 3.1 4.2 6.3C19.5 15.4 12 20 12 20z"/>',
                user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M5 20c1.3-3.6 4-5.4 7-5.4s5.7 1.8 7 5.4"/>',
                cart: '<path d="M2.5 3.5h2.3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.7a1.5 1.5 0 0 0 1.5-1.1l1.6-6.8H6.1"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
                sale: '<path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="7.5" cy="8.5" r="1.4"/>',
                brands: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
                shoe: '<path d="M3 15c0-2 1-3 3-3l4-.5c1.5-1.8 2.7-3.5 4-4.5l1.5 2c1.5 1.5 3.5 2.5 5.5 3v3H3Z"/><path d="M3 15v3h18v-3"/>',
                wear: '<path d="M8 3 4 6l2 4 2-1v12h8V9l2 1 2-4-4-3a4 4 0 0 1-8 0Z"/>',
                acc: '<circle cx="12" cy="13" r="6"/><path d="M9 7.5 10 3h4l1 4.5M9 18.5 10 21h4l1-2.5"/>',
                new: '<path d="m12 3 2.2 5.6L20 9.3l-4.4 3.9 1.3 5.8L12 16l-4.9 3 1.3-5.8L4 9.3l5.8-.7Z"/>',
                box: '<path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="m4 7 8 4 8-4M12 11v10"/>',
                truck: '<path d="M2 6h11v10H2zM13 9h4.5l3.5 3.5V16h-8z"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
                card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
                help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>'
              };
              const row = ([h, k, ic, cls, sort]) => `<li><a href="${h}" class="${cls || ""}" data-action="drawer-close"${sort ? ` data-sort="${sort}"` : ""}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[ic]}</svg><span>${t(k)}</span></a></li>`;
              const groups = [
                [["#home", "tab_home", "home"], ["#shop", "tab_shop", "shop"], ["#favorites", "nav_favs", "fav"], ["#account", "tab_account", "user"], ["#cart", "cart", "cart"]],
                [["#sale", "nav_sale", "sale", "dl-sale"], ["#brands", "nav_brands", "brands"], ["#catalog-shoes", "cat_shoes", "shoe"], ["#catalog-wear", "nav_wear", "wear"], ["#catalog-acc", "dept_acc", "acc"], ["#catalog", "fresh", "new", "", "new"]],
                [["#orders", "nav_orders", "box"], ["#delivery", "del_short", "truck"], ["#delivery", "dr_pay", "card"], ["#contacts", "dr_help", "help"]]
              ];
              const customerLinks = groups.map(g => g.map(row).join("")).join('<li class="dl-sep" aria-hidden="true"></li>');
               const adminLink = isOwner() ? '<li class="dl-sep" aria-hidden="true"></li>' + row(["#admin", "adm_title", "box", "admin-menu-link"]) : "";
               return customerLinks + adminLink;
            })()}
          </ul>
        </nav>
      </div>
      <main id="main"></main>
      <footer class="ftr">
        <div class="wrap ftr-grid">
          <div class="ftr-brand"><a class="logo" href="#home" aria-label="${esc(CFG.brand)}">${logoHtml()}</a><p>${t("footer_tagline")}</p>${CFG.logoDevToken ? `<p class="ftr-credit"><a href="https://logo.dev" target="_blank" rel="noopener">Logos provided by Logo.dev</a></p>` : ""}</div>
          <div>
            <h2 class="ftr-h">${t("footer_shop")}</h2>
            <ul>
              <li><a href="#catalog">${t("nav_catalog")}</a></li>
              <li><a href="#brands">${t("nav_brands")}</a></li>
              <li><a href="#link">${t("nav_link")}</a></li>
              <li><a href="#orders">${t("nav_orders")}</a></li>
              <li><a href="#delivery">${t("nav_delivery")}</a></li>
              <li><a href="#contacts">${t("nav_contacts")}</a></li>
            </ul>
          </div>
          <div>
            <h2 class="ftr-h">${t("nav_contacts")}</h2>
            <ul>
              <li><a href="${esc(tgUrl())}" target="_blank" rel="noopener">Telegram @${esc(c.telegram)}</a></li>
              <li><span class="sel">${esc(c.email)}</span></li>
              <li><span class="sel">${esc(c.phoneDisplay)}</span></li>
            </ul>
          </div>
        </div>
        <div class="wrap ftr-bottom">© ${new Date().getFullYear()} ${esc(CFG.brand)}</div>
      </footer>
      <nav class="tabbar" aria-label="${t("nav_label")}">
        ${[
          ["home", "tab_home", '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>'],
          ["shop", "tab_shop", '<path d="M4 7h16M4 12h16M4 17h16"/>'],
          ["favorites", "nav_favs", '<path d="M12 20s-7.5-4.6-9.3-9.2C1.5 7.6 3.6 4.5 6.9 4.5c2 0 3.6 1.1 5.1 3 1.5-1.9 3.1-3 5.1-3 3.3 0 5.4 3.1 4.2 6.3C19.5 15.4 12 20 12 20z"/>'],
          ["account", "tab_account", '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>']
        ].map(([h, k, d]) => `<a href="#${h}" class="tab" data-tab="${h}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}</svg><span>${t(k)}</span></a>`).join("")}
      </nav>
      <div class="toast" id="toast" role="status" aria-live="polite" hidden></div>
      <div class="sov sov2" id="sov" role="dialog" aria-modal="true" aria-label="${t("search")}" hidden>
        <div class="sov2-back" data-action="sov-close"></div>
        <div class="sov2-card">
          <form class="sov2-top" id="sovForm" role="search">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#6B6B6B" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4" stroke-linecap="round"/></svg>
            <input id="sovQ" type="search" autocomplete="off" enterkeyhint="search" aria-label="${t("search")}" placeholder="${state.lang === "ru" ? "Название, бренд или артикул" : "Name, brand or article"}">
            <button type="button" class="sov-clear" id="sovClear" aria-label="${t("reset")}" hidden>×</button>
          </form>
          <div class="sov2-body" id="sovBody"></div>
        </div>
      </div>`;

    const q = $("#q");
    q.readOnly = true;
    q.addEventListener("click", () => openSearch());
    q.addEventListener("focus", () => openSearch());
    $("#searchForm").addEventListener("submit", e => { e.preventDefault(); openSearch(); });
    updateCartCount();
    const setH = () => { const h = $(".hdr"); if (h) document.documentElement.style.setProperty("--hdrh", h.offsetHeight + "px"); };
    setH(); window.addEventListener("resize", setH);
  }

  // ---------- full-screen search ----------
  let sovGender = "men";
  const recent = () => { const r = storage.get("gd_recent", []); return Array.isArray(r) ? r.filter(x => typeof x === "string") : []; };
  function openSearch() {
    const ov = $("#sov");
    if (!ov || !ov.hidden) return;
    sovGender = state.filters.gender !== "all" ? state.filters.gender : (state.homeGender || "men");
    ov.hidden = false;
    document.body.classList.add("noscroll");
    const inp = $("#sovQ");
    inp.value = state.filters.q || "";
    drawSearch();
    const hq = $("#q"); if (hq) hq.blur();
  }
  function closeSearch() {
    const ov = $("#sov");
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    document.body.classList.remove("noscroll");
    const hq = $("#q"); if (hq) hq.blur();
  }
  function doSearch(text) {
    const v = String(text || "").trim();
    if (v) storage.set("gd_recent", [v].concat(recent().filter(x => x.toLowerCase() !== v.toLowerCase())).slice(0, 10));
    Object.assign(state.filters, { q: v, gender: sovGender, brand: "all", color: "all", size: "all", price: "all", tier: "all" });
    const hq = $("#q"); if (hq) hq.value = v;
    closeSearch();
    state.sf = null;
    location.hash = "search=" + encodeURIComponent(v);
  }
  function drawSearch() {
    const inp = $("#sovQ"), body = $("#sovBody");
    $$(".sov-tab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.g === sovGender)));
    const v = inp.value.trim().toLowerCase();
    $("#sovClear").hidden = !v;
    const searchMatch = p => {
      const raw = (p.brand + " " + p.name + " " + (p.category || "")).toLowerCase();
      const aliases = { "шорты": "shorts", "шорт": "shorts", "футболка": "tshirt tee", "футболки": "tshirt tee", "худи": "hoodie sweatshirt", "куртка": "jacket", "куртки": "jacket", "кроссовки": "sneaker shoes", "кеды": "sneaker shoes", "брюки": "pants trousers", "джинсы": "jeans pants", "сумка": "bag", "сумки": "bag", "очки": "glasses eyewear" };
      const tokens = v.split(/\s+/).filter(Boolean);
      return tokens.every(token => raw.includes(token) || (aliases[token] && aliases[token].split(" ").some(a => raw.includes(a))));
    };
    const CLOCK = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`;
    const ARROW = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>`;
    const head = (title, extra) => `<div class="sov-h"><h2>${title}</h2>${extra || ""}</div>`;
    const mark = name => `<span class="sov-mono" aria-hidden="true">${esc(name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase())}</span>`;
    if (!v) {
      const r = recent().slice(0, 5);
      const TREND = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#6B6B6B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`;
      const pop = ["nike", "new balance", "adidas", "jordan", "asics", "timberland", "nike air", "stone island"];
      body.innerHTML =
        (r.length ? `<div class="sov2-h"><span>${state.lang === "ru" ? "Вы искали" : "Recent"}</span><button type="button" class="sov2-clr" data-action="sov-clear-all">${t("sov_clear")}</button></div>` +
          r.map(x => `<button type="button" class="sov2-row" data-action="sov-pick" data-q="${esc(x)}"><span class="sov2-ico">${CLOCK.replace('width="20" height="20"', 'width="22" height="22"')}</span><span>${esc(x)}</span></button>`).join("") : "") +
        `<div class="sov2-h"><span>${state.lang === "ru" ? "Часто ищут" : "Popular"}</span></div>` +
        pop.map(x => `<button type="button" class="sov2-row" data-action="sov-pick" data-q="${esc(x)}"><span class="sov2-ico">${TREND}</span><span>${esc(x)}</span></button>`).join("");
      return;
    }
    const fits = () => true;
    const brands = BRANDS.filter(b => b.name.toLowerCase().includes(v)).slice(0, 2);
    const prods = PRODUCTS.filter(p => fits(p) && searchMatch(p)).slice(0, 8);
    body.innerHTML =
      (brands.length ? head(t("nav_brands")) + `<div class="sov-list">${brands.map(b => `<button type="button" class="sov-item" data-action="brand" data-brand="${esc(b.name)}" data-g="all">${mark(b.name)}<span class="sov-txt"><b>${esc(b.name)}</b><small>${plural(b.count, "items")}</small></span><span class="sov-go">${ARROW}</span></button>`).join("")}</div>` : "") +
      (prods.length ? head(t("sov_items")) + `<div class="sov-list">${prods.map(p => `<a class="sov-item" href="#p-${esc(p.id)}">${media(p, "sov-thumb")}<span class="sov-txt"><b>${esc(p.brand)} ${esc(p.name)}</b><small>${money(p.price)}</small></span><span class="sov-go">${ARROW}</span></a>`).join("")}</div>` : "") +
      (!brands.length && !prods.length ? `<div class="sov-none"><b>${t("sov_none")}</b><span>${t("sov_try")}</span></div>` : "") +
      (brands.length || prods.length ? `<button type="button" class="sov-all" data-action="sov-pick" data-q="${esc(inp.value.trim())}">${t("sov_show_all", { q: inp.value.trim() })}</button>` : "");
  }
  document.addEventListener("input", e => { if (e.target && e.target.id === "sovQ") drawSearch(); });
  document.addEventListener("submit", e => { if (e.target && e.target.id === "sovForm") { e.preventDefault(); doSearch($("#sovQ").value); } });
  let galleryPointerStartX = null;
  let galleryPointerStartY = null;
  let galleryPointerActive = false;
  function moveProductGallery(dx, dy) {
    if (Math.abs(dx) < 24 || Math.abs(dx) < Math.abs(dy) * 1.05) return;
    const p = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
    const img = $(".pdp-media img");
    if (!p || !img || p.images.length < 2) return;
    let current = p.images.findIndex(src => src === img.dataset.orig);
    if (current < 0) current = 0;
    const next = (current + (dx < 0 ? 1 : -1) + p.images.length) % p.images.length;
    img.dataset.orig = p.images[next];
    img.src = imgUrl(p.images[next], 900);
    $$(".pdp-dot").forEach((b, i) => b.setAttribute("aria-pressed", String(i === next)));
  }
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest || !e.target.closest(".pdp-media")) return;
    galleryPointerStartX = e.clientX;
    galleryPointerStartY = e.clientY;
    galleryPointerActive = true;
  }, { passive: true });
  document.addEventListener("pointerup", e => {
    if (!galleryPointerActive || galleryPointerStartX === null) return;
    moveProductGallery(e.clientX - galleryPointerStartX, e.clientY - galleryPointerStartY);
    galleryPointerStartX = galleryPointerStartY = null;
    galleryPointerActive = false;
  }, { passive: true });
  document.addEventListener("pointercancel", () => {
    galleryPointerStartX = galleryPointerStartY = null;
    galleryPointerActive = false;
  }, { passive: true });

  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSearch(); });
  document.addEventListener("click", e => { if (e.target && e.target.id === "sovClear") { $("#sovQ").value = ""; drawSearch(); } });

  function updateCartCount() {
    const el = $("#cartCount");
    if (!el) return;
    const n = count();
    el.textContent = n;
    el.hidden = n === 0;
    const tc = null;
    if (tc) { tc.textContent = n; tc.hidden = n === 0; }
  }

  let toastTimer;
  function toast(msg, link) {
    const el = $("#toast");
    if (!el) return;
    el.innerHTML = `<span>${esc(msg)}</span>${link ? `<a href="${link.href}">${esc(link.label)}</a>` : ""}`;
    el.hidden = false;
    el.classList.remove("toast-out", "toast-in"); void el.offsetWidth; el.classList.add("toast-in");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("toast-in"); el.classList.add("toast-out");
      toastTimer = setTimeout(() => { el.hidden = true; el.classList.remove("toast-out"); }, 260);
    }, 3000);
  }

  /* Router */

  let productReturnScrollY = 0;
  let restoreProductScroll = false;
  // Secondary visual enhancements must never block the first paint after a tab switch.
  let routeEnhanceToken = 0;

  let initialRoute = true;
  function onRoute() {
    closeSearch();
    if (location.hash.startsWith("#tgAuthResult=")) { finishTelegramLogin(location.hash.slice(14)); return; }
    // Open the populated storefront on a fresh launch. The catalogue route
    // can be empty while streamed product chunks are still arriving.
    let hash = decodeURIComponent(location.hash.slice(1)) || "home";
    if (initialRoute) initialRoute = false;
    const previousRoute = state.route || "";
    // Entering/reloading the catalogue must not inherit hidden search-page
    // filters (department, sizes, brands or query) from an earlier visit.
    if ((hash === "catalog" || hash.startsWith("catalog-")) &&
        !(previousRoute === "catalog" || previousRoute.startsWith("catalog-"))) {
      state.sf = null;
    }
    if (hash.startsWith("p-") && !previousRoute.startsWith("p-")) {
      productReturnScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      restoreProductScroll = false;
    } else if (!hash.startsWith("p-") && previousRoute.startsWith("p-")) {
      restoreProductScroll = true;
    }
    state.route = hash;
    const tabOf = hash === "home" ? "home"
      : (hash === "shop" || hash.startsWith("search=") || hash === "catalog" || hash.startsWith("catalog-") || hash.startsWith("p-") || hash === "brands" || hash === "sale" || hash.startsWith("brand-") || hash === "link") ? "shop"
      : hash === "favorites" ? "favorites"
      : (hash === "account" || hash === "addresses" || hash === "orders" || hash.startsWith("order-") || hash === "delivery" || hash === "contacts") ? "account" : "";
    $$(".tab").forEach(a => { a.classList.remove("is-pending"); if (a.dataset.tab === tabOf) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.body.classList.toggle("on-pdp2", hash.startsWith("p-"));
    const isCatalogRoute = hash === "catalog" || hash.startsWith("catalog-") || hash.startsWith("brand-");
    document.body.classList.toggle("is-catalog-route", isCatalogRoute);
    const withSearch = hash.startsWith("search=") || hash === "home" || hash === "shop";
    document.body.classList.toggle("no-search", !withSearch);
    document.body.classList.toggle("is-sale", hash === "sale");
    requestAnimationFrame(() => { const h = $(".hdr"); if (h) document.documentElement.style.setProperty("--hdrh", h.offsetHeight + "px"); });
    clearInterval(sliderTimer);
    cancelAnimationFrame(sliderRaf);
    clearInterval(adTimer);
    if (revealObs) { revealObs.disconnect(); revealObs = null; }
    state.showSlide = null;

    const exactNav = NAV.some(([h]) => h === hash);
    $$("[data-nav]").forEach(a => {
      const h = a.dataset.nav;
      const on = h === hash || (h === "catalog" && !exactNav && (hash === "catalog" || hash.startsWith("catalog-")));
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    let view;
    if (hash === "home") view = viewHome();
    else if (hash === "catalog" || hash.startsWith("catalog-")) view = viewCatalogPont(hash);
    else if (hash.startsWith("p-")) view = viewProduct(hash.slice(2));
    else if (hash === "cart") view = viewCart();
    else if (hash === "checkout") view = viewCheckout();
    else if (hash === "done") view = viewDone();
    else if (hash === "brands") view = viewBrands();
    else if (hash === "sale") view = viewSale();
    else if (hash.startsWith("brand-")) view = viewBrand(hash.slice(6));
    else if (hash === "orders") view = viewOrders();
    else if (hash === "shop") view = viewShop();
    else if (hash === "account") view = viewAccount();
    else if (hash === "addresses") view = viewAddresses();
    else if (hash.startsWith("search=")) view = viewSearch(hash.slice(7));
    else if (hash === "addr-new" || hash.startsWith("addr-edit-")) view = viewAddrForm(hash === "addr-new" ? -1 : Number(hash.slice(10)));
    else if (hash === "favorites") view = viewFavs();
    else if (hash.startsWith("order-")) view = viewOrder(hash.slice(6));
    else if (hash === "admin" && CFG.adminPage && isOwner()) view = viewAdmin();
    else if (hash === "admin-orders" && CFG.adminPage && isOwner()) view = viewAdminOrders();
    else if (hash === "admin-trading" && CFG.adminPage && isOwner()) view = viewAdminTrading();
    else if (hash === "admin-import" && CFG.adminPage && isOwner()) view = viewAdminImport();
    else if (hash === "link") view = viewLink();
    else if (hash === "delivery") view = viewDelivery();
    else if (hash === "contacts") view = viewContacts();
    else if (hash === "pricing" && CFG.pricingPage) view = viewPricing();
    else view = viewNotFound();

    const main = $("#main");
    const oldOn = $(".ptabs .ptab.is-on", main), oldBar = oldOn && oldOn.parentNode;
    const prevTab = oldOn ? { left: oldOn.offsetLeft, width: oldOn.offsetWidth, scroll: oldBar.scrollLeft } : null;
    main.innerHTML = view.html;
    document.title = view.title ? view.title + " · " + CFG.brand : CFG.brand;
    if (view.mount) view.mount(main);
    // Paint the requested screen first; rail controls and reveal effects are decorative
    // and can be attached on the next frame without delaying navigation.
    const enhanceToken = ++routeEnhanceToken;
    requestAnimationFrame(() => {
      if (enhanceToken !== routeEnhanceToken || !main.isConnected) return;
      enhanceRails(main);
      setupReveal(main);
    });
    if (hash.startsWith("p-") && byId[hash.slice(2)]) liveProduct(byId[hash.slice(2)]);
    const ptOn = $(".ptab.is-on", main);
    if (ptOn) {
      // lime pill that slides from the previous tab to the new one, no page "reload" feel
      const bar = ptOn.parentNode;
      const target = Math.max(0, ptOn.offsetLeft - (bar.clientWidth - ptOn.offsetWidth) / 2);
      const ind = document.createElement("span"); ind.className = "ptab-ind"; bar.prepend(ind);
      const place = (l, w) => { ind.style.transform = `translateX(${l}px)`; ind.style.width = w + "px"; };
      if (prevTab) {
        bar.scrollLeft = prevTab.scroll; ind.classList.add("no-anim"); place(prevTab.left, prevTab.width);
        void ind.offsetWidth; ind.classList.remove("no-anim");
        requestAnimationFrame(() => { place(ptOn.offsetLeft, ptOn.offsetWidth); bar.scrollTo({ left: target, behavior: "smooth" }); });
        // Keep tab changes instant; avoid forced layout and a fade delay on mobile.
      } else { bar.scrollLeft = target; ind.classList.add("no-anim"); place(ptOn.offsetLeft, ptOn.offsetWidth); }
    }
    if (hash.startsWith("p-") && !previousRoute.startsWith("p-")) {
      requestAnimationFrame(() => window.scrollTo(0, 0));
    } else if (restoreProductScroll) {
      const savedY = productReturnScrollY;
      restoreProductScroll = false;
      requestAnimationFrame(() => window.scrollTo(0, savedY));
    } else if (!state.keepScroll && !hash.startsWith("p-")) {
      window.scrollTo(0, 0);
    }
    state.keepScroll = false;
  }

  function setupReveal(root) {
    const els = $$(".tile, .step", root);
    if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    revealObs = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add("in"); revealObs && revealObs.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    els.forEach((el, i) => {
      el.classList.add("reveal");
      el.style.setProperty("--d", (i % 6) * 60 + "ms");
      revealObs.observe(el);
    });
  }

  function rerender() {
    state.keepScroll = true;
    state.keepFilters = true;
    onRoute();
  }

  function navigate(hash) {
    if (location.hash === "#" + hash) onRoute();
    else location.hash = hash;
  }

  /* Views */

  function mosaicSpans(n) {
    const spans = Array.from({ length: n }, () => ({ c: 2, r: 1, mc: 2, mr: 1 }));
    const fill = (start, perRow, cols, key) => {
      const left = n - start;
      if (left <= 0) return;
      const rows = Math.ceil(left / perRow);
      let idx = start;
      for (let r = 0; r < rows; r++) {
        const k = Math.floor(left / rows) + (r < left % rows ? 1 : 0);
        const base = Math.floor(cols / k), extra = cols - base * k;
        for (let j = 0; j < k; j++) spans[idx++][key] = base + (j < extra ? 1 : 0);
      }
    };
    const featDesktop = n >= 4 ? [[2, 2], [2, 2], [2, 1], [2, 1]] : [];
    featDesktop.forEach(([c, r], k) => { spans[k].c = c; spans[k].r = r; });
    fill(featDesktop.length, 3, 6, "c");
    const featPhone = n >= 3 ? [[2, 2], [2, 1], [2, 1]] : [];
    featPhone.forEach(([c, r], k) => { spans[k].mc = c; spans[k].mr = r; });
    fill(featPhone.length, 2, 4, "mc");
    return spans;
  }

  // Prefer vivid, multi-colour products in discovery shelves; keep muted basics lower.
  function vividProductScore(p) {
    const raw = [p.name, p.description, p.color, p.colorway, p.title, ...(Array.isArray(p.tags) ? p.tags : [])].filter(Boolean).join(" ").toLowerCase();
    const hues = ["red","scarlet","crimson","burgundy","wine","blue","navy","cobalt","royal blue","purple","violet","lavender","yellow","gold","mustard","orange","coral","pink","fuchsia","magenta","green","lime","emerald","teal","turquoise","cyan","multi","multicolor","multicolour"," разноцвет","красн","бордо","син","голуб","фиолет","желт","оранж","розов","зелен","изумруд","бирюз","многоцвет","разноцвет","цветн"];
    let count = 0;
    for (const hue of hues) if (raw.includes(hue)) count++;
    const multi = /multi.?colou?r|color.?block| разноцвет|многоцвет|разноцвет|colorful|vibrant|ярк/i.test(raw);
    const mutedOnly = /\b(black|white|grey|gray|beige|cream|черн|бел(ый|ая|ое)|сер(ый|ая)|бежев)\b/i.test(raw) && count <= 1;
    return Math.min(count, 5) * 2 + (multi ? 5 : 0) - (mutedOnly ? 2 : 0);
  }
  function vividFirst(a, b) {
    return vividProductScore(b) - vividProductScore(a)
      || ((b.images && b.images.length > 0) - (a.images && a.images.length > 0))
      || (b.tags.includes("hit") - a.tags.includes("hit"))
      || a.order - b.order;
  }

  // Popular first, like on Pont: items with photos and "hit" tags, top brands, then a mix of brands (max 2 per brand).
  function popularPick(list, n) {
    const rank = b => { const i = BRAND_RANK.indexOf(b); return i < 0 ? 999 : i; };
    const sorted = list.slice().sort((a, b) => ((b.images.length > 0) - (a.images.length > 0)) || (b.tags.includes("hit") - a.tags.includes("hit"))
      || ((!b.est) - (!a.est)) || (rank(a.brand) - rank(b.brand)) || a.order - b.order);
    const out = [], per = {};
    for (const p of sorted) { if ((per[p.brand] || 0) < 2) { out.push(p); per[p.brand] = (per[p.brand] || 0) + 1; if (out.length >= n) return out; } }
    for (const p of sorted) { if (!out.includes(p)) { out.push(p); if (out.length >= n) break; } }
    return out;
  }

  const homeViewCache = new Map();
  function viewHome() {
    // Render the built-in storefront immediately. The large imported feed merges in the background.
    const cacheKey = state.lang + "|" + state.homeGender;
    if (homeViewCache.has(cacheKey)) return homeViewCache.get(cacheKey);
    const g = state.homeGender;
    const pool = PRODUCTS.filter(p => p.gender === g || p.gender === "unisex");
    const hits = pool.filter(p => p.tags.includes("hit"));
    const fresh = pool.filter(p => p.tags.includes("new"));
    const heroItems = (hits.length >= 3 ? hits : pool).slice(0, 3);
    const brands = Array.from(new Set(pool.map(p => p.brand).filter(brandAllowed))).sort((a, b) => a.localeCompare(b));
    const cats = CATS.filter(c => pool.some(p => p.category === c));
    const spans = mosaicSpans(cats.length);
    const minPrice = c => Math.min.apply(null, pool.filter(p => p.category === c).map(p => p.price));
    const example = pool.find(p => p.category === "shoes") || pool[0];

    const htag = p => `<a class="htag" href="#p-${esc(p.id)}">
        ${media(p, "htag-art", true)}
        <span class="htag-brand">${esc(p.brand)}</span>
        <span class="htag-name">${esc(p.name)}</span>
        <span class="htag-price">${money(p.price)}</span>
      </a>`;

    const SNEAKER = `<svg class="app-shoe" viewBox="0 0 360 170" aria-hidden="true">
        <defs>
          <linearGradient id="gdUpper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#ECEDEA"/></linearGradient>
          <linearGradient id="gdSole" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#E4E5E1"/></linearGradient>
        </defs>
        <ellipse cx="182" cy="158" rx="160" ry="7" fill="rgba(0,0,0,.10)"/>
        <!-- upper -->
        <path d="M30 118 C28 98 40 86 62 82 L118 74 C132 58 150 44 176 40 L206 40 C214 60 234 74 262 82 C298 92 328 100 334 118 L334 126 L30 126 Z" fill="url(#gdUpper)" stroke="#2A2F2B" stroke-width="2.4" stroke-linejoin="round"/>
        <!-- toe cap panel -->
        <path d="M30 118 C30 100 42 90 64 86 L96 82 C88 96 86 110 90 124 L30 126 Z" fill="#F7F7F4" stroke="#2A2F2B" stroke-width="1.8" stroke-linejoin="round"/>
        <!-- heel panel + lime pull tab -->
        <path d="M262 82 C292 90 324 98 334 116 L334 126 L270 126 C262 112 258 96 262 82 Z" fill="#F7F7F4" stroke="#2A2F2B" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M318 96 L332 92 L336 112 L326 114 Z" fill="#BDFF14" stroke="#2A2F2B" stroke-width="1.8" stroke-linejoin="round"/>
        <!-- side panel: plain G&D-style lime band (own design, no logo) -->
        <path d="M112 112 C150 100 200 96 252 104" fill="none" stroke="#BDFF14" stroke-width="7" stroke-linecap="round"/>
        <!-- eyestay + laces -->
        <path d="M150 52 C166 74 196 86 232 90" fill="none" stroke="#2A2F2B" stroke-width="1.8"/>
        <g fill="#2A2F2B"><circle cx="160" cy="58" r="2.2"/><circle cx="172" cy="68" r="2.2"/><circle cx="186" cy="76" r="2.2"/><circle cx="202" cy="82" r="2.2"/></g>
        <g stroke="#2A2F2B" stroke-width="3.2" stroke-linecap="round"><path d="M146 66 L164 56"/><path d="M156 76 L176 66"/><path d="M168 84 L190 74"/><path d="M182 90 L204 80"/></g>
        <!-- toe perforation -->
        <g fill="#B8BAB5"><circle cx="48" cy="104" r="1.4"/><circle cx="56" cy="100" r="1.4"/><circle cx="64" cy="97" r="1.4"/><circle cx="52" cy="110" r="1.4"/><circle cx="60" cy="106" r="1.4"/><circle cx="68" cy="103" r="1.4"/><circle cx="76" cy="100" r="1.4"/></g>
        <!-- stitching -->
        <path d="M36 120 C40 104 52 94 70 90" fill="none" stroke="#9A9D98" stroke-width="1.2" stroke-dasharray="3 3"/>
        <path d="M266 86 C262 98 264 112 272 122" fill="none" stroke="#9A9D98" stroke-width="1.2" stroke-dasharray="3 3"/>
        <!-- tongue -->
        <path d="M176 40 C172 30 182 24 196 26 C206 28 210 34 206 40 Z" fill="#F7F7F4" stroke="#2A2F2B" stroke-width="2" stroke-linejoin="round"/>
        <!-- sole -->
        <path d="M22 126 H342 Q350 126 348 136 Q346 150 332 150 H34 Q18 150 18 138 Q18 126 22 126 Z" fill="url(#gdSole)" stroke="#2A2F2B" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M26 134 H342" fill="none" stroke="#B8BAB5" stroke-width="1.2"/>
        <path d="M30 143 H338" fill="none" stroke="#B8BAB5" stroke-width="1" stroke-dasharray="2 4"/>
      </svg>`;
    const PHONE = `<div class="app-phone" aria-hidden="true">
        <div class="app-notch"></div>
        <div class="app-status"><span>9:41</span><span class="app-bars"></span></div>
        <div class="app-back">‹</div>
        ${SNEAKER}
        <div class="app-meta"><span class="app-chip">GD</span><span class="app-line"></span><span class="app-line short"></span></div>
      </div>`;
    const L = (r, e) => (state.lang === "ru" ? r : e);
    const FRAME = `<span class="ps-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
    const slides = [{
      cls: "pslide pslide-solo pslide-pink",
      body: `<div class="ps-solo"><h2>${L("Новый сезон — новые образы", "New season, new looks")}</h2></div>`
    }, {
      cls: "pslide pslide-solo pslide-blue",
      body: `<div class="ps-solo"><h2>${L("Любимые бренды со всего мира", "Your favourite brands from around the world")}</h2></div>`
    }];

    const slideHtml = slides.map((s, i) => `<div class="slide ${s.cls}${i === 0 ? " is-on" : ""}" role="group" aria-roledescription="slide" aria-label="${i + 1} / ${slides.length}"${i ? ' aria-hidden="true"' : ""}><div class="slide-grid">${s.body}</div></div>`).join("");
    const dots = slides.length > 1
      ? `<div class="dots">${slides.map((_, i) => `<button type="button" class="dot" data-action="slide" data-i="${i}" aria-label="${t("slide_n", { n: i + 1 })}" aria-current="${i === 0}"></button>`).join("")}</div>`
      : "";

    const HOME_REFERENCE_SHOES = ["pont-156504542", "pont-628329117", "pont-642919133", "pont-627022554"];
    const homeCategory = p => {
      // The four reference sneakers belong in the homepage sneaker shelf.
      if (HOME_REFERENCE_SHOES.includes(p.id)) return "shoes";
      // Use the same normalized classifier as catalog/search so home shelves
      // and category pages never disagree (e.g. Adidas Nite Jogger -> shoes).
      const normalized = inferCatalogCategory(p);
      if (normalized === "shoes" || normalized === "backpacks" || normalized === "bags" ||
          normalized === "jackets" || normalized === "coats" || normalized === "pants" ||
          normalized === "shorts" || normalized === "hoodies" || normalized === "tshirts" ||
          normalized === "socks" || normalized === "underwear" || normalized === "caps" ||
          normalized === "watches" || normalized === "eyewear" || normalized === "belts") return normalized;
      return p.category || normalized;
    };
    const categoryOrder = ["shoes", "jackets", "coats", "pants", "tshirts", "hoodies", "shorts", "backpacks", "bags", "socks", "underwear", "watches", "caps", "beanies", "eyewear", "belts", "luggage", "accessories"];
    const categorySections = categoryOrder.map(cat => {
      const approvedHomeShoes = ["pont-156504542", "pont-628329117", "pont-642919133", "pont-627022554"];
      const items = pool.filter(p => {
        if (!Array.isArray(p.images) || !p.images.length) return false;
        if (cat === "shoes") {
          if (approvedHomeShoes.includes(p.id)) return true;
          if (homeCategory(p) !== "shoes") return false;
          return !/boot|chukka|chelsea|1460|2976|jadon|6-inch|hiker|ботин|slide|clog|sandal|arizona|boston|milano|gizeh|zurich|slipper|tasman|tazz|calm|mule|adilette|сандал|тапоч|шлепан/i.test(p.name || "");
        }
        return homeCategory(p) === cat;
      }).sort((a, b) => {
        if (cat === "shoes") {
          const ai = approvedHomeShoes.indexOf(a.id), bi = approvedHomeShoes.indexOf(b.id);
          if (ai !== bi) return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
        }
        return vividFirst(a, b);
      }).slice(0, cat === "shoes" ? 30 : 20);
      if (!items.length) return "";
      const title = cat === "shoes" ? L("Кроссовки", "Sneakers") : cat === "backpacks" ? L("Рюкзаки", "Backpacks") : catName(cat);
      return `<section class="ab-category ab-category-${cat}">
        <div class="ab-category-head"><h2>${esc(title)}</h2><a href="#catalog-${cat === "backpacks" ? "bags" : cat}">${L("Смотреть все", "View all")} <span>→</span></a></div>
        <div class="ab-category-grid">${items.map(card).join("")}</div>
      </section>`;
    }).join("");
    // Stable homepage brand rail: keep the same first brands after refresh,
    // regardless of which product-feed chunks have arrived at render time.
    const brandPriority = ["Nike", "Adidas", "New Balance", "Jordan", "Lacoste", "Levi's", "Timberland"];
    const brandOrder = brandPriority.concat(BRAND_RANK.filter(b => !brandPriority.includes(b)), brands.filter(b => !brandPriority.includes(b) && !BRAND_RANK.includes(b)).sort((a,b) => a.localeCompare(b)));
    const brandTiles = brandOrder.filter((name, index) =>
      (brandPriority.includes(name) || brands.includes(name)) &&
      !/^(unknown|неизвестно|undefined|null)$/i.test(String(name).trim())
    );
    const brandsSection = brandTiles.length ? `<section class="ab-home-brands">
      <div class="ab-category-head"><h2>${L("Бренды","Brands")}</h2><a href="#brands">${L("Все","All")} <span>›</span></a></div>
      <div class="ab-home-brand-wrap"><div class="ab-home-brand-rail">${brandTiles.map((name, i) => `<a class="ab-home-brand" href="#brand-${encodeURIComponent(name)}">
        <span class="ab-home-brand-logo">${brandLogo(name, "", i < 16)}</span><span>${esc(name)}</span>
      </a>`).join("")}</div><button class="ab-brand-prev" type="button" aria-label="${L("Предыдущие бренды","Previous brands")}">‹</button><button class="ab-brand-next" type="button" aria-label="${L("Следующие бренды","Next brands")}">›</button></div>
    </section>` : "";
    // Keep the original homepage brand shelf and sneaker shelf. The extra ten
    // sneaker cards are appended to the existing shoe grid and shown on phones only.
    const html = brandsSection + categorySections;

    const result = {
      html,
      title: "",
      mount(root) {
        const brandRail = $(".ab-home-brand-rail", root);
        const brandNext = $(".ab-brand-next", root);
        const brandPrev = $(".ab-brand-prev", root);
        if (brandRail) {
          const updateBrandArrows = () => {
            const maxScroll = Math.max(0, brandRail.scrollWidth - brandRail.clientWidth);
            const canScroll = maxScroll > 2;
            if (brandPrev) {
              brandPrev.hidden = !canScroll;
              brandPrev.disabled = !canScroll || brandRail.scrollLeft <= 2;
              brandPrev.setAttribute("aria-disabled", String(brandPrev.disabled));
            }
            if (brandNext) {
              brandNext.hidden = !canScroll;
              brandNext.disabled = !canScroll || brandRail.scrollLeft >= maxScroll - 2;
              brandNext.setAttribute("aria-disabled", String(brandNext.disabled));
            }
          };
          const moveBrands = direction => {
            const first = $(".ab-home-brand", brandRail);
            const gap = first ? parseFloat(getComputedStyle(brandRail).columnGap || getComputedStyle(brandRail).gap || 0) : 10;
            const step = first ? first.getBoundingClientRect().width + gap : Math.max(brandRail.clientWidth * 0.8, 160);
            brandRail.scrollBy({ left: direction * step * Math.max(1, Math.floor(brandRail.clientWidth / Math.max(step, 1))), behavior: "smooth" });
          };
          if (brandNext) brandNext.addEventListener("click", () => moveBrands(1));
          if (brandPrev) brandPrev.addEventListener("click", () => moveBrands(-1));
          brandRail.addEventListener("scroll", updateBrandArrows, { passive: true });
          requestAnimationFrame(updateBrandArrows);
        }
        const track = $(".ads-track", root);
        if (track) {
          const adDots = $$(".ads-dots .dot", root);
          const cards = $$(".ad-card", track);
          let ai = 0, adPaused = false;
          const go = n => {
            ai = (n + cards.length) % cards.length;
            track.scrollTo({ left: cards[ai].offsetLeft - track.offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          };
          state.adGo = go;
          track.addEventListener("scroll", () => {
            const x = track.scrollLeft;
            let best = 0;
            cards.forEach((c, k) => { if (Math.abs(c.offsetLeft - track.offsetLeft - x) < Math.abs(cards[best].offsetLeft - track.offsetLeft - x)) best = k; });
            ai = best;
            adDots.forEach((d, k) => d.setAttribute("aria-current", String(k === best)));
            cards.forEach((c, k) => c.classList.toggle("is-on", k === best));
          }, { passive: true });
          cards[0] && cards[0].classList.add("is-on");
          ["pointerenter", "focusin", "touchstart"].forEach(ev => track.addEventListener(ev, () => { adPaused = true; }, { passive: true }));
          ["pointerleave", "focusout", "touchend"].forEach(ev => track.addEventListener(ev, () => { adPaused = false; }, { passive: true }));
          if (cards.length > 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
            adTimer = setInterval(() => { if (!adPaused && !document.hidden) go(ai + 1); }, 4000);
          }
        }

        const slideEls = $$(".slide", root);
        const dotEls = $$(".slides ~ .dots .dot", root);
        if (slideEls.length < 2) return;
        let current = 0;
        const show = n => {
          current = (n + slideEls.length) % slideEls.length;
          slideEls.forEach((s, k) => {
            s.classList.toggle("is-on", k === current);
            if (k === current) s.removeAttribute("aria-hidden");
            else s.setAttribute("aria-hidden", "true");
          });
          dotEls.forEach((d, k) => d.setAttribute("aria-current", String(k === current)));
        };
        state.showSlide = show;

        const promo = $(".promo", root);
        let paused = false;
        promo.addEventListener("mouseenter", () => { paused = true; promo.classList.add("is-paused"); });
        promo.addEventListener("mouseleave", () => { paused = false; promo.classList.remove("is-paused"); });
        promo.addEventListener("focusin", () => { paused = true; promo.classList.add("is-paused"); });
        promo.addEventListener("focusout", () => { paused = false; promo.classList.remove("is-paused"); });

        let startX = null;
        promo.addEventListener("touchstart", e => { startX = e.touches[0].clientX; }, { passive: true });
        promo.addEventListener("touchend", e => {
          if (startX === null) return;
          const dx = e.changedTouches[0].clientX - startX;
          startX = null;
          if (Math.abs(dx) > 50) show(current + (dx < 0 ? 1 : -1));
        });

        // 10-second slides; the active dot fills up while the slide is shown (pauses on hover)
        const SLIDE_MS = 10000;
        let elapsed = 0, last = performance.now(), seen = current;
        const tick = now => {
          const dt = Math.min(now - last, 100); last = now;
          if (current !== seen) { seen = current; elapsed = 0; }
          if (!paused && !document.hidden) {
            elapsed += dt;
            if (elapsed >= SLIDE_MS) { elapsed = 0; show(current + 1); seen = current; }
          }
          sliderRaf = requestAnimationFrame(tick);
        };
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) sliderRaf = requestAnimationFrame(tick);
      }
    };
    homeViewCache.set(cacheKey, result);
    return result;
  }

  const APPROVED_BRANDS = new Set([
    "lacoste","levi's","levis","puma","adidas","adidas originals","nike","gucci","prada","asics","armani","emporio armani","armani exchange",
    "burberry","louis vuitton","chanel","dior","versace","balenciaga","calvin klein","tommy hilfiger","ralph lauren","polo ralph lauren",
    "the north face","new balance","361°","361 degrees","reebok","converse","vans","timberland","jordan","salomon","under armour","new era","stone island",
    "carhartt wip","uniqlo","coach","michael kors","fendi","givenchy","hermes","hermès","moncler","hugo boss","boss","diesel","guess",
    "fila","skechers","on running","on","hoka","crocs","oakley","ray-ban","rayban","swatch","casio","tissot","seiko","rolex","omega",
    "new balance numeric","asics tiger","onitsuka tiger","mizuno","brooks","saucony","altra","merrell","columbia","patagonia","arc'teryx",
    "arcteryx","salomon advanced","helly hansen","mammut","peak performance","napapijri","canada goose","moose knuckles","woolrich",
    "ralph lauren purple label","polo","tom ford","loewe","celine","bottega veneta","saint laurent","ysl","valentino","alexander mcqueen",
    "alexander wang","maison margiela","maison kitsune","ami paris","jacquemus","mcm","vivienne westwood","off-white","오프화이트",
    "fear of god","essentials","supreme","stussy","bape","a bathing ape","human made","kith","represent","rhude","gallery dept",
    "chrome hearts","diesel","g-star raw","lee","wrangler","mango","zara","cos","massimo dutti","arket","weekday","& other stories",
    "h&m","gap","old navy","banana republic","abercrombie & fitch","hollister","superdry","selected homme","ted baker","reiss",
    "allsaints","barbour","fred perry","ben sherman","pretty green","gant","brooks brothers","j.crew","jcrew","lululemon","alo yoga",
    "gymshark","under armour","champion","kappa","umbro","diadora","ellesse","hummel","joma","asics","hoka one one","on running",
    "birkenstock","dr. martens","dr martens","clarks","ugg","timberland","ecco","geox","skechers","crocs","new era","mitchell & ness",
    "oakley","ray-ban","rayban","polaroid","tommy jeans","calvin klein jeans","guess jeans","lee cooper","diesel","ganni","sandro",
    "maje","ba&sh","sezane","reformation","coach","kate spade","tory burch","longchamp","furla","marc jacobs"," michael kors",
    "tumi","samsonite","rimowa","patek philippe","audemars piguet","richard mille","cartier","tag heuer","longines","breitling",
    "iwc","hublot","tudor","panerai","zenith","grand seiko","citizen","orient","fossil","garmin","apple","swarovski","pandora",
    "swarovski","tiffany & co","tiffany","boucheron","chaumet","bulgari","bvlgari","harry winston","piaget","chopard"
  ]);;
  const brandAllowed = name => APPROVED_BRANDS.has(String(name || "").trim().toLowerCase());
  function brandsFor(cat) {
    return Array.from(new Set(PRODUCTS.filter(p => brandAllowed(p.brand) && (cat === "all" || p.category === cat)).map(p => p.brand)))
      .sort((a, b) => a.localeCompare(b));
  }

  const BRANDS = (function () {
    const list = (window.GD_BRANDS || []).map(b => Object.assign({}, b));
    const known = new Set(list.map(b => b.name));
    PRODUCTS.forEach(p => { if (!known.has(p.brand)) { known.add(p.brand); list.push({ name: p.brand, popular: false, premium: false, group: "fashion" }); } });
    const agg = {};
    PRODUCTS.forEach(p => { const a = agg[p.brand] || (agg[p.brand] = { n: 0, min: Infinity }); a.n++; if (p.price < a.min) a.min = p.price; });
    list.forEach(b => { const a = agg[b.name]; b.count = a ? a.n : 0; b.from = a ? a.min : null; });
    const sum = {}; PRODUCTS.forEach(p => { sum[p.brand] = (sum[p.brand] || 0) + p.price; });
    list.forEach(b => { b.budget = !b.premium && b.count > 0 && sum[b.name] / b.count < 1300000; });
    // Keep the complete brand directory visible; product counts update from imported catalog data.
    return list.filter(b => brandAllowed(b.name)).sort((a, b) => a.name.localeCompare(b.name, "en"));
  })();
  const brandLetter = name => {
    const ch = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").charAt(0).toUpperCase();
    return /[A-Z]/.test(ch) ? ch : "#";
  };

  const ICO_GRID = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>`;
  const ICO_FIRE = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 21c-3.6 0-6-2.4-6-5.6 0-3.4 2.6-5 3.4-8.4 1.6 1.2 2.2 2.8 2.2 4.2 1-.6 1.8-1.8 2-3.2 2 1.6 4.4 4.2 4.4 7.4 0 3.2-2.4 5.6-6 5.6Z"/><path d="M12 21c-1.5 0-2.6-1-2.6-2.5 0-1.6 1.3-2.4 2.1-3.8 1.4 1 3.1 2.2 3.1 3.8 0 1.5-1.1 2.5-2.6 2.5Z"/></svg>`;
  const ICO_TAG = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12.3V4.5a1 1 0 0 1 1-1h7.8l8.2 8.2a1.4 1.4 0 0 1 0 2l-6.3 6.3a1.4 1.4 0 0 1-2 0Z"/><circle cx="8" cy="8" r="1.4"/></svg>`;
  const ICO_CROWN = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 8l4 4 4-6 4 6 4-4-1.6 10H5.6L4 8Z"/><path d="M6 20.5h12"/></svg>`;

  function brandLogo(name, cls, eager) {
    const local = (window.BRAND_LOGOS_LOCAL || {})[name] || ((window.GD_BRANDS || []).find(b => b.name === name) || {}).logo;
    const dom = (window.GD_BRAND_DOMAINS || {})[name];
    const tok = CFG.logoDevToken;
    const ldev = tok && dom ? `https://img.logo.dev/${encodeURIComponent(dom)}?token=${encodeURIComponent(tok)}&size=256&format=png&retina=true&fallback=404` : "";
    const bf = CFG.brandfetchClientId && dom ? `https://cdn.brandfetch.io/domain/${encodeURIComponent(dom)}/h/240/w/480/theme/dark/fallback/404/logo.png?c=${encodeURIComponent(CFG.brandfetchClientId)}` : "";
    // Restore the original full brand logos; keep the existing carousel and tile layout unchanged.
    const src = local || ldev || bf;
    if (!src) return '<span class="brand-mark-empty" aria-hidden="true"></span>';
    const fallback = !local && ldev && bf ? `if(!this.dataset.f){this.dataset.f="1";this.src="${bf}";return;}` : "";
    return `<img class="blogo ${cls || ""}" src="${esc(src)}" alt="" aria-hidden="true" referrerpolicy="strict-origin-when-cross-origin" ${eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"'} decoding="async" width="80" height="80" onerror="${esc(fallback)}this.hidden=true">`;
  }
  function wordmark(name) {
    // Plain text wordmark (no official logos): style varies a little by brand for a varied grid.
    const h = Array.from(name).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const styles = ["wm-a", "wm-b", "wm-c", "wm-d"];
    const long = name.length > 12 ? " wm-long" : "";
    return `<span class="wm ${styles[h % styles.length]}${long}" aria-hidden="true">${esc(name)}</span>`;
  }

  function viewBrands() {
    const html = `<section class="wrap page brands2">
      <nav class="crumbs" aria-label="${t("crumbs")}"><a href="#home">${t("tab_home")}</a><span>/</span><span>${t("nav_brands")}</span></nav>
      <div class="page-head"><h1>${t("nav_brands")}</h1></div>
      <div class="br-top">
      <div class="br-pills" role="group" aria-label="${t("br_tabs")}">
        ${[["all", ICO_GRID], ["popular", ICO_FIRE], ["premium", ICO_CROWN], ["budget", ICO_TAG]].map(([k, ico]) => `<button type="button" class="br-pill" data-action="br-tab" data-k="${k}" aria-pressed="${state.brTab === k}">${ico}<span>${k === "budget" ? (state.lang === "ru" ? "Бюджетные" : "Budget") : t("br_" + k)}</span></button>`).join("")}
      </div>
      <div class="br-search2">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4" stroke-linecap="round"/></svg>
        <label class="sr" for="brQ">${t("br_search_ph")}</label>
        <input id="brQ" type="search" autocomplete="off" placeholder="${t("br_search_ph")}" value="${esc(state.brQ)}">
      </div>
      </div>
      <div class="br-letters2" id="brLetters" role="group" aria-label="${t("br_letters")}"></div>
      <div class="br-grid2" id="brGrid"></div>
    </section>`;
    return {
      html,
      title: t("nav_brands"),
      mount(root) {
        $("#brQ", root).addEventListener("input", e => { state.brQ = e.target.value.trim(); updateBrands(); });
        updateBrands();
      }
    };
  }

  function updateBrands() {
    const grid = $("#brGrid");
    if (!grid) return;
    const q = state.brQ.toLowerCase();
    const base = BRANDS.filter(b => (state.brTab === "all" || b[state.brTab]) && (!q || b.name.toLowerCase().includes(q)));
    const letters = ["#"].concat(Array.from(new Set(base.map(b => brandLetter(b.name)).filter(l => l !== "#"))).sort());
    const hasHash = base.some(b => brandLetter(b.name) === "#");
    if (state.brLetter !== "all" && !base.some(b => brandLetter(b.name) === state.brLetter)) state.brLetter = "all";
    $("#brLetters").innerHTML = ["all"].concat(letters.filter(l => l !== "#" || hasHash)).map(l => `<button type="button" class="br-let" data-action="br-letter" data-l="${esc(l)}" aria-pressed="${state.brLetter === l}">${l === "all" ? t("br_all") : esc(l)}</button>`).join("");
    // Famous brands first (Pont's first row, then brands known in the CIS), lesser-known ones at the bottom.
    const rk = n => { const i = BRAND_RANK.indexOf(n); return i < 0 ? 9999 : i; };
    const tier = b => rk(b.name) < 9999 ? 0 : b.popular ? 1 : b.premium ? 2 : /^[^A-Za-z]/.test(b.name) ? 4 : 3;
    const list = base.filter(b => state.brLetter === "all" || brandLetter(b.name) === state.brLetter)
      .sort((a, b) => (tier(a) - tier(b)) || (rk(a.name) - rk(b.name)) || (b.count - a.count) || a.name.localeCompare(b.name, "en"));
    $$('[data-action="br-tab"]').forEach(x => x.setAttribute("aria-pressed", String(x.dataset.k === state.brTab)));
    grid.innerHTML = list.length ? list.map((b, bi) => `<div class="br-entry">
        <button type="button" class="br-card" data-action="brand" data-brand="${esc(b.name)}" data-g="all" aria-label="${esc(b.name)}">
          <span class="br-card-mark">${brandLogo(b.name, "", bi < 16)}</span>
        </button>
        <span class="br-card-name">${esc(b.name)}</span>
      </div>`).join("") : `<div class="empty"><p>${t("br_none")}</p></div>`;
  }

  // ===== Search results page (Pont layout) =====
  const SHOE_EU = s => { const n = parseFloat(String(s).replace(",", ".")); return isNaN(n) ? null : n; };
  function sizeIn(sys, z) {
    const n = SHOE_EU(z);
    if (n === null || n < 30 || n > 50) return String(z);
    const fmt = x => String(Math.round(x * 2) / 2);
    return sys === "US" ? fmt(n - 33) : sys === "UK" ? fmt(n - 33.5) : sys === "RU" ? fmt(n - 1) : String(z);
  }
  const isShoeProduct = p => !!p && (p.category === "shoes" || /(?:shoe|sneaker|trainer|footwear|кроссов|обув|ботин|туфл)/i.test(String(p.category || "") + " " + String(p.name || "")));
  const DEPT = p => (p.category === "shoes" ? "shoes" : ACC.includes(p.category) ? "acc" : "wear");
  // Pont-style listing: crumbs, title + count, picture tiles, left filters (price, size EU/US/RU/UK), sort, 4-column grid.
  function viewListing(cfg) {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    const all = cfg.key.startsWith("c:shoes:") ? cfg.all.slice().sort(vividFirst) : cfg.all;
    if (!state.sf || state.sf.q !== cfg.key) state.sf = { q: cfg.key, mq: cfg.initialQuery || "", dept: "all", min: "", max: "", sys: "EU", sizes: [], brands: [], bq: "", sort: cfg.sort || "rel", shown: 100 };
    const sf = state.sf;
    const tileFn = {}; 
    const depts = cfg.tiles.map(([k, n, fn]) => { tileFn[k] = fn; return [k, n, all.filter(fn)]; }).filter(d => d[2].length);
    const inTile = p => sf.dept === "all" || !tileFn[sf.dept] || tileFn[sf.dept](p);
    return {
      title: cfg.title,
      html: `<section class="wrap page srch">
        <nav class="crumbs" aria-label="${t("crumbs")}">${cfg.crumbs}</nav>
        <div class="srch-topline">
          <div class="srch-head"><h1>${cfg.h1}</h1><p class="muted" id="srCount"></p></div>
          <form class="srch-msearch" id="srMs" role="search"><input id="srMq" type="search" placeholder=" " aria-label="${L("Поиск товаров, брендов, категорий", "Search products, brands, categories")}" value="${esc(sf.mq || "")}" autocomplete="off"><span class="srch-ph-roll" aria-hidden="true"><span>Поиск товаров, брендов, категорий</span><span>Бренд или модель</span><span>Чёрные кроссовки</span><span>Фиолетовая кофта</span><span>Рюкзак или сумка</span></span><button type="submit" aria-label="${L("Искать", "Search")}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5" stroke-linecap="round"/></svg></button></form>
        </div>
        <div class="srch-depts">${depts.slice(0, sf.showMoreDepts ? depts.length : 11).map(([k, n, list]) => `<button type="button" class="srch-dept" data-dept="${k}" aria-pressed="${sf.dept === k}"><span class="srch-dept-pic">${media((k === "shoes" || k === "snk" || k === "sport") ? list.slice().sort((a,b) => { const vivid = p => /multi|pink|green|blue|red|yellow|orange|purple|teal|turquoise|color|розов|зелён|зелен|син|голуб|красн|жёлт|желт|оранж|фиолет|бирюз|разноцвет/i.test([p.colorName?.ru,p.colorName?.en,p.name].filter(Boolean).join(" ")); return Number(vivid(b))-Number(vivid(a)) || Number(!!b.images.length)-Number(!!a.images.length); }).find(p => p.images.length) || list[0] : list.find(p => p.images.length) || list[0], "sd-art")}</span><span>${n}</span></button>`).join("")}${depts.length > 11 ? `<button type="button" class="srch-dept srch-dept-more" data-dept-more="1"><span class="srch-dept-pic"><b>${sf.showMoreDepts ? L("Скрыть", "Less") : L("Ещё " + (depts.length - 11), "More " + (depts.length - 11))}</b><span aria-hidden="true">⌄</span></span></button>` : ""}</div>
        <div class="srch-mbar">
          <label class="srch-msort"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 4v16M3.5 7.5 7 4l3.5 3.5M17 20V4M13.5 16.5 17 20l3.5-3.5"/></svg>
            <select id="srSortM" aria-label="${L("Сортировка", "Sort")}">${[["rel", L("Релевантные", "Relevant")], ["asc", L("Сначала дешевле", "Cheapest first")], ["desc", L("Сначала дороже", "Most expensive first")], ["new", L("Новинки", "New")]].map(([k, n]) => `<option value="${k}" ${sf.sort === k ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <div class="srch-gender-switch" role="group" aria-label="${L("Для кого", "Shop by gender")}">
            <button type="button" data-action="listing-gender" data-g="men" aria-pressed="${state.filters.gender === "men"}">${L("Мужчинам", "Men")}</button>
            <button type="button" data-action="listing-gender" data-g="women" aria-pressed="${state.filters.gender === "women"}">${L("Женщинам", "Women")}</button>
          </div>
          <button type="button" class="srch-mfbtn" data-open="all">${L("Фильтры", "Filters")} <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg><b id="srFn" hidden></b></button>
        </div>
        <div class="srch-mchips">${[["size", L("Размер", "Size")], ["price", L("Цена", "Price")], ["brand", L("Бренд", "Brand")]].map(([k, n]) => `<button type="button" class="srch-mchip" data-open="${k}">${n} <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`).join("")}</div>
        <div class="srch-grid">
          <div class="srch-sheet-back" id="srBack"></div>
          <aside class="srch-side" id="srSide">
            <div class="srch-sheet-head"><b>${L("Фильтры", "Filters")}</b><button type="button" id="srClose" aria-label="${L("Закрыть", "Close")}">✕</button></div>
            <span id="srSecPrice"></span>
            <h3>${L("Цена, сум", "Price, UZS")}</h3>
            <div class="srch-price"><input id="srMin" inputmode="numeric" placeholder="${L("от", "from")}" value="${esc(sf.min)}"><span>—</span><input id="srMax" inputmode="numeric" placeholder="${L("до", "to")}" value="${esc(sf.max)}"></div>
            <h3 id="srSecSize">${L("Размер", "Size")}</h3>
            <div class="srch-sys">${["EU", "US", "UK"].map(x => `<button type="button" data-sys="${x}" aria-pressed="${sf.sys === x}">${x}</button>`).join("")}</div>
            <div class="srch-sizes" id="srSizes"></div>
            <h3 class="srch-bh" id="srSecBrand">${L("Бренды", "Brands")}</h3>
            <label class="srch-bq"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="srBq" type="search" placeholder="${L("Поиск бренда", "Search brand")}" value="${esc(sf.bq)}" autocomplete="off"></label>
            <div class="srch-brands" id="srBrands"></div>
            <button type="button" class="srch-reset" id="srReset">${L("Сбросить фильтры", "Reset filters")}</button>
            <button type="button" class="btn btn-primary srch-apply" id="srApply"></button>
          </aside>
          <div class="srch-main">
            <div class="srch-bar"><select id="srSort" aria-label="${L("Сортировка", "Sort")}">
              ${[["rel", L("Релевантные", "Relevant")], ["asc", L("Сначала дешевле", "Price: low to high")], ["desc", L("Сначала дороже", "Price: high to low")], ["new", L("Новинки", "New")]].map(([k, n]) => `<option value="${k}" ${sf.sort === k ? "selected" : ""}>⇅ ${n}</option>`).join("")}
            </select></div>
            <div class="grid srch-cards" id="srCards"></div>
            <button type="button" class="btn srch-more" id="srMore" hidden>${L("Показать ещё", "Show more")}</button>
          </div>
        </div>
      </section>`,
      mount(root) {
        const side = $("#srSide", root);
        const openSheet = sec => {
          side.classList.add("is-open"); $("#srBack", root).classList.add("is-open"); document.body.classList.add("noscroll");
          const target = { price: "#srSecPrice", size: "#srSecSize", brand: "#srSecBrand" }[sec];
          if (target) setTimeout(() => { const el = $(target, root); if (el) side.scrollTop = el.offsetTop - 60; }, 30);
        };
        const closeSheet = () => { side.classList.remove("is-open"); $("#srBack", root).classList.remove("is-open"); document.body.classList.remove("noscroll"); };
        const num = v => Number(String(v).replace(/\D/g, "")) || 0;
        const draw = () => {
          const base = all.filter(inTile);
          const sizes = Array.from(new Set(base.flatMap(p => p.sizes))).filter(z => z !== "One size");
          const shoe = sizes.filter(z => SHOE_EU(z) !== null).sort((a, b) => SHOE_EU(a) - SHOE_EU(b));
          const rest = sizes.filter(z => SHOE_EU(z) === null);
          $("#srSizes", root).innerHTML = shoe.concat(rest).slice(0, 80).map(z => `<label class="srch-size"><input type="checkbox" value="${esc(z)}" ${sf.sizes.includes(z) ? "checked" : ""}><span>${esc(sizeIn(sf.sys, z))}</span></label>`).join("") || `<p class="muted small">—</p>`;
          const bc = {}; base.forEach(p => { bc[p.brand] = (bc[p.brand] || 0) + 1; });
          const rk = n => { const i = BRAND_RANK.indexOf(n); return i < 0 ? 9999 : i; };
          const bq = sf.bq.toLowerCase();
          const blist = Object.keys(bc).filter(n => !bq || n.toLowerCase().includes(bq))
            .sort((a, c) => (sf.brands.includes(c) - sf.brands.includes(a)) || (rk(a) - rk(c)) || (bc[c] - bc[a]) || a.localeCompare(c));
          $("#srBrands", root).innerHTML = blist.slice(0, 60).map(n => `<label class="srch-brand"><input type="checkbox" value="${esc(n)}" ${sf.brands.includes(n) ? "checked" : ""}><span>${esc(n)}</span><i>${bc[n]}</i></label>`).join("") || `<p class="muted small">—</p>`;
          let list = base.filter(p => (!sf.brands.length || sf.brands.includes(p.brand)) && (!sf.min || p.price >= num(sf.min)) && (!sf.max || p.price <= num(sf.max)) && (!sf.sizes.length || p.sizes.some(z => sf.sizes.includes(z) && !isSoldOut(p, z))));
          if (sf.sort === "asc") list = list.slice().sort((a, b) => a.price - b.price);
          else if (sf.sort === "desc") list = list.slice().sort((a, b) => b.price - a.price);
          else if (sf.sort === "new") list = list.slice().sort((a, b) => (b.tags.includes("new") - a.tags.includes("new")) || a.order - b.order);
          else list = list.slice().sort((a, b) => {
            if (String(cfg.key || "").startsWith("c:shoes:")) {
              const featured = ["pont-612174944", "pont-626498836", "pont-609244820", "pont-600457903"];
              const ai = featured.indexOf(a.id), bi = featured.indexOf(b.id);
              const ar = ai < 0 ? 999 : ai, br = bi < 0 ? 999 : bi;
              if (ar !== br) return ar - br;
            }
            return vividFirst(a, b);
          });
          if (sf.mq) {
            const norm = v => String(v || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/gi, " ").trim();
            const q = norm(sf.mq), tokens = q.split(/\s+/).filter(Boolean);
            const colors = [
              [/фиолет|лилов|сиренев|purple|violet|lilac/i, ["фиолет","лилов","сирен","purple","violet","lilac"]],
              [/желт|золот|горчич|yellow|gold/i, ["желт","золот","горчич","yellow","gold"]],
              [/розов|малин|фукси|pink|magenta/i, ["розов","малин","фукси","pink","magenta"]],
              [/красн|бордов|red|burgundy/i, ["красн","бордов","red","burgundy"]],
              [/син|голуб|бирюз|blue|navy|teal/i, ["син","голуб","бирюз","blue","navy","teal"]],
              [/зелен|салатов|хаки|green|lime/i, ["зелен","салатов","хаки","green","lime"]],
              [/черн|black/i, ["черн","black"]],
              [/бел|молочн|кремов|white|cream/i, ["бел","молочн","кремов","white","cream"]]
            ];
            const categories = [
              [/кроссов|кед|sneaker|trainer/i, p => DEPT(p) === "shoes"],
              [/куртк|пуховик|пальто|jacket|coat/i, p => /jacket|coat|outer|куртк|пальто/i.test(String(p.category)+" "+p.name)],
              [/футболк|tshirt|tee/i, p => /shirt|tee|top|футболк/i.test(String(p.category)+" "+p.name)],
              [/кофт|свитер|худи|свитшот|hoodie|sweater/i, p => /wear|hoodie|sweater|кофт|свитер|худи/i.test(String(p.category)+" "+p.name)],
              [/рюкзак|backpack/i, p => /backpack|bag|рюкзак/i.test(String(p.category)+" "+p.name)],
              [/сумк|bag|handbag/i, p => /bag|accessor|сумк/i.test(String(p.category)+" "+p.name)],
              [/трус|underwear|brief/i, p => /underwear|brief|lingerie|трус/i.test(String(p.category)+" "+p.name)]
            ];
            const color = colors.find(([re]) => re.test(q));
            const category = categories.find(([re]) => re.test(q));
            const other = tokens.filter(w => !colors.some(([re]) => re.test(w)) && !categories.some(([re]) => re.test(w)));
            list = list.filter(p => {
              const colorText = norm([p.colorName?.ru,p.colorName?.en,p.name].join(" "));
              const text = norm([p.brand,p.name,p.category,catName(p.category),p.subcategory,p.productType,p.colorName?.ru,p.colorName?.en].join(" "));
              if (category && !category[1](p)) return false;
              if (color && !color[1].some(alias => colorText.includes(alias))) return false;
              return other.every(w => text.includes(w));
            });
          }
          $("#srCount", root).textContent = plural(list.length, "items");
          const nf = (sf.dept !== "all" ? 1 : 0) + sf.sizes.length + sf.brands.length + (sf.min || sf.max ? 1 : 0);
          const fnb = $("#srFn", root); fnb.hidden = !nf; fnb.textContent = nf;
          $("#srApply", root).textContent = L("Показать ", "Show ") + plural(list.length, "items");
          $("#srSortM", root).value = sf.sort;
          $("#srCards", root).innerHTML = list.length ? list.slice(0, sf.shown).map(listingCard).join("") : `<div class="empty"><p>${L("Ничего не нашлось. Попробуйте сбросить фильтры.", "Nothing found. Try resetting filters.")}</p></div>`;
          $("#srMore", root).hidden = list.length <= sf.shown;
          $$(".srch-dept", root).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.dept === sf.dept)));
          $$(".srch-sys button", root).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sys === sf.sys)));
        };

        root.addEventListener("click", e => {
          if (e.target.closest("[data-dept-more]")) { sf.showMoreDepts = !sf.showMoreDepts; draw(); return; }
          const d = e.target.closest(".srch-dept"); if (d) { sf.dept = sf.dept === d.dataset.dept ? "all" : d.dataset.dept; sf.sizes = []; sf.shown = 100; draw(); return; }
          const sy = e.target.closest(".srch-sys button"); if (sy) { sf.sys = sy.dataset.sys; draw(); return; }
          if (e.target.closest("#srMore")) { sf.shown += 60; draw(); return; }
          const op = e.target.closest("[data-open]"); if (op) { openSheet(op.dataset.open); return; }
          if (e.target.closest("#srClose") || e.target.closest("#srBack") || e.target.closest("#srApply")) { closeSheet(); return; }
          if (e.target.closest("#srReset")) { Object.assign(sf, { dept: "all", min: "", max: "", sizes: [], brands: [], bq: "", shown: 100 }); if ($("#srBq", root)) $("#srBq", root).value = ""; $("#srMin", root).value = ""; $("#srMax", root).value = ""; draw(); }
        });
        root.addEventListener("change", e => {
          if (e.target.closest(".srch-size")) { const v = e.target.value; sf.sizes = e.target.checked ? sf.sizes.concat(v) : sf.sizes.filter(x => x !== v); sf.shown = 100; draw(); }
          if (e.target.id === "srSort" || e.target.id === "srSortM") { sf.sort = e.target.value; if ($("#srSort", root)) $("#srSort", root).value = sf.sort; draw(); }
          if (e.target.closest(".srch-brand")) { const v = e.target.value; sf.brands = e.target.checked ? sf.brands.concat(v) : sf.brands.filter(x => x !== v); sf.shown = 100; draw(); }
        });
        let tm;
        root.addEventListener("input", e => {
          if (e.target.id === "srMq") { sf.mq = e.target.value.trim(); sf.shown = 100; clearTimeout(tm); tm = setTimeout(draw, 250); return; }
          if (e.target.id === "srBq") { sf.bq = e.target.value; clearTimeout(tm); tm = setTimeout(draw, 200); return; }
          if (e.target.id === "srMin" || e.target.id === "srMax") {
            const d = e.target.value.replace(/\D/g, ""); e.target.value = d ? Number(d).toLocaleString("ru-RU") : "";
            sf.min = $("#srMin", root).value; sf.max = $("#srMax", root).value;
            clearTimeout(tm); tm = setTimeout(draw, 300);
          }
        });
        $("#srMs", root).addEventListener("submit", e => { e.preventDefault(); sf.mq = $("#srMq", root).value.trim(); draw(); });
        draw();
      }
    };
  }
  function viewSearch(q) {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    return viewListing({
      key: "q:" + q, initialQuery: q, all: PRODUCTS,
      title: L("Поиск", "Search") + ": " + q,
      crumbs: `<a href="#home">${t("tab_home")}</a><span>›</span><span>${L("Поиск", "Search")}</span>`,
      h1: `${L("Результаты по запросу", "Results for")} «${esc(q)}»`,
      tiles: [["shoes", L("Обувь", "Shoes"), p => DEPT(p) === "shoes"], ["wear", L("Одежда", "Clothing"), p => DEPT(p) === "wear"], ["acc", L("Аксессуары", "Accessories"), p => DEPT(p) === "acc"]]
    });
  }

  // Catalog pages (Обувь / Одежда / Аксессуары / a category) in the same Pont layout, with sub-type tiles.
  function viewCatalogPont(hash) {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    // On a hard refresh, the imported catalogue has not arrived yet. Keep the
    // content area plain white instead of flashing a false "nothing found" state.
    // The first usable streamed batch calls rerender() and restores the page.
    if (!PRODUCTS.length && !window.__avenueFeedReady) {
      return { title: L("Каталог", "Catalog"), html: '<section class="wrap page" style="min-height:62vh;background:#fff"></section>' };
    }
    let cat = hash.startsWith("catalog-") ? hash.slice(8) : "all";
    const f = state.filters, g = f.gender && f.gender !== "all" ? f.gender : "";
    // Infer audience from explicit product metadata and product-specific clues.
    // Unmarked basic items remain unisex instead of being incorrectly forced into one side.
    const productGender = p => {
      const rawGender = String(p.gender || p.audience || p.targetGender || "").trim().toLowerCase();
      if (/^(women|woman|female|ladies|girls?|w)$/i.test(rawGender)) return "women";
      if (/^(men|man|male|gentlemen|boys?|m)$/i.test(rawGender)) return "men";
      if (/^(unisex|all|男女同款)$/i.test(rawGender)) return "unisex";
      const details = [p.name, p.description, p.subcategory, p.productType, p.category, p.brand].filter(Boolean).join(" ").toLowerCase();
      const womenTagged =
        /\b(womens?|woman|female|ladies|girls?)\b|женск|девочк/i.test(details) ||
        /\b(dress|dresses|skirt|skirts|bralette|sports bra|bra|bikini|swimsuit|maternity|leggings for women)\b|плать|юбк|лифчик|бюстгальтер|купальник/i.test(details);
      const menTagged =
        /\b(mens?|man|male|gentlemen|boys?)\b|мужск|мальчик/i.test(details) ||
        /\b(boxer briefs?|boxers|trunks|jockstrap|mens underwear)\b|мужские?\s+(трусы|боксеры|белье)/i.test(details);
      if (womenTagged && menTagged) return "unisex";
      if (womenTagged) return "women";
      if (menTagged) return "men";

      // For footwear, PONT usually stores the selected EU size in the product title.
      // Use conservative cutoffs and leave overlapping sizes shared.
      if (p.category === "shoes") {
        const sizeMatch = String(p.name || "").match(/размер\s*(\d{2}(?:[.,]\d)?)/i);
        if (sizeMatch) {
          const euSize = Number(sizeMatch[1].replace(",", "."));
          if (Number.isFinite(euSize) && euSize > 0 && euSize <= 39) return "women";
          if (Number.isFinite(euSize) && euSize >= 42) return "men";
        }
      }
      return "unisex";
    };
    const gOk = p => !g || productGender(p) === g || productGender(p) === "unisex";
    const nm = p => (p.name || "").toLowerCase();
    const isBoot = p => /boot|chukka|chelsea|1460|2976|jadon|6-inch|hiker|ботин/.test(nm(p));
    const isSlide = p => /slide|clog|sandal|arizona|boston|milano|gizeh|zurich|slipper|tasman|tazz|calm|mule|adilette/.test(nm(p));
    const isSport = p => /pegasus|vomero|alphafly|ultraboost|adizero|kayano|nimbus|novablast|clifton|bondi|mach|speedgoat|cloud|speedcross|xt-|xa pro|gt-2160|charged|response|run/.test(nm(p));
    let all, h1, tiles;
    if (cat === "shoes") {
      all = PRODUCTS.filter(p => DEPT(p) === "shoes" && gOk(p)); h1 = L("Обувь", "Shoes");
      tiles = [["Adidas", p => /adidas/i.test(p.brand || "")], ["Nike", p => /nike/i.test(p.brand || "")], ["Puma", p => /puma/i.test(p.brand || "")], ["New Balance", p => /new\s*balance/i.test(p.brand || "")], ["Calvin Klein", p => /calvin\s*klein/i.test(p.brand || "")], ["ASICS", p => /asics/i.test(p.brand || "")], ["Reebok", p => /reebok/i.test(p.brand || "")], ["Converse", p => /converse/i.test(p.brand || "")], ["Vans", p => /vans/i.test(p.brand || "")], ["Jordan", p => /jordan/i.test(p.brand || "")], ["Under Armour", p => /under\s*armour/i.test(p.brand || "")], ["On", p => /^on$/i.test(p.brand || "")]].filter(([name, match]) => all.some(match)).map(([name, match]) => ["brand-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, match]);
    } else if (cat === "acc") {
      all = PRODUCTS.filter(p => ACC.includes(p.category) && gOk(p)); h1 = L("Аксессуары", "Accessories");
      tiles = ACC.map(c => [c, catName(c), p => p.category === c]);
    } else if (cat === "all") {
      all = PRODUCTS.filter(p => gOk(p)); h1 = f.sort === "new" ? t("fresh") : L("Каталог", "Catalog");
      tiles = [["shoes", L("Обувь", "Shoes"), p => DEPT(p) === "shoes"], ["wear", L("Одежда", "Clothing"), p => DEPT(p) === "wear"], ["acc", L("Аксессуары", "Accessories"), p => DEPT(p) === "acc"]];
    } else {
      all = PRODUCTS.filter(p => p.category === cat && gOk(p)); h1 = catName(cat);
      tiles = [];
    }
    if (cat === "wear") {
      all = PRODUCTS.filter(p => DEPT(p) === "wear" && gOk(p)); h1 = L("Одежда", "Clothing");
      tiles = CATS.filter(c => WEAR(c) && c !== "shoes").filter((c, i, a) => a.indexOf(c) === i).map(c => [c, catName(c), p => p.category === c]);
    }
    // Keep the chosen audience tab stable. If metadata leaves this category
    // without matching products, show the category assortment without the
    // audience restriction rather than clearing the choice or showing an empty page.
    if (!all.length && g) {
      if (cat === "shoes") all = PRODUCTS.filter(p => DEPT(p) === "shoes");
      else if (cat === "acc") all = PRODUCTS.filter(p => ACC.includes(p.category));
      else if (cat === "wear") all = PRODUCTS.filter(p => DEPT(p) === "wear");
      else if (cat === "all") all = PRODUCTS.slice();
      else all = PRODUCTS.filter(p => p.category === cat);
    }
    if (cat !== "all" && cat !== "wear" && cat !== "acc" && cat !== "shoes") {
      const seenBrands = new Set();
      const brandTiles = [];
      all.forEach(p => {
        const brand = String(p.brand || "").trim();
        const key = brand.toLowerCase();
        if (!brand || key === "unknown" || seenBrands.has(key)) return;
        seenBrands.add(key);
        brandTiles.push(["brand-" + key.replace(/[^a-z0-9]+/g, "-"), brand, x => String(x.brand || "").toLowerCase() === key]);
      });
      tiles = brandTiles.slice(0, 24);
    }
    // Keep the requested category and selected gender after reload.
    // Only relax the gender match when that category has no tagged matches;
    // never redirect to the generic catalogue as a side effect.
    if (!all.length && cat === "shoes") all = PRODUCTS.filter(p => DEPT(p) === "shoes");
    else if (!all.length && cat === "acc") all = PRODUCTS.filter(p => ACC.includes(p.category));
    else if (!all.length && cat === "wear") all = PRODUCTS.filter(p => DEPT(p) === "wear");
    else if (!all.length && cat === "all") all = PRODUCTS.slice();
    else if (!all.length) all = PRODUCTS.filter(p => p.category === cat);
    return viewListing({
      key: "c:" + cat + ":" + g + ":" + (f.sort || ""), all, sort: f.sort === "new" ? "new" : "rel", title: h1,
      crumbs: `<a href="#home">${t("tab_home")}</a><span>›</span><a href="#catalog">${L("Каталог", "Catalog")}</a><span>›</span><span>${esc(h1)}</span>`,
      h1: esc(h1), tiles
    });
  }


  function viewSale() {
    const list = PRODUCTS.filter(p => p.salePct).sort((a, b) => b.salePct - a.salePct || a.order - b.order);
    const maxPct = list.length ? Math.max.apply(null, list.map(p => p.salePct)) : 0;
    const L = (r, e) => (state.lang === "ru" ? r : e);
    const DEFS = `<defs>
        <linearGradient id="slG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3FFB0"/><stop offset=".35" stop-color="#D4FF3A"/><stop offset=".7" stop-color="#B4F000"/><stop offset="1" stop-color="#7FB300"/></linearGradient>
        <linearGradient id="slShade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".18"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset=".75" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
        <radialGradient id="slGlow" cx=".35" cy=".25" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
        <linearGradient id="slBal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBFFD6"/><stop offset=".3" stop-color="#E2FF5C"/><stop offset=".65" stop-color="#BDF20A"/><stop offset="1" stop-color="#6E9E00"/></linearGradient>
        <linearGradient id="slBalHi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
      </defs>`;
    const HANGER = (x) => `<path d="M${x} 44c0-7-3-11 0-17 4-7 15-7 18 0 3 6-1 11-9 14" fill="none" stroke="#C9FF2E" stroke-width="4.5" stroke-linecap="round"/>`;
    const TEE = `<svg viewBox="0 0 220 210" class="sl-ill" aria-hidden="true">${DEFS}${HANGER(106)}
      <path d="M110 44 C98 44 92 46 84 50 L48 66 L28 104 L56 120 L70 100 L70 196 Q110 204 150 196 L150 100 L164 120 L192 104 L172 66 L136 50 C128 46 122 44 110 44 Z" fill="url(#slG)"/>
      <path d="M110 44 C98 44 92 46 84 50 L48 66 L28 104 L56 120 L70 100 L70 196 Q110 204 150 196 L150 100 L164 120 L192 104 L172 66 L136 50 C128 46 122 44 110 44 Z" fill="url(#slShade)"/>
      <path d="M110 44 C98 44 92 46 84 50 L48 66 L28 104 L56 120 L70 100 L70 196 Q110 204 150 196 L150 100 L164 120 L192 104 L172 66 L136 50 C128 46 122 44 110 44 Z" fill="url(#slGlow)"/>
      <path d="M90 49 Q110 66 130 49" fill="none" stroke="#8DBF00" stroke-width="5"/><path d="M90 49 Q110 62 130 49" fill="none" stroke="#2A3A00" stroke-width="2" opacity=".5"/>
      <path d="M70 100 Q74 88 72 78M150 100 Q146 88 148 78" fill="none" stroke="#7FB300" stroke-width="2" opacity=".7"/>
      <path d="M96 120 Q100 160 94 190M126 130 Q122 165 128 192" fill="none" stroke="#9CCF00" stroke-width="3" opacity=".55" stroke-linecap="round"/>
      <path d="M28 104 L56 120M192 104 L164 120" stroke="#8DBF00" stroke-width="4" stroke-linecap="round"/>
      <path d="M72 194 Q110 201 148 194" fill="none" stroke="#8DBF00" stroke-width="4"/></svg>`;
    const HOOD = `<svg viewBox="0 0 220 230" class="sl-ill" aria-hidden="true">${DEFS}${HANGER(104)}
      <path d="M113 40 C88 40 72 56 70 78 L40 92 C30 96 26 104 25 116 L18 196 L44 200 L56 118 L58 222 Q112 230 166 222 L168 118 L180 200 L206 196 L199 116 C198 104 194 96 184 92 L156 78 C154 56 138 40 113 40 Z" fill="url(#slG)"/>
      <path d="M113 40 C88 40 72 56 70 78 L40 92 C30 96 26 104 25 116 L18 196 L44 200 L56 118 L58 222 Q112 230 166 222 L168 118 L180 200 L206 196 L199 116 C198 104 194 96 184 92 L156 78 C154 56 138 40 113 40 Z" fill="url(#slShade)"/>
      <path d="M113 40 C88 40 72 56 70 78 L40 92 C30 96 26 104 25 116 L18 196 L44 200 L56 118 L58 222 Q112 230 166 222 L168 118 L180 200 L206 196 L199 116 C198 104 194 96 184 92 L156 78 C154 56 138 40 113 40 Z" fill="url(#slGlow)"/>
      <path d="M78 80 C86 104 140 104 148 80 C142 60 126 52 113 52 C100 52 84 60 78 80 Z" fill="#9FD400" opacity=".55"/>
      <path d="M84 82 C92 98 134 98 142 82" fill="none" stroke="#6E9E00" stroke-width="3"/>
      <path d="M104 96 C102 112 104 124 100 136M122 96 C124 112 122 124 126 136" fill="none" stroke="#5E8A00" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="100" cy="138" r="3" fill="#5E8A00"/><circle cx="126" cy="138" r="3" fill="#5E8A00"/>
      <path d="M78 168 L148 168 L156 206 L70 206 Z" fill="#B4EC00" stroke="#7FB300" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M60 220 Q112 228 164 220" fill="none" stroke="#8DBF00" stroke-width="5"/>
      <path d="M18 196 L44 200M206 196 L180 200" stroke="#8DBF00" stroke-width="5" stroke-linecap="round"/></svg>`;
    const BOX = `<svg viewBox="0 0 260 210" class="sl-ill sl-box" aria-hidden="true">${DEFS}
      <path d="M14 86 L136 50 L248 92 L126 132 Z" fill="#E3FF7A"/>
      <path d="M14 86 L126 132 L126 202 L14 156 Z" fill="url(#slG)"/><path d="M14 86 L126 132 L126 202 L14 156 Z" fill="#000" opacity=".08"/>
      <path d="M126 132 L248 92 L248 160 L126 202 Z" fill="url(#slG)"/><path d="M126 132 L248 92 L248 160 L126 202 Z" fill="url(#slGlow)"/>
      <path d="M58 73 L172 116 L172 186 L150 194 L150 124 L38 79 Z" fill="#111"/>
      <path d="M100 61 L212 102 L194 108 L80 66 Z" fill="#111"/>
      <g font-family="Inter, Arial, sans-serif" font-weight="800" fill="#BDFF14" font-size="7">
        <text transform="translate(66 82) rotate(22)">G&amp;DLLARS</text><text transform="translate(112 100) rotate(22)">G&amp;DLLARS</text>
        <text transform="translate(116 70) rotate(21)">G&amp;DLLARS</text><text transform="translate(160 86) rotate(21)">G&amp;DLLARS</text></g>
      <text transform="translate(178 178) rotate(-18)" font-family="Unbounded, Arial Black, sans-serif" font-weight="800" font-size="30" fill="#111" letter-spacing="-1">G&amp;D</text>
      <g transform="translate(26 120) skewY(22)"><rect width="18" height="18" fill="#fff" opacity=".9"/><path d="M3 3h5v5h-5zM10 3h5v5h-5zM3 10h5v5h-5zM11 11h3v3h-3z" fill="#111"/></g>
      <text transform="translate(28 150) skewY(22)" font-family="Inter, Arial, sans-serif" font-weight="700" font-size="7" fill="#111">FAST · G&amp;D</text></svg>`;
    const pctTxt = maxPct ? maxPct + "%" : "%";
    const PCT = `<svg viewBox="0 0 280 140" class="sl-pct" aria-hidden="true">${DEFS}
      <g font-family="Unbounded, 'Arial Rounded MT Bold', Arial Black, sans-serif" font-weight="800" font-size="${maxPct ? 104 : 124}" text-anchor="middle" letter-spacing="-6">
        <text x="142" y="116" fill="#3E5A00" opacity=".55">${pctTxt}</text>
        <text x="140" y="112" fill="url(#slBal)" stroke="#EFFF9E" stroke-width="7" paint-order="stroke" stroke-linejoin="round">${pctTxt}</text>
        <text x="140" y="112" fill="url(#slBalHi)">${pctTxt}</text>
      </g></svg>`;
    const BOLT = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#BDFF14" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>`;
    const tiles = [
      { href: list.length ? "#sale-items" : "#catalog", t: maxPct ? L("Огромные скидки", "Huge discounts") : L("Скидки скоро", "Discounts soon"),
        sub: maxPct ? L(`до −${maxPct}% · ${plural(list.length, "items")}`, `up to −${maxPct}%`) : L("следите за обновлениями", "stay tuned"), body: PCT, cls: "sl-big" },
      { href: "#catalog-tshirts", t: L("Футболки", "T-shirts"), body: TEE },
      { href: "#catalog", t: L("Товары из-за границы", "Items from abroad"), body: BOX },
      { href: "#catalog-hoodies", t: L("Худи", "Hoodies"), body: HOOD }
    ];
    return {
      title: t("nav_sale"),
      html: `<section class="sale-land">
        <div class="wrap">
          <div class="sl-head">
            <h1>${L("Большая", "The big")}<br><mark>${L("распродажа", "sale")}</mark></h1>
          </div>
          <div class="sl-grid">${tiles.map(x => `<a class="sl-tile ${x.cls || ""}" href="${x.href}">
              <span class="sl-t">${x.t}</span>${x.sub ? `<span class="sl-sub">${BOLT}<span>${x.sub}</span></span>` : ""}
              <span class="sl-art">${x.body}</span></a>`).join("")}</div>
        </div>
      </section>
      <section class="wrap page" id="sale-items">
        ${list.length ? `<div class="page-head"><h2 class="sale-h">${t("nav_sale")}</h2><p class="muted">${plural(list.length, "items")}</p></div><div class="grid">${list.map(card).join("")}</div>`
          : `<div class="sale-empty"><b>${t("sale_none_t")}</b><p>${t("sale_none_d")}</p><a class="btn cb-go" href="#catalog">${t("cta_catalog")}</a></div>`}
      </section>`
    };
  }

  // Round "next/prev" arrows in the middle of each horizontal rail; they scroll by one screen of whole items.
  function enhanceRails(root) {
    $$(".brail, .hsec .rail", root).forEach(r => {
      if (r.parentNode.classList.contains("rail-wrap")) return;
      const w = document.createElement("div"); w.className = "rail-wrap";
      r.parentNode.insertBefore(w, r); w.appendChild(r);
      const mk = dir => { const b = document.createElement("button"); b.type = "button"; b.className = "rail-nav rail-nav-" + dir; b.setAttribute("aria-label", dir === "next" ? "Дальше" : "Назад");
        b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir === "next" ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7"}"/></svg>`;
        b.addEventListener("click", () => { const step = r.clientWidth + parseFloat(getComputedStyle(r).columnGap || 0); r.scrollBy({ left: dir === "next" ? step : -step, behavior: "smooth" }); });
        w.appendChild(b); return b; };
      const prev = mk("prev"), next = mk("next");
      const upd = () => { prev.hidden = r.scrollLeft < 8; next.hidden = r.scrollLeft + r.clientWidth >= r.scrollWidth - 8; };
      r.addEventListener("scroll", upd, { passive: true }); upd(); setTimeout(upd, 300);
    });
  }

  // Most popular brands first on the home page rail.
  const BRAND_RANK = ["Nike", "Adidas", "New Balance", "Jordan", "Puma", "Zara", "Skechers", "Anta", "Li-Ning", "Crocs",
    "Asics", "Converse", "Vans", "Reebok", "Fila", "The North Face", "Lacoste", "Tommy Hilfiger", "Calvin Klein", "Ralph Lauren",
    "U.S. Polo Assn.", "Levi's", "Under Armour", "Columbia", "Timberland", "UGG", "Dr. Martens", "Birkenstock", "Onitsuka Tiger", "Salomon",
    "Hoka", "On", "Stone Island", "Carhartt WIP", "Stüssy", "Supreme", "Essentials", "Champion", "Kappa", "Diesel",
    "Guess", "Michael Kors", "Coach", "Mango", "H&M", "Uniqlo", "Bershka", "Pull&Bear", "Massimo Dutti", "Stradivarius",
    "LC Waikiki", "Koton", "DeFacto", "Mavi", "Colin's", "Gucci", "Louis Vuitton", "Prada", "Balenciaga", "Dior",
    "Moncler", "Burberry", "Versace", "Armani Exchange", "Emporio Armani", "Hugo Boss", "Casio", "Casio G-Shock", "Swatch", "Tissot",
    "Fossil", "Apple", "Ray-Ban", "Oakley", "New Era", "MLB", "Ellesse", "Umbro", "Mizuno", "Saucony",
    "Brooks", "Merrell", "Cat", "Napapijri", "Helly Hansen", "Arc'teryx", "Canada Goose", "Off-White", "Palm Angels", "Amiri",
    "Golden Goose", "Alexander McQueen", "A Bathing Ape", "Celine", "Chanel", "Hermès", "Fendi", "Givenchy", "Valentino", "Saint Laurent",
    "Bottega Veneta", "Loewe", "Miu Miu", "Tom Ford", "Rolex", "Omega", "Cartier", "Patek Philippe", "Tommy Jeans", "Calvin Klein Jeans",
    "Polo Ralph Lauren", "Sergio Tacchini", "Lee", "Wrangler", "United Colors of Benetton", "Tom Tailor", "Jack & Jones", "Only", "Vero Moda", "Reserved",
    "Gloria Jeans", "O'stin", "Befree", "Love Republic", "Zarina", "Sela", "Incity", "Lime", "12 Storeez", "Ecco",
    "Geox", "Clarks", "Steve Madden", "Aldo", "Nine West", "Pandora", "Swarovski", "Samsonite", "Garmin"];
  // Last tile of a horizontal rail: round arrow button that opens the full list.
  function railMore(href, label, kind, g) {
    return `<a class="rail-more rail-more-${kind}" href="${href}"${g ? ` data-action="prefilter" data-g="${esc(g)}"` : ""}>
      <span class="rail-more-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
      <span class="rail-more-t">${label}</span></a>`;
  }


  // ===== Poparce live data =====
  // Cards: when a card without a photo scrolls into view, look the model up on Poizon and show its photo.
  const ppSeen = new WeakSet();
  const ppIO = ("IntersectionObserver" in window) ? new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      ppIO.unobserve(en.target);
      const a = en.target.querySelector("a.card-link"), art = en.target.querySelector(".card-art.pic");
      const p = a && byId[(a.getAttribute("href") || "").replace(/^#p-/, "")];
      if (!p || !art) return;
      GDPoparce.match(p).then(m => {
        if (!m || !m.img) return;
        if (!p.images.length) p.images = [m.img];
        if (!p.spuId) p.spuId = m.spuId;
        const box = en.target.querySelector(".card-art.pic");
        if (box) box.outerHTML = media(p, "card-art");
      }).catch(() => {});
    });
  }, { rootMargin: "200px" }) : null;
  function liveCards(root) {
    if (!ppIO || !window.GDPoparce || !GDPoparce.on || GDPoparce.status() || !(CFG.poparce || {}).cards) return;
    $$(".card", root).forEach(c => { if (!ppSeen.has(c) && c.querySelector(".card-art.pic")) { ppSeen.add(c); ppIO.observe(c); } });
  }
  if (window.GDPoparce && GDPoparce.on) {
    let mt;
    new MutationObserver(() => { clearTimeout(mt); mt = setTimeout(() => liveCards(document), 120); }).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  }

  // Product page: real photos, sizes with stock, current price (→ сум with the category markup).
  function liveProduct(p) {
    if (!window.GDPoparce || !GDPoparce.on || p._live || (window.GD_PP || {})[p.id]) return;
    const ownerHere = (() => { try { return localStorage.getItem("gd_owner") === "1"; } catch (e) { return false; } })();
    if (!(p.noPrice || (CFG.poparce || {}).live === true || ownerHere)) return;
    GDPoparce.full(p).then(d => {
      if (!d) { p._live = "none"; return; }
      if (d.images.length) p.images = d.images;
      if (d.sizes.length) { p.sizes = d.sizes; p.sizeCny = d.sizeCny; p.soldOut = d.soldOut; }
      if (d.minCny > 0) { p.dewuCny = d.minCny; const pr = retailPrice(p.category, p.dewuCny); if (pr) { p.price = pr; p.noPrice = false; } }
      if (!d.anyStock) p.soldOut = p.sizes.slice();
      if (!p.article && d.article) p.article = d.article;
      p.spuId = d.spuId; p.est = false; p.live = true; p._live = true;
      const sel = state.sizes[p.id];
      if (sel && (!p.sizes.includes(sel) || isSoldOut(p, sel))) delete state.sizes[p.id];
      if (location.hash === "#p-" + p.id) rerender();
    }).catch(() => { p._live = "error"; });
  }

  // Brand page banner in the brand's own colours (bg, accent); unknown brands get a calm colour from a fixed palette.
  const BRAND_COLORS = {
    "U.S. Polo Assn.": ["#14284B", "#C8102E"], "Nike": ["#111111", "#FA5400"], "Jordan": ["#B5122E", "#111111"], "Adidas": ["#0F0F0F", "#FFFFFF"],
    "New Balance": ["#C8102E", "#F4F4EF"], "Asics": ["#001E62", "#00A3E0"], "Onitsuka Tiger": ["#0A2240", "#E8B92F"], "Puma": ["#B32025", "#FFFFFF"],
    "Converse": ["#1D1D1B", "#E41D24"], "Vans": ["#C8102E", "#111111"], "Lacoste": ["#00553A", "#F4F4EF"], "Ralph Lauren": ["#041E42", "#C9A15B"],
    "Tommy Hilfiger": ["#0B2A55", "#CC0C2F"], "Calvin Klein": ["#111111", "#BFBFBF"], "The North Face": ["#D7192D", "#111111"], "Stone Island": ["#151515", "#F2C200"],
    "Moncler": ["#17284A", "#C8102E"], "Carhartt WIP": ["#9A6223", "#1A1A1A"], "Supreme": ["#DA291C", "#FFFFFF"], "Champion": ["#0B3C8C", "#D2232A"],
    "Levi's": ["#C41230", "#F4F4EF"], "Under Armour": ["#1D1D1D", "#D0D0D0"], "Columbia": ["#00539B", "#9FD3F0"], "Arc'teryx": ["#121212", "#9A9A9A"],
    "Gucci": ["#1B4D3E", "#C8102E"], "Prada": ["#111111", "#C9C9C9"], "Balenciaga": ["#0D0D0D", "#FFFFFF"], "Louis Vuitton": ["#4E3629", "#D4B27A"],
    "Dior": ["#1A1A1A", "#D9CBB3"], "Timberland": ["#A3762B", "#1E1E1E"], "UGG": ["#5B4636", "#E8DCC8"], "Dr. Martens": ["#F5C400", "#111111"],
    "Crocs": ["#2F7A3A", "#F4F4EF"], "Birkenstock": ["#1A2E5A", "#E8DCC8"], "Salomon": ["#121212", "#00A6D6"], "On": ["#1A1A1A", "#E5E5E5"],
    "Hoka": ["#3346C4", "#FFD23F"], "Reebok": ["#D71920", "#1A1A1A"], "Casio": ["#003C8F", "#E6E6E6"], "Essentials": ["#BFB4A2", "#1E1E1E"],
    "Stüssy": ["#111111", "#F4F4EF"], "Fila": ["#002D62", "#E4002B"], "Kappa": ["#111111", "#E4002B"], "Diesel": ["#B3001B", "#111111"]
  };
  const BH_PALETTE = [["#14284B", "#BDFF14"], ["#1B4D3E", "#E8DCC8"], ["#4E3629", "#E8B92F"], ["#3A2E5C", "#E7B9C6"], ["#0E3B43", "#7FD1C1"], ["#5C1A24", "#F4C9A8"], ["#22313F", "#F5A623"], ["#2E3A1F", "#D9E7A1"]];
  function brandHeroStyle(name) {
    const h = Array.from(name).reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const [bg, ac] = BRAND_COLORS[name] || BH_PALETTE[h % BH_PALETTE.length];
    const lum = c => { const n = parseInt(c.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const fg = lum(bg) > 0.6 ? "#111111" : "#FFFFFF";
    return `--bh-bg:${bg};--bh-ac:${ac};--bh-fg:${fg}`;
  }

  function viewBrand(name) {
    const items = PRODUCTS.filter(p => p.brand === name);
    const info = BRANDS.find(b => b.name === name);
    if (!info && !items.length) return viewNotFound();
    const cats = CATS.filter(c => items.some(p => p.category === c));
    if (state.brandCat !== "all" && !cats.includes(state.brandCat)) state.brandCat = "all";
    const from = items.length ? Math.min.apply(null, items.map(p => p.price)) : null;
    const html = `<section class="wrap page">
      <a class="back" href="#brands">← ${t("nav_brands")}</a>
      <div class="brand-hero bh2" style="${brandHeroStyle(name)}">
        ${CFG.logoDevToken && (window.GD_BRAND_DOMAINS || {})[name] ? `<span class="bh-logo">${brandLogo(name, "", true)}</span>` : ""}
        <span class="ad-eyebrow">${info && info.premium ? t("tier_premium") : t("brand_eyebrow")}</span>
        <h1>${esc(name)}</h1>
        <p>${items.length ? `${plural(items.length, "items")} · ${t("from", { price: money(from) })}` : t("br_order")}</p>
      </div>
      ${items.length ? `<nav class="chips brand-cats" aria-label="${t("categories")}">
        <button type="button" class="chip" data-action="brand-cat" data-c="all" aria-pressed="${state.brandCat === "all"}">${t("all")} <span class="chip-n">${items.length}</span></button>
        ${cats.map(c => `<button type="button" class="chip" data-action="brand-cat" data-c="${c}" aria-pressed="${state.brandCat === c}">${catName(c)} <span class="chip-n">${items.filter(p => p.category === c).length}</span></button>`).join("")}
        <button type="button" class="brand-cats-next" data-action="brand-cats-next" aria-label="${state.lang === "ru" ? "Показать следующие категории" : "Show more categories"}">›</button>
      </nav>
      <div id="brandBody"></div>` : `<div class="empty"><p>${t("brand_empty")}</p><a class="btn btn-primary" href="#link">${t("nav_link")}</a></div>`}
    </section>`;
    return { html, title: name, mount() { state.brandName = name; updateBrandPage(); } };
  }

  function updateBrandPage() {
    const body = $("#brandBody");
    if (!body) return;
    const items = PRODUCTS.filter(p => p.brand === state.brandName);
    $$('[data-action="brand-cat"]').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.c === state.brandCat)));
    const cats = CATS.filter(c => items.some(p => p.category === c) && (state.brandCat === "all" || state.brandCat === c));
    body.innerHTML = cats.map(c => `<section class="brand-sec">
      <h2 class="h-sm">${catName(c)}</h2>
      <div class="grid">${items.filter(p => p.category === c).map(card).join("")}</div>
    </section>`).join("");
    setupReveal(body);
  }

  function viewCatalog(hash) {
    const L = (ru, en) => (state.lang === "ru" ? ru : en);
    const f = state.filters;
    const cat = hash.startsWith("catalog-") ? hash.slice(8) : "all";
    f.cat = (CATS.includes(cat) || cat === "acc") ? cat : "all";
    const inAcc = f.cat === "acc" || ACC.includes(f.cat);
    if (!state.keepFilters) {
      f.q = "";
      const q = $("#q");
      if (q) q.value = "";
    }
    state.keepFilters = false;
    const brands = brandsFor(f.cat);
    if (f.brand !== "all" && !brands.includes(f.brand)) f.brand = "all";
    if (f.size !== "all" && !sizesFor(f.cat).includes(f.size)) f.size = "all";

    const html = `<section class="wrap page pont-listing">
      <div class="pont-breadcrumb"><a href="#home">${(state.lang === "ru" ? "Главная" : "Home")}</a><span>›</span><a href="#catalog">${t("nav_catalog")}</a><span>›</span><b id="catCrumb"></b></div>
      <div class="pont-title-search">
        <div class="page-head" id="catHead"><h1 id="catTitle"></h1><p class="muted" id="catCount"></p></div>
        <label class="pont-search pont-search-rotating"><input id="pontSearch" type="search" placeholder=" " aria-label="${L("Поиск товаров, брендов, категорий","Search products, brands, categories")}" value="${esc(f.q)}"><span class="pont-search-hints" aria-hidden="true"><span>Поиск товаров</span><span>Бренд или модель</span><span>Чёрные кроссовки</span><span>Фиолетовая кофта</span><span>Рюкзак или сумка</span></span><span class="pont-search-icon" aria-hidden="true">${ICON.search}</span></label>
      </div>
      <div class="pont-category-rail" id="pontCategoryRail"></div>
      <div class="pont-toolbar pont-toolbar-gender">
        <label class="pont-sort"><span aria-hidden="true">↕</span><select id="sortSel">${["popular", "new", "asc", "desc"].map(s => `<option value="${s}" ${f.sort === s ? "selected" : ""}>${t("sort_" + s)}</option>`).join("")}</select><span>⌄</span></label>
        <div class="gswitch pont-listing-gswitch">
          <div class="seg seg-lg" role="group" aria-label="${L("Для кого", "Shop by gender")}">
            <button type="button" data-action="listing-gender" data-g="men" aria-pressed="${f.gender === "men"}">${L("Мужчинам", "Men")}</button>
            <button type="button" data-action="listing-gender" data-g="women" aria-pressed="${f.gender === "women"}">${L("Женщинам", "Women")}</button>
          </div>
        </div>
        <button type="button" class="pont-filter" data-action="open-filters">${t("filters")} <span aria-hidden="true">☷</span><i class="fcount" id="fcount" hidden></i></button>
      </div>
      <div class="pont-quick">
        <button type="button" data-action="size-filter-open">${state.lang === "ru" ? "Размер" : "Size"} <span>⌄</span></button>
        <button type="button" data-action="open-filters">${t("price")} <span>⌄</span></button>
        <button type="button" data-action="brand-modal-open">${t("brand")} <span>⌄</span></button>
      </div>

      <nav class="chips pont-legacy-chips" aria-label="${t("categories")}">
        ${inAcc
          ? `<a class="chip" href="#catalog-acc" ${f.cat === "acc" ? 'aria-current="page"' : ""}>${t("all")}</a>
             ${ACC.filter(c => PRODUCTS.some(p => p.category === c)).map(c => `<a class="chip" href="#catalog-${c}" ${f.cat === c ? 'aria-current="page"' : ""}>${catName(c)}</a>`).join("")}`
          : `<a class="chip" href="${CATS.includes(f.cat) ? "#catalog-" + f.cat : "#catalog"}" ${f.cat === "all" ? 'aria-current="page"' : ""}>${t("all")}</a>
             ${CATS.filter(WEAR).map(c => `<a class="chip" href="#catalog-${c}" ${f.cat === c ? 'aria-current="page"' : ""}>${catName(c)}</a>`).join("")}
             <a class="chip chip-dept" href="#catalog-acc">${t("dept_acc")} ›</a>`}
      </nav>
      <div class="fsheet" id="fsheet" hidden>
        <div class="fsheet-back" data-action="close-filters"></div>
        <div class="fsheet-panel" role="dialog" aria-modal="true" aria-labelledby="fsheetTitle">
          <div class="fsheet-head"><h2 id="fsheetTitle">${t("filters")}</h2><button type="button" class="fsheet-x" data-action="close-filters" aria-label="${t("close")}">×</button></div>
          <div class="fsheet-body">
            <div class="fgroup"><span class="flabel">${t("gender")}</span>
              <div class="seg" role="group" aria-label="${t("gender")}">
                ${["all", "men", "women"].map(g => `<button type="button" data-action="gender" data-g="${g}" aria-pressed="${f.gender === g}">${t("gender_" + g)}</button>`).join("")}
              </div>
            </div>
            <div class="fgroup"><span class="flabel">${t("tier")}</span>
              <div class="seg" role="group" aria-label="${t("tier")}">
                ${["all", "premium", "casual"].map(k => `<button type="button" data-action="tier" data-k="${k}" aria-pressed="${f.tier === k}">${t("tier_" + k)}</button>`).join("")}
              </div>
            </div>
            <div class="fgroup"><label class="flabel" for="brandSel">${t("brand")}</label>
              <select id="brandSel">
                <option value="all">${t("brand_all")}</option>
                ${brands.map(b => `<option value="${esc(b)}" ${f.brand === b ? "selected" : ""}>${esc(b)}</option>`).join("")}
              </select>
            </div>
            <div class="fgroup two">
              <div><label class="flabel" for="sizeSel">${t("size")}</label>
                <select id="sizeSel">
                  <option value="all">${t("size_all")}</option>
                  ${sizesFor(f.cat).map(z => `<option value="${esc(z)}" ${f.size === z ? "selected" : ""}>${esc(sizeLabel(z))}</option>`).join("")}
                </select></div>
              <div><label class="flabel" for="priceSel">${t("price")}</label>
                <select id="priceSel">
                  ${["all"].concat(Object.keys(PRICE_BANDS)).map(k => `<option value="${k}" ${f.price === k ? "selected" : ""}>${t("price_" + k)}</option>`).join("")}
                </select></div>
            </div>
            <div class="fgroup"><span class="flabel">${t("color")}</span>
              <div class="swatches" role="group" aria-label="${t("color")}">
                <button type="button" class="swatch swatch-all" data-action="color" data-c="all" aria-pressed="${f.color === "all"}">${t("color_all")}</button>
                ${COLOR_GROUPS.map(([k, hex]) => `<button type="button" class="swatch" data-action="color" data-c="${k}" aria-pressed="${f.color === k}" aria-label="${t("color_" + k)}" title="${t("color_" + k)}"><span style="background:${hex}"></span></button>`).join("")}
              </div>
            </div>
          </div>
          <div class="fsheet-foot">
            <button type="button" class="btn btn-ghost" data-action="clear-filters">${t("reset")}</button>
            <button type="button" class="btn btn-primary" data-action="close-filters" id="fshow"></button>
          </div>
        </div>
      </div>
      <div class="pont-results-layout">
        <aside class="pont-sidebar">
          <section><h3>${state.lang === "ru" ? "Цена, сум" : "Price, UZS"}</h3><div class="pont-price-inputs"><input id="sidePriceMin" type="number" min="0" placeholder="${state.lang === "ru" ? "от" : "from"}"><input id="sidePriceMax" type="number" min="0" placeholder="${state.lang === "ru" ? "до" : "to"}"></div></section>
          <section><h3>${t("size")}</h3><div class="pont-size-systems"><button type="button" class="active">EU</button><button type="button" disabled>US</button><button type="button" disabled>UK</button></div><div class="pont-size-list">${sizesFor(f.cat).map(z => `<label><input type="checkbox" data-side-size="${esc(z)}" ${f.size === z ? "checked" : ""}><span>${esc(sizeLabel(z))}</span></label>`).join("")}</div></section>
          <section><h3>${t("brand")}</h3><input class="pont-brand-search" id="sideBrandSearch" placeholder="${state.lang === "ru" ? "Поиск бренда" : "Search brand"}"><div class="pont-brand-list" id="sideBrandList">${brandsFor(f.cat).slice(0,30).map(b => `<label><input type="checkbox" data-side-brand="${esc(b)}" ${f.brand === b ? "checked" : ""}><span>${esc(b)}</span></label>`).join("")}</div></section>
        </aside>
        <div class="pont-results"><div class="grid" id="grid"></div></div>
      </div>
    </section>`;

    return {
      html,
      title: f.cat === "all" ? t("nav_catalog") : f.cat === "acc" ? t("dept_acc") : catName(f.cat),
      mount(root) {
        const allChip = $(".pont-legacy-chips .chip", root);
        if (allChip) allChip.addEventListener("click", e => {
          e.preventDefault();
          Object.assign(f, { q: "", gender: "all", tier: "all", brand: "all", color: "all", size: "all", price: "all" });
          if ($("#pontSearch", root)) $("#pontSearch", root).value = "";
          if ($("#brandSel", root)) $("#brandSel", root).value = "all";
          if ($("#sizeSel", root)) $("#sizeSel", root).value = "all";
          if ($("#priceSel", root)) $("#priceSel", root).value = "all";
          const hq = $("#q"); if (hq) hq.value = "";
          updateCatalog();
        });
        const ps = $("#pontSearch", root);
        if (ps) ps.addEventListener("input", e => { f.q = e.target.value; const hq = $("#q"); if (hq) hq.value = f.q; updateCatalog(); });
        $("#brandSel", root).addEventListener("change", e => { f.brand = e.target.value; updateCatalog(); });
        $("#sortSel", root).addEventListener("change", e => { f.sort = e.target.value; updateCatalog(); });
        $("#sizeSel", root).addEventListener("change", e => { f.size = e.target.value; updateCatalog(); });
        $("#priceSel", root).addEventListener("change", e => { f.price = e.target.value; updateCatalog(); });
        const pmin = $("#sidePriceMin", root), pmax = $("#sidePriceMax", root);
        if (pmin) pmin.addEventListener("change", e => { f.minAmount = e.target.value; updateCatalog(); });
        if (pmax) pmax.addEventListener("change", e => { f.maxAmount = e.target.value; updateCatalog(); });
        const sideSizes = $("#pontSidebarSize", root);
        $$("[data-side-size]", root).forEach(el => el.addEventListener("change", () => { f.size = el.checked ? el.dataset.sideSize : "all"; $$("[data-side-size]", root).forEach(x => { x.checked = x === el && el.checked; }); updateCatalog(); }));
        $$("[data-side-brand]", root).forEach(el => el.addEventListener("change", () => { f.brand = el.checked ? el.dataset.sideBrand : "all"; $$("[data-side-brand]", root).forEach(x => { x.checked = x === el && el.checked; }); updateCatalog(); }));
        const brandSearch = $("#sideBrandSearch", root);
        if (brandSearch) brandSearch.addEventListener("input", () => { const q = brandSearch.value.toLowerCase(); $$("[data-side-brand]", root).forEach(el => { el.closest("label").hidden = !el.dataset.sideBrand.toLowerCase().includes(q); }); });
        updateCatalog();
      }
    };
  }

  function sizesFor(cat) {
    const all = new Set();
    PRODUCTS.filter(p => cat === "all" ? p.category === "shoes" : cat === "acc" ? ACC.includes(p.category) : p.category === cat).forEach(p => (Array.isArray(p.sizes) ? p.sizes : []).forEach(z => all.add(String(z))));
    const order = ["XS", "S", "M", "L", "XL", "XXL", "One size"];
    return Array.from(all).sort((a, b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      return parseFloat(a.replace(/\D+/, "")) - parseFloat(b.replace(/\D+/, "")) || a.localeCompare(b);
    });
  }

  function catalogAudience(p) {
    const raw = String(p.gender || p.audience || p.targetGender || "").trim().toLowerCase();
    // PONT products are defaulted to "unisex" during import; treat that as missing metadata.
    if (raw && raw !== "unisex" && raw !== "all") {
      if (/^(women|woman|female|ladies|f)$/.test(raw)) return "women";
      if (/^(men|man|male|gentlemen|m)$/.test(raw)) return "men";
    }
    const details = [p.name, p.description, p.subcategory, p.productType].filter(Boolean).join(" ").toLowerCase();
    const womenTagged =
      /\b(womens?|woman|female|ladies|girls?)\b|женск|девочк/i.test(details) ||
      /\b(dress|dresses|skirt|skirts|bralette|bra|bikini|swimsuit|maternity)\b|плать|юбк|лифчик|бюстгальтер|купальник/i.test(details);
    const menTagged =
      /\b(mens?|man|male|gentlemen|boys?)\b|мужск|мальчик/i.test(details) ||
      /\b(boxer\s*briefs?|boxers|trunks|jockstrap|mens underwear)\b|мужские?\s+(трусы|боксеры|белье)/i.test(details);
    if (womenTagged && menTagged) return "unisex";
    if (womenTagged) return "women";
    if (menTagged) return "men";
    return "unisex";
  }

  function filtered() {
    const f = state.filters;
    const q = f.q.toLowerCase();
    const aliases = { "шорты": "shorts", "шорт": "shorts", "футболка": "tshirt tee", "футболки": "tshirt tee", "худи": "hoodie sweatshirt", "куртка": "jacket", "куртки": "jacket", "кроссовки": "sneaker shoes", "кеды": "sneaker shoes", "брюки": "pants trousers", "джинсы": "jeans pants", "сумка": "bag", "сумки": "bag", "очки": "glasses eyewear",
      "зеленый": "green", "зеленая": "green", "зеленое": "green", "зеленые": "green", "зелёный": "green", "зелёная": "green", "зелёное": "green", "зелёные": "green", "зеленого": "green", "зелёного": "green",
      "красный": "red", "красная": "red", "красное": "red", "красные": "red", "синий": "blue", "синяя": "blue", "синее": "blue", "синие": "blue", "голубой": "light blue", "голубая": "light blue", "черный": "black", "чёрный": "black", "белый": "white", "белая": "white", "розовый": "pink", "розовая": "pink", "желтый": "yellow", "жёлтый": "yellow", "оранжевый": "orange", "фиолетовый": "purple", "серый": "grey", "серебристый": "silver", "бежевый": "beige", "коричневый": "brown" };
    const norm = value => String(value || "").toLowerCase().replace(/ё/g, "е");
    const matchesQuery = p => {
      const colorName = typeof p.colorName === "string" ? p.colorName : (p.colorName ? [p.colorName.ru, p.colorName.en, p.colorName[state.lang]].filter(Boolean).join(" ") : "");
      const raw = norm([p.brand, p.name, p.category, colorName, p.colorGroup].filter(Boolean).join(" "));
      const tokens = norm(q).split(/\s+/).filter(Boolean);
      return tokens.every(token => {
        const variants = (aliases[token] || token).split(" ");
        return variants.some(v => raw.includes(norm(v)) || raw.split(/[^a-zа-я0-9]+/i).some(word => word.startsWith(norm(v)) || norm(v).startsWith(word) && word.length >= 4));
      });
    };
    let list = PRODUCTS.filter(p =>
      (q || (f.cat === "all" ? WEAR(p.category) : f.cat === "acc" ? ACC.includes(p.category) : p.category === f.cat)) &&
      (!q || f.cat === "all" || (f.cat === "acc" ? ACC.includes(p.category) : p.category === f.cat)) &&
      (f.gender === "all" || catalogAudience(p) === f.gender || catalogAudience(p) === "unisex") &&
      (f.brand === "all" || p.brand === f.brand) && (!Array.isArray(f.brands) || !f.brands.length || f.brands.includes(p.brand)) &&
      (f.color === "all" || p.colorGroup === f.color) &&
      (f.size === "all" || p.sizes.includes(f.size)) &&
      (f.price === "all" || (p.price >= PRICE_BANDS[f.price][0] && p.price < PRICE_BANDS[f.price][1])) &&
      (!(Number(f.minAmount) > 0) || p.price >= Number(f.minAmount)) &&
      (!(Number(f.maxAmount) > 0) || p.price <= Number(f.maxAmount)) &&
      (f.tier === "all" || (f.tier === "premium") === PREMIUM.has(p.brand)) &&
      (!q || matchesQuery(p)));
    // Preserve the selected audience across reloads. If its metadata matches
    // no products, relax only this one constraint for the current result set.
    if (!list.length && f.gender !== "all") {
      const selectedGender = f.gender;
      f.gender = "all";
      list = filtered();
      f.gender = selectedGender;
    }
    const lacks = (p, tag) => (p.tags.includes(tag) ? 0 : 1);
    const sorters = {
      popular: (a, b) => vividFirst(a, b),
      new: (a, b) => lacks(a, "new") - lacks(b, "new") || a.order - b.order,
      asc: (a, b) => a.price - b.price || a.order - b.order,
      desc: (a, b) => b.price - a.price || a.order - b.order
    };
    return list.sort(sorters[f.sort] || sorters.popular);
  }

  function updateCatalog() {
    const grid = $("#grid");
    if (!grid) return;
    const f = state.filters;
    const list = filtered();
    const sec = grid.closest("section");
    const isSearch = !!f.q;
    if (sec) sec.classList.toggle("is-search", isSearch);
    grid.classList.toggle("grid-min", isSearch);
    $("#catTitle").textContent = isSearch ? f.q : (f.cat === "all" ? t("nav_catalog") : f.cat === "acc" ? t("dept_acc") : catName(f.cat));
    $("#catCount").textContent = plural(list.length, "items");
    const crumb = $("#catCrumb"); if (crumb) crumb.textContent = $("#catTitle").textContent;
    const rail = $("#pontCategoryRail");
    if (rail && !rail.dataset.ready) {
      // Shoe catalog: show the leading sneaker brands as quick filters.
      const shoeBrands = ["Adidas","Nike","Puma","New Balance","Calvin Klein","ASICS","Reebok","Converse","Vans","Jordan","Under Armour"];
      const isShoes = f.cat === "shoes";
      const categoryOrder = ["jackets","hoodies","tshirts","shoes","pants","shorts","coats","socks","underwear","bras","bags","caps","watches"];
      const tiles = isShoes
        ? shoeBrands.map(name => {
            const product = PRODUCTS.find(p => p.category === "shoes" && p.brand && String(p.brand).toLowerCase().includes(name.toLowerCase()) && p.images && p.images.length);
            return product ? { key:name, name, product } : null;
          }).filter(Boolean)
        : categoryOrder.map(key => {
            const product = PRODUCTS.find(p => p.category === key && p.images && p.images.length);
            return product ? { key, name: catName(key), product } : null;
          }).filter(Boolean);
      const drawTiles = expanded => {
        const visible = expanded ? tiles : tiles.slice(0, 11);
        rail.innerHTML = visible.map(x => isShoes
          ? `<button type="button" class="pont-cat-tile pont-brand-tile" data-rail-brand="${esc(x.key)}" aria-pressed="${f.brand === x.key}"><span>${media(x.product,"pont-cat-photo",false)}</span><b>${esc(x.name)}</b></button>`
          : `<a class="pont-cat-tile" href="#catalog-${x.key}"><span>${media(x.product,"pont-cat-photo",false)}</span><b>${esc(x.name)}</b></a>`).join("")
          + (tiles.length > 11 ? `<button type="button" class="pont-cat-tile pont-cat-more" data-rail-more="1"><span><b>${expanded ? (state.lang === "ru" ? "Скрыть" : "Less") : (state.lang === "ru" ? "Ещё " + (tiles.length - 11) : "More " + (tiles.length - 11))}</b><i>⌄</i></span></button>` : "");
      };
      drawTiles(false);
      rail.addEventListener("click", e => {
        const brandButton = e.target.closest("[data-rail-brand]");
        if (brandButton) {
          f.brand = f.brand === brandButton.dataset.railBrand ? "all" : brandButton.dataset.railBrand;
          updateCatalog();
          return;
        }
        if (e.target.closest("[data-rail-more]")) {
          const expanded = rail.dataset.expanded !== "1";
          rail.dataset.expanded = expanded ? "1" : "0";
          drawTiles(expanded);
        }
      });
      rail.dataset.ready = "1";
    }
    const active = ["gender", "brand", "color", "size", "price", "tier"].filter(k => f[k] !== "all").length;
    const fc = $("#fcount");
    if (fc) { fc.textContent = active; fc.hidden = !active; }
    const fs = $("#fshow");
    if (fs) fs.textContent = t("show_n", { n: plural(list.length, "items") });
    $$('[data-action="gender"]').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.g === f.gender)));
    $$('[data-action="tier"]').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.k === f.tier)));
    $$('[data-action="color"]').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.c === f.color)));
    if (grid._io) { grid._io.disconnect(); grid._io = null; }
    const old = grid.parentNode.querySelector(".more-wrap");
    if (old) old.remove();
    const STEP = 24; // smaller first batch makes the catalogue interactive sooner
    let shown = Math.min(STEP, list.length);
    if (list.length > shown) {
      const wrap = document.createElement("div");
      wrap.className = "more-wrap";
      wrap.innerHTML = `<button type="button" class="btn more-btn">${t("show_more")}</button>`;
      grid.after(wrap);
      const more = () => {
        const next = Math.min(shown + STEP, list.length);
        grid.insertAdjacentHTML("beforeend", list.slice(shown, next).map(card).join(""));
        shown = next;
        if (shown >= list.length) { wrap.remove(); if (grid._io) { grid._io.disconnect(); grid._io = null; } }
      };
      wrap.firstChild.addEventListener("click", more);
      if ("IntersectionObserver" in window) {
        grid._io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: "600px 0px" });
        grid._io.observe(wrap);
      }
    }
    grid.innerHTML = list.length
      ? list.slice(0, shown).map(card).join("")
      : `<div class="empty"><p>${t("no_results")}</p><div class="row">
          <button class="btn btn-ghost" type="button" data-action="reset">${t("reset")}</button>
</div></div>`;
  }

  function kindOf(p) {
    const n = (p.name || "").toLowerCase(), ru = state.lang !== "en";
    const pick = (pairs, def) => { for (const [re, w] of pairs) if (re.test(n)) return w; return def; };
    if (!ru) return catName(p.category);
    switch (p.category) {
      case "shoes": return pick([[/boot|1460|chelsea|jadon|ugg|ultra mini|classic short/, "Ботинки"], [/slide|clog|сабо|crocs|arizona|gizeh|milano/, "Шлёпанцы"], [/loafer|tassel/, "Лоферы"], [/slipper|tasman|boston/, "Тапочки"]], "Кроссовки");
      case "hoodies": return pick([[/hood/, "Худи"], [/cardigan/, "Кардиган"], [/sweater|knit|cashmere|cable/, "Свитер"], [/fleece|zip/, "Кофта"]], "Свитшот");
      case "tshirts": return pick([[/polo/, "Поло"], [/shirt(?!.*t-shirt)|oxford/, "Рубашка"]], "Футболка");
      case "pants": return pick([[/jean|denim|501|511|512|550/, "Джинсы"], [/jogger|sweatpant|fleece/, "Джоггеры"], [/legging/, "Леггинсы"]], "Брюки");
      case "jackets": return pick([[/puffer|down|nuptse|parka|maya|karakorum|crofton|himalayan/, "Пуховик"], [/vest/, "Жилет"], [/fleece/, "Флиска"]], "Куртка");
      case "coats": return pick([[/parka/, "Парка"], [/trench/, "Тренч"]], "Пальто");
      case "caps": return pick([[/bucket/, "Панама"]], "Кепка");
      case "bags": return pick([[/backpack/, "Рюкзак"], [/duffel/, "Спортивная сумка"]], "Сумка");
      case "belts": return pick([[/wallet/, "Кошелёк"]], "Ремень");
      case "eyewear": return "Очки";
      case "luggage": return "Чемодан";
      case "beanies": return "Шапка";
      case "watches": return "Часы";
      case "socks": return "Носки";
      case "shorts": return "Шорты";
      case "underwear": return "Бельё";
      case "bras": return "Топ";
      default: return catName(p.category);
    }
  }
  function seasonOf(p) {
    const k = kindOf(p).toLowerCase();
    if (["jackets", "coats", "beanies"].includes(p.category) || /ботинки|пуховик|парка|свитер/.test(k)) return t("season_cold");
    if (p.category === "shorts" || p.category === "eyewear" || /шлёпанцы/.test(k)) return t("season_warm");
    if (p.category === "hoodies") return t("season_mid");
    if (p.category === "shoes") return t("season_shoes");
    return t("season_all");
  }

  function etaRange() {
    const m = String(CFG.deliveryDays).match(/(\d+)\D+(\d+)/);
    const a = m ? +m[1] : 14, b = m ? +m[2] : 21;
    const f = d => new Date(Date.now() + d * 864e5).toLocaleDateString(state.lang === "ru" ? "ru-RU" : "en-US", { day: "2-digit", month: "short" });
    return f(a) + " – " + f(b);
  }

  document.addEventListener("change", e => {
    const el = e.target;
    if (el instanceof HTMLSelectElement && el.dataset.sizeFor) {
      state.sizes[el.dataset.sizeFor] = el.value;
      const err = $("#sizeErr");
      if (err) err.hidden = true;
    }
  });

  function viewProduct(id) {
    const p = byId[id];
    if (!p) return viewNotFound();
    if (p.source === "pont") preparePontVariantData(p);
    if (!state.sizes[id] && p.defaultSize && p.sizes.map(String).includes(String(p.defaultSize))) state.sizes[id] = String(p.defaultSize);
    if (p.sizes.length === 1 && !state.sizes[id]) state.sizes[id] = p.sizes[0];
    const sel = state.sizes[id];
    const careKey = p.category === "accessories" ? "accessories" : p.category === "watches" ? "watches" : p.category === "shoes" ? "shoes" : ["jackets", "coats"].includes(p.category) ? "outer" : "apparel";
    const selectedPrice = sel ? priceAt(p, sel) : (p.source === "pont" && !p.pontVariantsLoaded ? null : p.price);
    const priceText = selectedPrice !== null && selectedPrice > 0 ? priceMarkup(p, sel, selectedPrice) : "";
    const textValue = value => {
      if (value == null) return "";
      if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join(", ");
      if (typeof value === "object") return textValue(value.ru || value.en || value.name || "");
      return String(value).trim();
    };
    const productGenderText = [p.name, p.description, p.subcategory, p.productType].filter(Boolean).join(" ");
    const isWomensProduct = p.gender === "women" || /\b(woman|women|female)\b|женск/i.test(productGenderText);
    const genderLabel = isWomensProduct ? "" : p.gender === "men" ? (state.lang === "ru" ? "Мужское" : "Men") : p.gender === "women" ? (state.lang === "ru" ? "Женское" : "Women") : p.gender === "unisex" ? (state.lang === "ru" ? "Унисекс" : "Unisex") : "";
    const originalLabel = state.lang === "ru" ? "Оригинал" : "Original";
    const chips = [catName(p.category), textValue(p.subcategory || p.productType), genderLabel].filter(Boolean);
    const article = p.article || p.sku || p.id.replace(/^pont-/, "");
    const rawDescription = textValue(p.description);
    const featureParts = rawDescription
      .split(/(?:^|\s)[•·]\s*|\s+-\s+|\n+/)
      .map(x => x.replace(/^[-•·\s]+/, "").trim())
      .filter(x => x.length > 24 && !/^https?:/i.test(x));
    const titleWithoutSize = String(p.name || "")
      .replace(/[,;|]?\s*(?:размер|size)\s*[:№#-]?\s*(?:eu\s*)?\d+(?:[.,]\d+)?/giu, "")
      .replace(/\\s{2,}/g, " ")
      .trim();
    const titleParts = titleWithoutSize.split(",").map(x => x.trim()).filter(Boolean);
    const suppliedColor = textValue(p.color || p.colorName || p.colour);
    const colorValue = /(?:размер|size)\s*\d+/i.test(suppliedColor)
      ? ""
      : suppliedColor || (titleParts.length > 1
        ? titleParts.slice(1).filter(x => !/(?:размер|size)\\s*\\d+/i.test(x)).pop() || ""
        : "");
    const L = (ru, en) => state.lang === "ru" ? ru : en;
    const specs = [
      [L("Артикул", "Article"), article],
      [L("Категория", "Category"), kindOf(p)],
      [L("Цвет", "Color"), colorValue],
      [L("Посадка", "Fit"), textValue(p.fit) || genderLabel],
      [L("Сезон", "Season"), textValue(p.season || p.seasons)],
      [L("Материал", "Material"), textValue(p.upperMaterial || p.upper || p.material)],
      [L("Подошва", "Sole"), textValue(p.sole || p.soleMaterial)],
      [L("Застёжка", "Closure"), textValue(p.closure)],
      ...featureParts.slice(0, 7).map(value => [L("Особенности", "Features"), value])
    ].filter(item => item[1]).filter((item, index, list) =>
      list.findIndex(other => other[0] === item[0] && other[1] === item[1]) === index
    );
    const sizesHtml = p.sizes.map(z => isSoldOut(p, z)
      ? `<button type="button" class="psz-b sz is-out" data-action="size-out" aria-disabled="true"><s>${esc(sizeLabel(z))}</s></button>`
      : `<button type="button" class="psz-b sz${priceAt(p, z) === null ? " is-price-pending" : ""}" data-action="size" data-id="${esc(p.id)}" data-size="${esc(z)}" aria-pressed="${sel === z}" title="${priceAt(p, z) === null ? (state.lang === "ru" ? "Цена для этого размера ещё проверяется" : "Price for this size is being checked") : ""}">${esc(sizeLabel(z))}</button>`
    ).join("");
    const statusHtml = p.source === "pont" && (!p.pontVariantsLoaded || p.pontVariantError)
      ? `<div class="small muted" id="pontVariantStatus">${p.pontVariantError ? (state.lang === "ru" ? "PONT не вернул размеры. Нажмите, чтобы повторить загрузку." : "PONT did not return sizes. Tap to retry.") : (state.lang === "ru" ? "Загружаем размеры и цены с PONT…" : "Loading sizes and prices from PONT…")}<button type="button" class="pont-size-retry" data-action="size-retry">${state.lang === "ru" ? "Повторить" : "Retry"}</button></div>` : "";
    const gallery = `<div class="pdp-editorial-gallery">
      <button type="button" class="pdp-photo-back" data-action="product-back" aria-label="${state.lang === "ru" ? "Назад к каталогу" : "Back to catalog"}"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button>
      ${media(p, "pdp-media", true)}
      ${p.images.length > 1 ? `<button type="button" class="pdp-gallery-arrow pdp-gallery-prev" data-action="gallery-prev" aria-label="Предыдущее фото">‹</button><button type="button" class="pdp-gallery-arrow pdp-gallery-next" data-action="gallery-next" aria-label="Следующее фото">›</button>` : ""}
      ${p.images.length > 1 ? `<div class="pdp-gallery-dots" aria-label="Фотографии товара">${p.images.map((src, i) => `<button type="button" class="pdp-dot" data-action="gallery-dot" data-index="${i}" aria-label="Фото ${i + 1}" aria-pressed="${i === 0}"><img src="${esc(imgUrl(src, 180))}" alt="" loading="lazy" decoding="async"></button>`).join("")}</div>` : ""}
    </div>`;
    const deliveryLabel = String(CFG.deliveryDays || "14–21").match(/дн/i) ? String(CFG.deliveryDays) : String(CFG.deliveryDays || "14–21") + " дней";
    const html = `<section class="wrap page pdp-page pdp-editorial pdp-pont-layout">
      ${gallery}
      <a class="back" href="#catalog-${p.category}">← ${catName(p.category)}</a>
      <div class="pdp-editorial-heading"><div class="pdp-editorial-brand">${esc(p.brand)}<span class="pdp-brand-verified" aria-label="Проверенный бренд">✓</span></div><h1 class="pdp-title">${esc(p.name)}</h1></div>
      <div class="pdp-pont-chips" aria-label="Категория товара">${chips.map(label => label === genderLabel && p.gender === "unisex" ? `<span class="pdp-unisex-chip">${esc(label)}</span>` : `<span>${esc(label)}</span>`).join("")}</div>
      <div class="pdp-pont-spec-wrap"><div class="pdp-pont-specs" id="pdpSpecsTrack">${specs.map(([label,value]) => `<div><b>${esc(label)}</b><span>${esc(value)}</span></div>`).join("")}</div><div class="pdp-pont-progress" aria-hidden="true"><span></span></div></div>
      <div class="pdp-pont-size-area">${`<div class="pdp-pont-sizebar" id="pdpSizeBar"><span class="pdp-pont-size-prefix">${state.lang === "ru" ? "Размер" : "Size"}</span><div class="psz-row" id="pszRow">${sizesHtml}</div><button class="pdp-size-more" type="button" data-action="size-more" aria-label="Показать все размеры" aria-expanded="false"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></div>`}${statusHtml}</div>
      <p class="err" id="sizeErr" role="alert" hidden>${t("pick_size")}</p>
      <div class="pdp-pont-help">
        <button type="button" class="pdp-help-row pdp-size-guide-trigger" data-action="open-size-help"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h5v16H4zM15 4h5v16h-5zM9 8h6M9 12h6M9 16h6"/></svg><span>${state.lang === "ru" ? (isShoeProduct(p) ? "Как определить размер обуви" : "Как определить размер") : "How to choose a size"}</span></button>
        <button type="button" class="pdp-help-row pdp-return-trigger" data-action="return-policy"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5 12 3l9 5.5-9 12-9-12Z"/><path d="M3 8.5h18M9 8.5l3 5 3-5"/></svg><span>${state.lang === "ru" ? "Этот товар можно вернуть, если размер не подойдёт. Как вернуть товар?" : "You can return this item if the size does not fit. How to return?"}</span></button>
        <button class="pdp-help-row" type="button" data-action="operator-open" data-message="${esc(state.lang === "ru" ? "Вопрос по товару: " + p.brand + " " + p.name + (article ? ", арт. " + article : "") + (sel ? ", размер " + sizeLabel(sel) : "") : "Product question: " + p.brand + " " + p.name + (article ? ", SKU " + article : "") + (sel ? ", size " + sizeLabel(sel) : ""))}"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/></svg><span>${state.lang === "ru" ? "Написать оператору" : "Message an operator"}</span></button>
      </div>
      <div class="pdp-pont-price-card"><div class="pdp-pont-price-main"><strong id="pdpPrice">${priceText}</strong><span>${esc(deliveryLabel)}</span></div><div class="pdp-pont-bonus"><span class="pdp-pont-bonus-icon">◇</span><span>${state.lang === "ru" ? "Бонусы за заказ — после доставки" : "Order bonuses after delivery"}</span></div></div>
      <p class="pdp-delivery-note">${state.lang === "ru" ? "Обратите внимание: срок доставки указан ориентировочно до прибытия товара в Ташкент. Фактическая дата может зависеть от оформления заказа и таможенных процедур." : "Please note: delivery timing is an estimate to Tashkent and may depend on order processing and customs."} <a href="#delivery">${state.lang === "ru" ? "Подробнее." : "More details."}</a></p>
      <div class="pdp-editorial-description"><details open><summary>${t("pd_desc")}</summary><p>${esc(describe(p))}</p></details><details><summary>${t("pd_care_caps")}</summary><p>${t("composition_note")}</p><p>${t("care_" + careKey)}</p></details></div>
      <div class="pdp-editorial-buy"><label for="pdpQty">${state.lang === "ru" ? "Количество" : "Quantity"}</label><div class="pdp-qty"><button type="button" data-action="qty-down" aria-label="−">−</button><input id="pdpQty" type="number" min="1" max="99" value="1" inputmode="numeric"><button type="button" data-action="qty-up" aria-label="+">+</button></div><button class="btn pbuy" type="button" data-action="add" data-id="${esc(p.id)}"><span>${t("buy_short")}</span></button></div>
      <div class="pdp-sticky-buy"><div class="pdp-sticky-hint">${sel ? "" : (state.lang === "ru" ? "Выберите размер" : "Choose a size")}</div><button type="button" data-action="add" data-id="${esc(p.id)}"><strong>${priceText}</strong><span>${state.lang === "ru" ? "В корзину" : "Add to cart"}</span></button></div>
    </section>`;
    return { html, title: p.brand + " " + p.name, mount(root) {
      const track = $("#pdpSpecsTrack", root), progress = $(".pdp-pont-progress span", root);
      if (!track || !progress) return;
      const updateProgress = () => {
        const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
        const visible = track.scrollWidth ? Math.min(1, track.clientWidth / track.scrollWidth) : 1;
        progress.style.width = Math.max(22, visible * 100) + "%";
        const travel = Math.max(0, progress.parentElement.clientWidth - progress.offsetWidth);
        progress.style.transform = `translateX(${maxScroll ? track.scrollLeft / maxScroll * travel : 0}px)`;
      };
      track.addEventListener("scroll", updateProgress, { passive: true });
      updateProgress();
    }};
  }
  const ICO_PICKUP = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="m4 7 8 4 8-4M12 11v10M8 5l8 4"/></svg>`;
  const ICO_COURIER = `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/></svg>`;

  /* ===== Address form (Pont style): type, name, phone, label, map, address ===== */
  function addrLine(a) {
    if (!a) return "";
    const addr = a.address || "";
    const parts = addr.split(",").map(x => x.trim().replace(/^(г\.|город|g\.|city of)\s*/i, "").toLowerCase());
    return a.city && !parts.includes(String(a.city).toLowerCase()) ? a.city + ", " + addr : addr;
  }
  function detectCity(addr) {
    const list = t("cities").split("|");
    const parts = String(addr || "").split(",").map(x => x.trim().replace(/^(г\.|город|g\.|city of)\s*/i, "").toLowerCase());
    return list.find(c => parts.includes(c.toLowerCase())) || list[0];
  }
  const AF_ICO = {
    courier: `<svg viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M5 13h22v20H5zM27 20h8l7 7v6H27z"/><circle cx="13" cy="35" r="4" fill="#fff"/><circle cx="35" cy="35" r="4" fill="#fff"/></svg>`,
    pickup: `<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"><path d="M8 18l16-8 16 8v18l-16 8-16-8z" fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round"/><path d="M8 18l16 8 16-8M24 26v18" fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round"/><path d="M16 14l16 8" stroke="#111" stroke-width="3"/></svg>`
  };
  function addrFormHtml(a) {
    a = a || {};
    const type = a.type === "pickup" ? "pickup" : "courier";
    const ph = String(a.phone || "").replace(/\D/g, "").replace(/^998/, "");
    const fmt = d => [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(" ");
    const [first, ...rest] = String(a.first != null ? a.first : (a.name || "")).split(" ");
    const last = a.last != null ? a.last : rest.join(" ");
    const L = (r, e) => (state.lang === "ru" ? r : e);
    return `<div class="af" data-type="${type}">
      <div class="af-lbl">${L("Способ доставки", "Delivery method")}</div>
      <div class="af-types">
        <button type="button" class="af-type" data-af-type="courier" aria-pressed="${type === "courier"}"><span class="af-ico af-ico-c">${AF_ICO.courier}</span><span class="af-tt"><b>${L("Курьер", "Courier")}</b><small>${L("до двери", "to your door")}</small></span></button>
        <button type="button" class="af-type" data-af-type="pickup" aria-pressed="${type === "pickup"}"><span class="af-ico af-ico-p">${AF_ICO.pickup}</span><span class="af-tt"><b>${L("Самовывоз", "Pickup")}</b><small>${L("пункт выдачи", "pickup point")}</small></span></button>
      </div>
      <div class="af-2">
        <label class="af-f"><span class="af-lbl">${L("Имя", "First name")}</span><input class="af-in" id="afFirst" autocomplete="given-name" placeholder="${L("Иван", "John")}" value="${esc(first || "")}"><span class="af-err" id="afFirstErr" hidden></span></label>
        <label class="af-f"><span class="af-lbl">${L("Фамилия", "Last name")}</span><input class="af-in" id="afLast" autocomplete="family-name" placeholder="${L("Иванов", "Smith")}" value="${esc(last || "")}"></label>
      </div>
      <label class="af-f"><span class="af-lbl">${L("Телефон", "Phone")}</span>
        <span class="af-phone"><b>+998</b><input id="afPhone" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="99 123 12 12" value="${esc(fmt(ph))}"></span>
        <span class="af-err" id="afPhoneErr" hidden>${L("Введите номер: +998 XX XXX XX XX", "Enter a number: +998 XX XXX XX XX")}</span></label>
      <label class="af-f"><span class="af-lbl">${L("Название (необязательно)", "Label (optional)")}</span><input class="af-in" id="afLabel" placeholder="${L("Дом, офис…", "Home, office…")}" value="${esc(a.label || "")}"></label>
      <div class="af-f"><span class="af-lbl">${L("Адрес на карте", "Address on the map")}</span>
        <div class="af-map" id="afMap"><div class="af-map-canvas" id="afMapCanvas"></div>
          <button type="button" class="af-where" id="afWhere"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10.5l7.5 2.5L13 20.5z"/></svg>${L("Где я", "Locate me")}</button>
          <span class="af-hint" id="afHint">${L("Нажмите на карту или «Где я»", "Tap the map or “Locate me”")}</span>
        </div></div>
      <label class="af-f"><span class="af-lbl" id="afAddrLbl">${type === "pickup" ? L("Ваш адрес или ориентир", "Your address or landmark") : L("Адрес доставки", "Delivery address")}</span>
        <textarea class="af-in af-ta" id="afAddress" rows="2" placeholder="${L("г. Ташкент, ул. Амира Темура, д. 1", "Tashkent, Amir Temur st., 1")}">${esc(addrLine(a))}</textarea><span class="af-err" id="afAddressErr" hidden></span></label>
      <div class="af-btns"><button type="button" class="af-cancel" id="afCancel">${L("Отмена", "Cancel")}</button><button type="button" class="af-save" id="afSave">${L("Сохранить", "Save")}</button></div>
    </div>`;
  }
  let leafletP = null;
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    if (!leafletP) leafletP = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
      s.onload = () => (window.L ? res(window.L) : rej());
      s.onerror = () => { leafletP = null; rej(); };
      document.head.appendChild(s);
    });
    return leafletP;
  }
  function mountAddrForm(box, a, onSave, onCancel) {
    a = a || {};
    const $b = sel => box.querySelector(sel);
    let type = a.type === "pickup" ? "pickup" : "courier";
    let pos = a.lat ? { lat: a.lat, lng: a.lng } : null;
    let autoAddr = "";
    const L = (r, e) => (state.lang === "ru" ? r : e);
    box.querySelectorAll("[data-af-type]").forEach(b => b.addEventListener("click", () => {
      type = b.dataset.afType;
      box.querySelectorAll("[data-af-type]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      $b("#afAddrLbl").textContent = type === "pickup" ? L("Ваш адрес или ориентир", "Your address or landmark") : L("Адрес доставки", "Delivery address");
    }));
    const phone = $b("#afPhone");
    phone.addEventListener("input", () => {
      let d = phone.value.replace(/\D/g, "");
      if (d.startsWith("998") && d.length > 9) d = d.slice(3);
      d = d.slice(0, 9);
      phone.value = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(" ");
      if (d.length === 9) $b("#afPhoneErr").hidden = true;
    });
    phone.addEventListener("blur", () => { const d = phone.value.replace(/\D/g, ""); $b("#afPhoneErr").hidden = !d.length || d.length === 9; $b(".af-phone").classList.toggle("is-bad", !!d.length && d.length !== 9); });
    // map
    let map = null, marker = null;
    const hint = $b("#afHint");
    const setHint = txt => { hint.textContent = txt; hint.hidden = !txt; };
    const geocode = (lat, lng) => {
      fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=${state.lang === "ru" ? "ru" : "en"}&zoom=18`)
        .then(r => r.json()).then(j => {
          const ad = j.address || {};
          const city = ad.city || ad.town || ad.village || ad.state || "";
          const street = ad.road || ad.pedestrian || ad.neighbourhood || ad.suburb || "";
          const txt = [city && (state.lang === "ru" ? "г. " + city : city), street, ad.house_number && (state.lang === "ru" ? "д. " + ad.house_number : ad.house_number)].filter(Boolean).join(", ");
          const ta = $b("#afAddress");
          if (txt && (!ta.value.trim() || ta.value === autoAddr)) { ta.value = txt; autoAddr = txt; $b("#afAddressErr").hidden = true; }
          setHint("");
        }).catch(() => setHint(L("Точка отмечена — допишите адрес ниже", "Pinned — type the address below")));
    };
    const place = (lat, lng, zoom) => {
      pos = { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
      if (!map) return;
      const icon = window.L.divIcon({ className: "af-pin", html: "<span></span>", iconSize: [34, 44], iconAnchor: [17, 42] });
      if (marker) marker.setLatLng([lat, lng]); else marker = window.L.marker([lat, lng], { icon }).addTo(map);
      if (zoom) map.setView([lat, lng], zoom);
      setHint(L("Ищем адрес…", "Finding address…"));
      geocode(lat, lng);
    };
    loadLeaflet().then(Lf => {
      if (!box.isConnected) return;
      const c = pos || { lat: 41.3111, lng: 69.2797 };
      map = Lf.map($b("#afMapCanvas"), { zoomControl: false, attributionControl: true }).setView([c.lat, c.lng], pos ? 16 : 11);
      Lf.control.zoom({ position: "bottomleft" }).addTo(map);
      let tileFail = 0;
      Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" })
        .on("tileerror", () => { if (++tileFail === 4) (() => { const m = $b("#afMap"); m.classList.add("is-off"); m.closest(".af-f").hidden = true; })(); }).addTo(map);
      map.on("click", e => place(e.latlng.lat, e.latlng.lng));
      if (pos) place(pos.lat, pos.lng);
      setTimeout(() => map.invalidateSize(), 60);
    }).catch(() => (() => { const m = $b("#afMap"); m.classList.add("is-off"); m.closest(".af-f").hidden = true; })());
    $b("#afWhere").addEventListener("click", () => {
      if (!navigator.geolocation) { toast(L("Геолокация недоступна", "Location unavailable")); return; }
      setHint(L("Определяем местоположение…", "Locating…"));
      navigator.geolocation.getCurrentPosition(p => place(p.coords.latitude, p.coords.longitude, 16),
        () => { setHint(L("Не удалось определить — нажмите на карту", "Couldn't locate — tap the map")); }, { enableHighAccuracy: true, timeout: 10000 });
    });
    $b("#afCancel").addEventListener("click", () => onCancel && onCancel());
    $b("#afSave").addEventListener("click", () => {
      const first = $b("#afFirst").value.trim(), last = $b("#afLast").value.trim();
      const d = phone.value.replace(/\D/g, ""), address = $b("#afAddress").value.trim();
      const errs = [];
      const show = (id, msg) => { const e = $b("#" + id + "Err"); if (msg) { e.textContent = msg; e.hidden = false; errs.push(id); } else if (id !== "afPhone") e.hidden = true; };
      show("afFirst", first ? "" : L("Введите имя", "Enter your name"));
      if (d.length !== 9) { $b("#afPhoneErr").hidden = false; $b(".af-phone").classList.add("is-bad"); errs.push("afPhone"); } else { $b("#afPhoneErr").hidden = true; $b(".af-phone").classList.remove("is-bad"); }
      show("afAddress", address ? "" : L("Укажите адрес на карте или напишите его", "Pin it on the map or type the address"));
      if (errs.length) { $b("#" + errs[0]).focus(); return; }
      onSave({ type, first, last, name: (first + " " + last).trim(), phone: "+998 " + phone.value, label: $b("#afLabel").value.trim(),
        address, city: detectCity(address), lat: pos ? pos.lat : null, lng: pos ? pos.lng : null });
    });
  }

  function addrListHtml() {
    if (!state.addrs.length) return `<div class="addr-empty">${t("addr_empty")}</div>`;
    return state.addrs.map((a, i) => `<label class="addr-card">
      <input type="radio" name="addrPick" value="${i}" ${state.addrSel === i ? "checked" : ""}>
      <span class="addr-dot" aria-hidden="true"></span>
      <span class="addr-txt"><b>${a.label ? esc(a.label) + " · " : ""}${esc(a.name)} · ${esc(a.phone)}</b><span>${esc(addrLine(a))}</span></span>
      <span class="addr-acts"><button type="button" class="addr-act" data-action="addr-edit" data-i="${i}">${t("edit")}</button><button type="button" class="addr-act" data-action="addr-del" data-i="${i}" aria-label="${t("remove")}">×</button></span>
    </label>`).join("");
  }

  function openDrawer() {
    const d = $("#drawer");
    if (!d) return;
    d.hidden = false;
    requestAnimationFrame(() => d.classList.add("is-open"));
    document.body.classList.add("noscroll");
    $$(".menubtn").forEach(b => b.setAttribute("aria-expanded", "true"));
    const route = "#" + (state.route || "home");
    $$(".drawer-list a").forEach(a => a.classList.toggle("is-cur", a.getAttribute("href") === route));
    setTimeout(() => { const x = $(".drawer-x"); if (x) x.focus(); }, 60);
  }
  function closeDrawer() {
    const d = $("#drawer");
    if (!d || d.hidden) return;
    d.classList.remove("is-open");
    document.body.classList.remove("noscroll");
    $$(".menubtn").forEach(b => b.setAttribute("aria-expanded", "false"));
    setTimeout(() => { d.hidden = true; }, 260);
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });

  function promoOff() {
    if (!state.promo) return 0;
    return Math.round(cartTotal() * state.promo.pct / 100 / 1000) * 1000;
  }
  function payTotal() { return Math.max(0, cartTotal() - promoOff()); }

  function summaryBox(top, bottom) {
    return `<aside class="summary">
      ${top || ""}
      <div class="sum-row"><span>${plural(count(), "items")}</span><span>${money(cartTotal())}</span></div>
      <div class="sum-row sum-total"><span>${t("total")}</span><span>${money(cartTotal())}</span></div>
      <p class="muted small">${t("total_note")}</p>
      ${bottom || ""}
    </aside>`;
  }

  function viewCart() {
    if (!state.cart.length) {
      return {
        title: t("cart"),
        html: `<section class="wrap page"><div class="page-head"><h1>${t("cart")}</h1></div>
          <div class="empty"><p>${t("cart_empty")}</p><a class="btn btn-primary" href="#catalog">${t("cta_catalog")}</a></div></section>`
      };
    }
    const X = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
    const lines = state.cart.map((l, i) => {
      const p = byId[l.id];
      return `<div class="cl">
        <div class="cl-left"><a href="#p-${esc(p.id)}" tabindex="-1" aria-hidden="true">${media(p, "cl-art")}</a></div>
        <div class="cl-meta">
          <a class="cl-name" href="#p-${esc(p.id)}"><b>${esc(p.brand)}</b> ${esc(p.name)}</a>
          <span class="cl-size">${p.category === "shoes" ? "EU " : ""}${esc(sizeLabel(l.size))}</span>
        </div>
        <div class="cl-qty" role="group" aria-label="${t("qty")}">
          <button type="button" data-action="dec" data-i="${i}" aria-label="${t("less")}" ${l.qty <= 1 ? "disabled" : ""}>−</button>
          <span>${l.qty}</span>
          <button type="button" data-action="inc" data-i="${i}" aria-label="${t("more_qty")}">+</button>
          <strong class="cl-total">${money(priceAt(p, l.size) * l.qty)}</strong>
        </div>
        <button type="button" class="cl-x" data-action="remove" data-i="${i}" aria-label="${t("remove")}">${X}</button>
      </div>`;
    }).join("");
    const box = `<aside class="cbox">
      <h2>${t("cart_sum")}</h2>
      <div class="cb-row"><span>${t("cart_goods")} (${count()})</span><span>${money(cartTotal())}</span></div>
      <div class="cb-row"><span>${t("delivery")}</span><span class="cb-muted">${t("cart_deliv_later")}</span></div>
      <div class="cb-pay"><span>${t("cart_to_pay")}</span><strong>${money(cartTotal())}</strong></div>
      <a class="btn cb-go" href="#checkout" data-action="go-checkout">${t("checkout")}</a>
      <p class="cb-note">${t("cart_note")}</p>
    </aside>`;
    return {
      title: t("cart"),
      html: `<section class="wrap page cart2">
        <div class="page-head"><h1>${t("cart")}</h1></div>
        ${profTabs("cart")}
        <div class="cart-grid"><div class="cl-list"><h2 class="cl-head">${state.lang === "ru" ? "Товары" : "Items"} <span>${plural(count(), "items")}</span></h2>${lines}</div><div class="cart-side">${box}
          <p class="cart-pay-note">${state.lang === "ru" ? "Цены указаны в сумах. Оплата картой Uzcard / Humo через Click и Payme." : "Prices are in UZS. Pay by Uzcard / Humo via Click and Payme."}</p>
          <a class="cart-op" href="${esc(tgUrl(state.lang === "ru" ? "Здравствуйте! Вопрос по корзине" : "Hi! A question about my cart"))}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 11.6a8.4 8.4 0 0 1-12.3 7.4L3.5 20.5l1.6-4.5a8.4 8.4 0 1 1 15.4-4.4Z"/></svg>${state.lang === "ru" ? "Написать оператору" : "Message an operator"}</a>
        </div></div>
      </section>`
    };
  }

  function viewCheckout() {
    if (!state.cart.length) return viewCart();
    if (!storage.get("gd_profile", null)) {
      const va = viewAccount();
      const a = va.html.indexOf("<!--plogin-->"), b = va.html.indexOf("<!--/plogin-->");
      const L = (r, e) => (state.lang === "ru" ? r : e);
      return {
        title: t("co_title"),
        html: `<section class="wrap page prof co-gate">
          <a class="back" href="#cart">← ${t("cart")}</a>
          <div class="page-head"><h1>${L("Оформление заказа", "Checkout")}</h1></div>
          <p class="prof-lead co-gate-lead">${L("Войдите, чтобы оформить заказ. Товары из корзины сохранятся.", "Sign in to place your order. Your cart will be kept.")}</p>
          ${va.html.slice(a, b)}
        </section>`,
        mount(root) {
          const lb = $("#loginBtn", root);
          if (lb) lb.addEventListener("click", () => storage.set("gd_after_login", "checkout"), true);
          storage.set("gd_after_login", "checkout");
          va.mount(root);
        }
      };
    }
    const d = state.draft || {};
    const cities = t("cities").split("|");
    const delivery = ["pickup", "courier"].includes(d.delivery) ? d.delivery : "courier";
    const mini = `<ul class="mini">${state.cart.map(l => {
      const p = byId[l.id];
      return `<li><span>${esc(p.brand + " " + p.name)} · ${esc(sizeLabel(l.size))} × ${l.qty}</span><span>${money(priceAt(p, l.size) * l.qty)}</span></li>`;
    }).join("")}</ul>`;

    const html = `<section class="wrap page">
      <a class="back" href="#cart">← ${t("cart")}</a>
      <div class="page-head"><h1>${t("co_title")}</h1><p class="muted">${t("co_lead")}</p></div>
      <div class="cart-grid">
        <form class="form co-form" id="coForm" novalidate>
          <div class="co-card">
            <h2 class="co-h">${t("get_ways")}</h2>
            <div class="get-opts" role="radiogroup" aria-label="${t("get_ways")}">
              ${[["pickup", ICO_PICKUP], ["courier", ICO_COURIER]].map(([v, ico]) => `<label class="get-opt">
                <input type="radio" name="delivery" value="${v}" ${delivery === v ? "checked" : ""}>
                <span class="get-ico" aria-hidden="true">${ico}</span>
                <span class="get-kind">${t("get_" + v + "_k")}</span>
                <b class="get-name">${t("get_" + v)}</b>
                <span class="get-note">${t("get_" + v + "_n")}</span>
              </label>`).join("")}
            </div>
            <h3 class="co-cap">${t("addr_caps")}</h3>
            <div id="addrList" class="addr-list">${addrListHtml()}</div>
            <div id="addrInline" class="ap-formbox co-afbox" hidden></div>
            <button type="button" class="addr-add" id="addrAddBtn" data-action="addr-new"><span aria-hidden="true">+</span> ${t("addr_add")}</button>
            <p class="err" id="addrErr" hidden>${t("addr_need")}</p>
            <input type="hidden" id="coName" name="name"><input type="hidden" id="coPhone" name="phone"><input type="hidden" id="coCity" name="city"><input type="hidden" id="coAddress" name="address">
            ${field("coComment", t("f_comment"), `<textarea id="coComment" name="comment" placeholder="${t("f_comment_ph")}">${esc(d.comment || "")}</textarea>`)}
          </div>
        </form>
        <aside class="cbox cobox">
          <h2>${t("cart_sum")}</h2>
          ${mini}
          <div class="promo-row">
            <input id="coPromo" form="coForm" name="promo" autocomplete="off" placeholder="${t("promo_ph")}" value="${esc(state.promo ? state.promo.code : "")}" aria-label="${t("promo_ph")}">
            <button type="button" class="promo-btn" data-action="promo">${t("promo_apply")}</button>
          </div>
          <p class="promo-msg" id="promoMsg" ${state.promo ? "" : "hidden"}>${state.promo ? t("promo_ok", { n: state.promo.pct }) : ""}</p>
          <div class="cb-sep"></div>
          <div class="cb-row"><span>${t("cart_goods")}</span><span>${money(cartTotal())}</span></div>
          <div class="cb-row" id="promoRow" ${state.promo ? "" : "hidden"}><span>${t("promo_disc")}</span><span class="cb-minus">−${money(promoOff())}</span></div>
          <div class="cb-row"><span>${t("delivery")}</span><span class="cb-muted">${t("co_deliv_mgr")}</span></div>
          <div class="cb-pay"><span>${t("cart_to_pay")}</span><strong id="coPay">${money(payTotal())}</strong></div>
          <div class="pay-head"><span>${t("pay_method")}</span></div>
          <div class="pay-opts" role="radiogroup" aria-label="${t("pay_method")}">
            ${[["click", "Click"], ["payme", "Payme"]].map(([v, n]) => `<label class="pay-opt">
              <input type="radio" form="coForm" name="pay" value="${v}" ${(d.pay || "click") === v ? "checked" : ""}>
              <span class="pay-ico pay-ico-${v}" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg></span>
              <span class="pay-txt"><b>${n}</b><span>${t("pay_card_via", { m: n })}</span></span>
              <span class="pay-dot" aria-hidden="true"></span>
            </label>`).join("")}
          </div>
          <button class="btn cb-go" id="coSubmit" type="submit" form="coForm">${t("co_confirm")}</button>
          <p class="co-need" id="coNeed"></p>
          <p class="cb-note">${t("co_pay_note")}</p>
        </aside>
      </div>
      <div class="fsheet" id="asheet" hidden>
        <div class="fsheet-back" data-action="addr-close"></div>
        <div class="fsheet-panel" role="dialog" aria-modal="true" aria-labelledby="asheetTitle">
          <div class="fsheet-head"><h2 id="asheetTitle">${t("addr_new")}</h2><button type="button" class="fsheet-x" data-action="addr-close" aria-label="${t("close")}">×</button></div>
          <div class="fsheet-body" id="asheetBody"></div>
        </div>
      </div>
    </section>`;

    return {
      html,
      title: t("co_title"),
      mount(root) {
        const form = $("#coForm", root);
        const draftOf = () => Object.fromEntries(new FormData(form));
        const need = () => {
          const x = Object.fromEntries(new FormData(form));
          const miss = [];
          if (!String(x.address || "").trim()) miss.push(t("addr_word"));
          const b = $("#coSubmit"), n = $("#coNeed");
          b.classList.toggle("is-off", miss.length > 0);
          n.textContent = miss.length ? t("co_need", { list: miss.join(", ") }) : "";
          n.hidden = !miss.length;
        };
        const sync = () => {
          const a = state.addrs[state.addrSel];
          $("#coName").value = a ? a.name : ""; $("#coPhone").value = a ? a.phone : "";
          $("#coCity").value = a ? a.city : ""; $("#coAddress").value = a ? a.address : "";
          if (a) $("#addrErr").hidden = true;
          need();
        };
        const redraw = () => { $("#addrList").innerHTML = addrListHtml(); sync(); };
        const sheet = $("#asheet", root);
        let editing = -1;
        const inline = $("#addrInline", root);
        const closeInline = () => { inline.hidden = true; inline.innerHTML = ""; $("#addrList").hidden = false; $("#addrAddBtn").hidden = false; };
        const openSheet = i => {
          state.draft = draftOf();
          const cur = (form.querySelector('input[name="delivery"]:checked') || {}).value;
          goAddrForm(i, "checkout", cur);
        };
        const closeSheet = () => { sheet.hidden = true; document.body.classList.remove("noscroll"); };
        root.addEventListener("click", e => {
          const b = e.target.closest("[data-action]");
          if (!b) return;
          const act = b.dataset.action;
          if (act === "addr-new") openSheet(-1);
          else if (act === "addr-close") closeSheet();
          else if (act === "addr-edit") { e.preventDefault(); openSheet(Number(b.dataset.i)); }
          else if (act === "addr-del") {
            e.preventDefault();
            const i = Number(b.dataset.i);
            state.addrs.splice(i, 1);
            if (state.addrSel === i) state.addrSel = state.addrs.length ? 0 : -1; else if (state.addrSel > i) state.addrSel--;
            storage.set("gd_addrs", state.addrs); redraw();
          } else if (act === "addr-save") {
            const v = { city: $("#aCity").value, address: $("#aAddress").value.trim(), name: $("#aName").value.trim(), phone: $("#aPhone").value.trim() };
            const dg = v.phone.replace(/\D/g, "");
            const errs = {};
            if (!v.address) errs.aAddress = t("err_address");
            if (!v.name) errs.aName = t("err_name");
            if (!/^998\d{9}$/.test(dg) && !/^\d{9}$/.test(dg)) errs.aPhone = t("err_phone");
            ["aAddress", "aName", "aPhone"].forEach(id => {
              const inp = $("#" + id), er = $("#" + id + "Err");
              if (errs[id]) { inp.setAttribute("aria-invalid", "true"); er.textContent = errs[id]; er.hidden = false; }
              else { inp.removeAttribute("aria-invalid"); er.hidden = true; }
            });
            const bad = Object.keys(errs)[0];
            if (bad) { $("#" + bad).focus(); return; }
            if (editing >= 0) state.addrs[editing] = v; else { state.addrs.push(v); state.addrSel = state.addrs.length - 1; }
            storage.set("gd_addrs", state.addrs); closeSheet(); redraw();
          }
        });
        sheet.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
        if (state.addrSel < 0 && state.addrs.length) state.addrSel = 0;
        sync();
        form.addEventListener("input", () => { state.draft = draftOf(); need(); });
        form.addEventListener("change", e => {
          if (e.target.name === "addrPick") { state.addrSel = Number(e.target.value); sync(); }
          state.draft = draftOf();
          need();
        });
        form.addEventListener("submit", async e => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(form));
          if (!String(data.address || "").trim()) {
            $("#addrErr").hidden = false;
            openSheet(-1);
            return;
          }
          const built = buildOrder(data);
          let server = null;
          if (CFG.apiBase) {
            const btn = $("#coSubmit");
            btn.disabled = true;
            try {
              const r = await fetch(CFG.apiBase.replace(/\/$/, "") + "/api/orders", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  name: String(data.name).trim(), phone: String(data.phone).trim(), city: data.city,
                  address: String(data.address).trim(), delivery: data.delivery, pay: data.pay || "click", comment: String(data.comment || "").trim(),
                  items: state.cart.map(l => ({ product_id: l.id, size: l.size, qty: l.qty }))
                })
              });
              if (!r.ok) throw new Error(String(r.status));
              server = await r.json();
            } catch (err) {
              btn.disabled = false;
              toast(t("api_fail"));
              return;
            }
          }
          const o = createOrder({
            type: "cart",
            id: built.id,
            text: built.text,
            total: payTotal(),
            customer: { name: String(data.name).trim(), phone: String(data.phone).trim(), city: data.city, address: String(data.address).trim(), delivery: data.delivery, pay: data.pay || "click", promo: state.promo ? state.promo.code : "" },
            lines: state.cart.map(l => { const p = byId[l.id]; return { pid: p.id, title: p.brand + " " + p.name, size: l.size, qty: l.qty, price: priceAt(p, l.size), cny: (p.sizeCny && p.sizeCny[l.size]) || p.dewuCny }; }),
            ...(server ? { id: server.number, apiToken: server.token, total: server.total, payLinks: server.pay || {} } : {})
          });
          if (!o) { toast(t("store_full")); return; }
          state.cart = [];
          state.draft = null;
          state.promo = null;
          saveCart();
          location.hash = "order-" + o.id;
        });
      }
    };
  }

  function orderNumber() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return "GD-" + String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + Math.floor(1000 + Math.random() * 9000);
  }

  function buildOrder(data) {
    const id = orderNumber();
    const lines = state.cart.map((l, i) => {
      const p = byId[l.id];
      let s = `${i + 1}. ${p.brand} ${p.name}, ${t("size").toLowerCase()} ${sizeLabel(l.size)}, ${l.qty} ${t("pcs")}, ${money(priceAt(p, l.size) * l.qty)}\n   ${t("article")}: ${code(p)}`;
      if (p.poizonUrl) s += `\n   ${t("adm_link")}: ${p.poizonUrl}`;
      return s;
    });
    const comment = String(data.comment || "").trim();
    const text = [
      `${t("order_word")} ${id}`,
      `${t("f_name")}: ${String(data.name).trim()}`,
      `${t("f_phone")}: ${String(data.phone).trim()}`,
      `${t("f_delivery")}: ${t(data.delivery === "pickup" ? "get_pickup" : "get_courier")}`,
      `${t("f_city")}: ${data.city}`,
      `${t("f_address")}: ${String(data.address).trim()}`,
      `${t("pay_method")}: ${data.pay === "payme" ? "Payme" : "Click"}`,
      "",
      lines.join("\n"),
      "",
      ...(state.promo ? [`${t("promo_word")}: ${state.promo.code} (−${state.promo.pct}%, −${money(promoOff())})`] : []),
      `${t("total")}: ${money(payTotal())}`
    ].concat(comment ? [`${t("f_comment")}: ${comment}`] : []).join("\n");
    return { id, text };
  }

  function viewDone() {
    if (!state.order) return viewCart();
    const o = state.order;
    return {
      title: o.id,
      html: `<section class="wrap page narrow">
        <div class="page-head">
          <span class="eyebrow">${t("done_eyebrow")}</span>
          <h1>${t("done_title", { num: esc(o.id) })}</h1>
          <p class="muted">${t("done_sub")}</p>
        </div>
        ${sendPanel(o.text, t("order_word") + " " + o.id)}
        <button class="btn btn-ghost" type="button" data-action="clear-cart">${t("clear_cart")}</button>
      </section>`
    };
  }

  function viewLink() {
    const html = `<section class="wrap page">
      <div class="page-head">
        <span class="eyebrow">${t("link_eyebrow")}</span>
        <h1>${t("link_title")}</h1>
        <p class="muted prose">${t("link_sub")}</p>
      </div>
      <div class="cart-grid">
        <form class="form" id="linkForm" novalidate>
          ${field("lkUrl", t("f_link"), `<input id="lkUrl" name="url" inputmode="url" autocomplete="off" placeholder="${t("f_link_ph")}">`)}
          ${field("lkItem", t("f_item"), `<input id="lkItem" name="item" autocomplete="off" placeholder="${t("f_item_ph")}">`)}
          <div class="two">
            ${field("lkSize", t("size"), `<input id="lkSize" name="size" autocomplete="off" placeholder="${t("f_size_ph")}">`)}
            ${field("lkColor", t("f_color"), `<input id="lkColor" name="color" autocomplete="off" placeholder="${t("f_color_ph")}">`)}
          </div>
          ${field("lkShot", t("f_shot"), `<input id="lkShot" type="file" accept="image/*"><span class="small muted" id="lkShotMsg"></span><div id="lkShotPrev"></div>`)}
          <div class="two">
            ${field("lkCat", t("f_cat"), `<select id="lkCat" name="cat"><option value="">${t("choose")}</option>${CATS.map(c => `<option value="${c}">${catName(c)}</option>`).join("")}</select>`)}
            ${field("lkContact", t("f_contact"), `<input id="lkContact" name="contact" autocomplete="tel" placeholder="${t("f_contact_ph")}">`)}
          </div>
          <button class="btn btn-primary" type="submit">${t("link_submit")}</button>
        </form>
        <aside class="summary est">
          <span class="eyebrow">${t("link_how")}</span>
          <p>${t("link_how_text")}</p>
        </aside>
      </div>
      <div id="linkOut" class="sec narrow" hidden></div>
    </section>`;

    return {
      html,
      title: t("link_title"),
      mount(root) {
        const form = $("#linkForm", root);
        const estimate = () => null;
        state.linkShot = null;
        $("#lkShot", root).addEventListener("change", async e => {
          const f = e.target.files && e.target.files[0];
          state.linkShot = null;
          $("#lkShotMsg").textContent = "";
          $("#lkShotPrev").innerHTML = "";
          if (!f) return;
          try {
            state.linkShot = await readPhoto(f, 900);
            $("#lkShotMsg").textContent = t("shot_added");
            $("#lkShotPrev").innerHTML = photosHtml([state.linkShot]);
          } catch (err) { }
        });
        form.addEventListener("input", estimate);
        form.addEventListener("change", estimate);
        form.addEventListener("submit", e => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(form));
          const url = String(data.url || "").trim(), item = String(data.item || "").trim();
          const err = $("#lkUrlErr");
          if (!url && !item) {
            $("#lkUrl").setAttribute("aria-invalid", "true");
            err.textContent = t("err_link");
            err.hidden = false;
            $("#lkUrl").focus();
            return;
          }
          $("#lkUrl").removeAttribute("aria-invalid");
          err.hidden = true;
          const price = estimate();
          const rows = [
            t("link_word"),
            url && `${t("f_link")}: ${url}`,
            item && `${t("f_item")}: ${item}`,
            String(data.size || "").trim() && `${t("size")}: ${String(data.size).trim()}`,
            data.cat && `${t("f_cat")}: ${catName(data.cat)}`,
            String(data.cny || "").trim() && `${t("f_cny")}: ${String(data.cny).trim()}`,
            price !== null && `${t("est_price")}: ≈ ${money(price)}`,
            String(data.contact || "").trim() && `${t("f_contact")}: ${String(data.contact).trim()}`
          ].filter(Boolean).join("\n");
          const fields = {
            type: "link",
            text: rows,
            total: null,
            estimate: price,
            customer: { contact: String(data.contact || "").trim() },
            link: { url, item, size: String(data.size || "").trim(), color: String(data.color || "").trim(), cat: data.cat || "", cny: String(data.cny || "").trim(), shot: state.linkShot },
            lines: [{ title: item || url, size: String(data.size || "").trim(), qty: 1, price: null }]
          };
          let o = createOrder(fields);
          if (!o && state.linkShot) { fields.link.shot = null; o = createOrder(fields); }
          const out = $("#linkOut");
          out.innerHTML = `<div class="sec-head"><h2>${t("link_ready")}</h2>${o ? `<a class="btn btn-primary" href="#order-${esc(o.id)}">${t("track_link")}</a>` : ""}</div>
            ${state.linkShot ? `<p class="small muted">${t("shot_tg")}</p>` : ""}${sendPanel(rows, t("link_word"))}`;
          out.hidden = false;
          out.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        });
      }
    };
  }

  function viewDelivery() {
    return {
      title: t("del_title"),
      html: `
      <section class="dlv-hero">
        <div class="wrap">
          <h1>${t("dlv_h", { days: CFG.deliveryDays })}</h1>
          <p>${t("dlv_p")}</p>
          <div class="dlv-steps">
            ${[["cart", "dlv_s1"], ["box", "dlv_s2"], ["plane", "dlv_s3"], ["truck", "dlv_s4"]].map(([ic, k], i) => {
              const I = {
                cart: '<path d="M2.5 3.5h2.3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.7a1.5 1.5 0 0 0 1.5-1.1l1.6-6.8H6.1"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
                box: '<path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="m4 7 8 4 8-4M12 11v10M8 5l8 4"/>',
                plane: '<path d="M21 4.5c.6-.6.6-1.5 0-2.1s-1.5-.6-2.1 0L15 6.3 5.6 4 4 5.6l7.6 4.6-3.6 3.6-2.8-.4L4 14.6l3.4 1.9L9.3 20l1.2-1.2-.4-2.8 3.6-3.6 4.6 7.6 1.6-1.6L17.7 9Z"/>',
                truck: '<path d="M2 6h11v10H2zM13 9h4.5l3.5 3.5V16h-8z"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'
              };
              const d = (CFG.deliverySteps || [])[i];
              return `<div class="dlv-step"><span class="dlv-ico"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[ic]}</svg></span><b>${t(k)}</b>${d ? `<span>${esc(d)}</span>` : ""}</div>`;
            }).join("")}
          </div>
        </div>
      </section>
      <section class="dlv-help">
        <div class="wrap">
          <span class="dlv-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.6"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.6"/></svg></span>
          <h2>${t("help_h")}</h2>
          <p>${t("help_p")}</p>
          <a class="dlv-help-btn" href="${esc(tgUrl())}" target="_blank" rel="noopener">${t("help_btn")}</a>
        </div>
      </section>`
    };
  }

  function viewContacts() {
    const c = CFG.contacts;
    const block = (label, value, actions) => `<div class="ccard">
      <span class="eyebrow">${label}</span>
      <span class="val">${esc(value)}</span>
      <div class="row">${actions}<button class="btn btn-ghost" type="button" data-action="copy-val" data-val="${esc(value)}">${ICON.copy}${t("copy_short")}</button></div>
    </div>`;
    return {
      title: t("contacts_title"),
      html: `<section class="wrap page">
        <div class="page-head"><h1>${t("contacts_title")}</h1><p class="muted">${t("contacts_sub")}</p></div>
        <div class="cgrid">
          ${block("Telegram", "@" + c.telegram, `<a class="btn btn-primary" href="${esc(tgUrl())}" target="_blank" rel="noopener">${ICON.send}${t("open_tg")}</a>`)}
          ${block(t("email"), c.email, `<a class="btn btn-ghost" href="mailto:${esc(c.email)}">${ICON.mail}${t("write")}</a>`)}
          ${block(t("phone"), c.phoneDisplay, `<a class="btn btn-ghost" href="${esc(telUrl())}">${ICON.phone}${t("call")}</a>`)}
        </div>
      </section>`
    };
  }

  function viewPricing() {
    const pct = v => {
      const x = Math.round(v * 1000) / 10;
      return (Number.isInteger(x) ? String(x) : x.toFixed(1)) + "%";
    };
    const rows = PRODUCTS.map(p => {
      const comp = typeof p.competitorUzs === "number" && p.competitorUzs > 0 ? p.competitorUzs : null;
      return { p, comp, diff: comp ? (p.price - comp) / comp : null };
    });
    const compared = rows.filter(r => r.diff !== null);
    let summary = t("pr_no_comp");
    if (compared.length) {
      const avg = compared.reduce((s, r) => s + r.diff, 0) / compared.length;
      summary = t(avg <= 0 ? "pr_cheaper" : "pr_dearer", { pct: Math.abs(avg * 100).toFixed(1), n: compared.length });
    }
    const html = `<section class="wrap page">
      <div class="page-head"><h1>${t("pricing_title")}</h1><p class="muted prose">${t("pricing_note")}</p></div>
      <div class="kv">
        <div><span>${t("pr_rate")}</span><span>1 ¥ = ${money(CFG.cnyToUzs)}</span></div>
        <div><span>${t("pr_round")}</span><span>${t("pr_up_to", { n: num(CFG.roundTo) })}</span></div>
      </div>
      <div class="markups">${CATS.map(c => `<div><span>${catName(c)}</span><b>+${pct(CFG.markups[c] || 0)}</b></div>`).join("")}</div>
      <p class="callout">${summary}</p>
      <div class="tbl-wrap"><table>
        <thead><tr><th>${t("pr_item")}</th><th>${t("pr_cat")}</th><th class="num">${t("pr_base")}</th><th class="num">${t("pr_markup")}</th><th class="num">${t("pr_retail")}</th><th class="num">${t("pr_comp")}</th><th class="num">${t("pr_diff")}</th></tr></thead>
        <tbody>${rows.map(({ p, comp, diff }) => `<tr>
          <td><a href="#p-${esc(p.id)}">${esc(p.brand + " " + p.name)}</a></td>
          <td>${catName(p.category)}</td>
          <td class="num">¥${num(p.dewuCny)}</td>
          <td class="num">+${pct(CFG.markups[p.category])}</td>
          <td class="num">${money(p.price)}</td>
          <td class="num">${comp ? money(comp) : "—"}</td>
          <td class="num">${diff === null ? "—" : (diff > 0 ? "+" : "") + (diff * 100).toFixed(1) + "%"}</td>
        </tr>`).join("")}</tbody>
      </table></div>
    </section>`;
    return { html, title: t("pricing_title") };
  }

  function viewNotFound() {
    return {
      title: t("nf_title"),
      html: `<section class="wrap page"><div class="page-head"><h1>${t("nf_title")}</h1></div><div class="empty">
        <p>${t("nf_text")}</p>
        <div class="row"><a class="btn btn-primary" href="#home">${t("to_home")}</a><a class="btn btn-ghost" href="#catalog">${t("nav_catalog")}</a></div>
      </div></section>`
    };
  }

  /* Orders: demo, stored in this browser */

  const STATUS_FLOW = ["review", "awaiting_payment", "sent", "paid", "packing", "in_transit", "delivered"];
  const STAGE_OF = { review: 1, awaiting_payment: 1, sent: 1, cancelled: 1, paid: 2, packing: 2, refunded: 2, in_transit: 3, delivered: 3 };
  const ROLES = ["manager", "courier"];
  const ROLE_TASKS = { manager: ["review", "awaiting_payment", "sent", "paid", "packing"], courier: ["in_transit"] };
  const NEXT = { awaiting_payment: "paid", sent: "paid", paid: "packing", packing: "in_transit", in_transit: "delivered" };
  const NEXT_LABEL = { awaiting_payment: "adm_mark_paid", sent: "adm_mark_paid", paid: "adm_start_packing", packing: "adm_send", in_transit: "adm_delivered" };
  const COURIERS = ["Fargo", "Yandex Delivery", "BTS", "own"];
  const PAY_METHODS = ["Click", "Payme", "Uzum Pay", "Visa / Mastercard"];

  let ORDERS = storage.get("gd_orders", []);
  if (!Array.isArray(ORDERS)) ORDERS = [];
  const OLD_STATUS = { ready_to_buy: "paid", bought: "packing", at_warehouse: "packing", shipped: "in_transit", customs: "in_transit", released: "in_transit", tashkent: "in_transit", courier: "in_transit" };
  ORDERS.forEach(o => {
    if (OLD_STATUS[o.status]) o.status = OLD_STATUS[o.status];
    (o.history || []).forEach(h => { if (OLD_STATUS[h.status]) h.status = OLD_STATUS[h.status]; });
  });
  if (!["manager", "courier"].includes(state.role)) state.role = "manager";
  const pendingPhotos = {};

  function saveOrders() {
    try { localStorage.setItem("gd_orders", JSON.stringify(ORDERS)); return true; }
    catch (e) { return false; }
  }
  const orderById = id => ORDERS.find(o => o.id === id);
  const stLabel = s => t("st_" + s);
  const courierName = c => (c === "own" ? t("courier_own") : c);
  const byLabel = b => (b === "client" ? t("by_client") : t("role_" + b));
  function fmtDate(ms) {
    return new Date(ms).toLocaleString(state.lang === "ru" ? "ru-RU" : "en-US", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function pushStatus(o, status, by, extra) {
    o.status = status;
    o.history.push(Object.assign({ status, at: Date.now(), by }, extra || {}));
  }

  function createOrder(fields) {
    const o = Object.assign({ id: orderNumber(), createdAt: Date.now(), history: [] }, fields);
    pushStatus(o, o.type === "link" ? "review" : "awaiting_payment", "client");
    ORDERS.unshift(o);
    if (saveOrders()) return o;
    ORDERS.shift();
    return null;
  }

  function readPhoto(file, max) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, (max || 900) / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
      img.src = url;
    });
  }

  function pill(o) {
    const tone = o.status === "delivered" ? "ok" : (o.status === "refunded" || o.status === "cancelled") ? "bad" : (o.status === "review" || o.status === "awaiting_payment" || o.status === "sent") ? "wait" : "go";
    return `<span class="pill pill-${tone}">${stLabel(o.status)}</span>`;
  }

  function photosHtml(list) {
    if (!list || !list.length) return "";
    return `<div class="photos">${list.map(src => `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="" loading="lazy"></a>`).join("")}</div>`;
  }

  function timelineHtml(o) {
    const flow = STATUS_FLOW.filter(s => (o.type === "link" || s !== "review") && (s !== "sent" || o.status === "sent"));
    const hist = {};
    o.history.forEach(h => { hist[h.status] = h; });
    const terminal = o.status === "refunded" || o.status === "cancelled";
    let lastStage = 0;
    const items = flow.map((s, idx) => {
      const nextNewStage = idx < flow.length - 1 && STAGE_OF[flow[idx + 1]] !== STAGE_OF[s];
      const h = hist[s];
      const cls = h ? (s === o.status && s !== "delivered" ? "now" : "done") : (terminal ? "skip" : "todo");
      const st = STAGE_OF[s];
      const head = st !== lastStage ? `<li class="tl-stage">${t("stage_n", { n: st })} · ${t("stage_" + st)}</li>` : "";
      lastStage = st;
      const nowDelay = cls === "now" && h ? ` style="--tl-delay:-${Math.min(30, Math.max(0, (Date.now() - h.at) / 1000)).toFixed(1)}s"` : "";
      if (cls === "now" && h) o._tlDelay = Math.min(30, Math.max(0, (Date.now() - h.at) / 1000)).toFixed(1);
      return head + `<li class="tl-item tl-${cls}${nextNewStage ? " tl-last-in-stage" : ""}" data-st="${s}"${nowDelay}>
        <span class="tl-dot" aria-hidden="true"></span>
        <div class="tl-body">
          <span class="tl-label">${stLabel(s)}</span>
          ${h ? `<span class="tl-meta">${fmtDate(h.at)} · ${byLabel(h.by)}</span>` : ""}
          ${h && h.note ? `<p class="tl-note">${esc(h.note)}</p>` : ""}
          ${h && h.courier ? `<p class="tl-note">${esc(t("courier_via", { c: courierName(h.courier) }))}</p>` : ""}
          ${h ? photosHtml(h.photos) : ""}
        </div>
      </li>`;
    }).join("");
    const end = terminal ? (() => {
      const h = hist[o.status];
      return `<li class="tl-item tl-bad"><span class="tl-dot" aria-hidden="true"></span><div class="tl-body">
        <span class="tl-label">${stLabel(o.status)}</span>
        <span class="tl-meta">${fmtDate(h.at)} · ${byLabel(h.by)}</span>
        ${h.note ? `<p class="tl-note">${esc(h.note)}</p>` : ""}</div></li>`;
    })() : "";
    const nd = o._tlDelay ? ` style="--tl-next-delay:-${o._tlDelay}s"` : "";
    delete o._tlDelay;
    return `<ol class="timeline"${nd}>${items}${end}</ol>`;
  }

  function orderLinesHtml(o) {
    return `<ul class="mini">${o.lines.map(l => `<li><span>${esc(l.title)}${l.size ? " · " + esc(sizeLabel(l.size)) : ""}${l.qty > 1 ? " × " + l.qty : ""}</span><span>${l.price ? money(l.price * l.qty) : "—"}</span></li>`).join("")}</ul>`;
  }

  function viewFavs() {
    const list = state.favs.map(id => byId[id]).filter(Boolean);
    return {
      title: t("favs_title"),
      html: `<section class="wrap page">
        <div class="page-head"><h1>${t("nav_favs")}</h1></div>
        ${profTabs("favs")}
        <p class="prof-lead">${plural(list.length, "items")}</p>
        ${list.length ? `<div class="grid fav-grid">${list.map(card).join("")}</div>`
          : `<div class="empty"><p>${t("favs_empty")}</p><a class="btn btn-primary" href="#catalog">${t("cta_catalog")}</a></div>`}
      </section>`
    };
  }

  function viewShop() {
    const row = (href, title, sub, ic) => `<a class="mrow" href="${href}"><span class="mrow-ic">${ic}</span><span class="mrow-t"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</span><span class="mrow-go" aria-hidden="true">›</span></a>`;
    const cats = CATS.filter(c => WEAR(c) && PRODUCTS.some(p => p.category === c));
    const accCats = ACC.filter(c => PRODUCTS.some(p => p.category === c));
    return {
      title: t("tab_shop"),
      html: `<section class="wrap page">
        <div class="page-head"><h1>${t("tab_shop")}</h1></div>
        <div class="mlist">
          ${row("#catalog", t("nav_catalog"), plural(PRODUCTS.filter(p => p.source === "pont").length, "items"), art("shoes", "#F4F4EF"))}
          ${row("#brands", t("nav_brands"), plural(BRANDS.length, "brcount").replace(/товар\w*|items?/, t("brands_word")), art("accessories", "#BDFF14"))}
        </div>
        <h2 class="h-sm mlist-h">${t("dept_wear")}</h2>
        <div class="mlist">${cats.map(c => row("#catalog-" + c, catName(c), plural(PRODUCTS.filter(p => p.category === c).length, "items"), art(c, CAT_COLORS[c]))).join("")}</div>
        <h2 class="h-sm mlist-h">${t("dept_acc")}</h2>
        <div class="mlist">${row("#catalog-acc", t("dept_acc_all"), plural(PRODUCTS.filter(p => ACC.includes(p.category)).length, "items"), art("accessories", "#BDFF14"))}${accCats.map(c => row("#catalog-" + c, catName(c), plural(PRODUCTS.filter(p => p.category === c).length, "items"), art(c, CAT_COLORS[c]))).join("")}</div>
      </section>`
    };
  }

  const PI = {
    orders: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="m4 7 8 4 8-4M12 11v10"/></svg>`,
    favs: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-9.3-9.2C1.5 7.6 3.6 4.5 6.9 4.5c2 0 3.6 1.1 5.1 3 1.5-1.9 3.1-3 5.1-3 3.3 0 5.4 3.1 4.2 6.3C19.5 15.4 12 20 12 20z"/></svg>`,
    addr: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`,
    settings: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>`,
    support: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/></svg>`,
    truck: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M2 6h11v10H2zM13 9h4.5l3.5 3.5V16h-8z"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>`,
    phone: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>`,
    globe: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/></svg>`,
    ext: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>`,
    go: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`,
    out: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9"/></svg>`
  };

  const apiUrl = path => CFG.apiBase ? CFG.apiBase.replace(/\/$/, "") + path : "";
  let tgCfgPromise = null;
  function telegramConfig() {
    const onDomain = !CFG.siteDomain || location.hostname === CFG.siteDomain;
    if (onDomain && CFG.telegramBotId && /^\d+$/.test(String(CFG.telegramBotId))) return Promise.resolve({ enabled: true, bot_id: String(CFG.telegramBotId), bot_username: CFG.telegramBot });
    if (!CFG.apiBase || !CFG.telegramBot) return Promise.resolve(null);
    if (!tgCfgPromise) tgCfgPromise = fetch(apiUrl("/api/auth/telegram/config")).then(r => r.ok ? r.json() : null).then(c => (c && c.enabled ? c : null)).catch(() => null);
    return tgCfgPromise;
  }
  function telegramLoginUrl(cfg) {
    const back = location.origin + location.pathname;
    return "https://oauth.telegram.org/auth?bot_id=" + encodeURIComponent(cfg.bot_id) + "&origin=" + encodeURIComponent(location.origin) +
      "&request_access=write&return_to=" + encodeURIComponent(back);
  }
  async function finishTelegramLogin(raw) {
    const afterLogin = storage.get("gd_after_login", "") === "checkout" ? "#checkout" : "#account";
    storage.set("gd_after_login", "");
    history.replaceState(null, "", location.pathname + afterLogin);
    let data = null;
    try { data = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, "+").replace(/_/g, "/"))))); } catch (e) { }
    if (!data || !data.id) { toast(t("tg_fail")); onRoute(); return; }
    if (!CFG.apiBase) {
      // no server yet: show the name Telegram returned (the server, when added, verifies the signature)
      storage.set("gd_loggedout", false);
      const old = storage.get("gd_profile", null) || {};
      storage.set("gd_profile", { name: [data.first_name, data.last_name].filter(Boolean).join(" "), phone: old.phone || "", tg: data.username || "", tgId: String(data.id), photo: data.photo_url || "" });
      toast(t("login_done"));
      onRoute();
      return;
    }
    try {
      const r = await fetch(apiUrl("/api/auth/telegram"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (!r.ok) throw new Error(String(r.status));
      const res = await r.json(), u = res.user || {};
      const old = storage.get("gd_profile", null) || {};
      storage.set("gd_profile", { name: [u.first_name, u.last_name].filter(Boolean).join(" "), phone: old.phone || "", tg: u.username || "", tgId: String(u.id), photo: u.photo_url || "", token: res.token });
      toast(t("login_done"));
    } catch (e) { toast(t("tg_fail")); }
    onRoute();
  }

  function getProfile() {
    const pr = storage.get("gd_profile", null);
    const a = state.addrs[0];
    return { name: (pr && pr.name) || (a && a.name) || "", phone: (pr && pr.phone) || (a && a.phone) || "", tg: (pr && pr.tg) || "", photo: (pr && pr.photo) || "" };
  }

  function profTabs(active) {
    return `<nav class="ptabs" aria-label="${t("tab_account")}">
      ${[["orders", "#orders", "nav_orders"], ["favs", "#favorites", "nav_favs"], ["cart", "#cart", "cart"], ["addr", "#addresses", "addr_caps"], ["settings", "#account", "prof_settings"]]
        .map(([k, h, l]) => `<a href="${h}" data-ptab="${k}" class="ptab${k === active ? " is-on" : ""}"${k === active ? ' aria-current="page"' : ""}>${k === "cart" ? ICON.bag.replace(/width="28" height="28"/, 'width="20" height="20"') : PI[k]}<span>${t(l)}</span>${k === "cart" && count() ? `<b class="ptab-n">${count()}</b>` : ""}</a>`).join("")}
    </nav>`;
  }

  // Google sign-in (Google Identity Services). Needs config.googleClientId; works only on the site's own domain.
  let gsiP = null;
  function loadGsi() {
    if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
    if (!gsiP) gsiP = new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = res; sc.onerror = () => { gsiP = null; rej(); }; document.head.appendChild(sc); });
    return gsiP;
  }
  function mountGoogle(el) {
    loadGsi().then(() => {
      if (!el.isConnected) return;
      google.accounts.id.initialize({ client_id: CFG.googleClientId, callback: r => {
        let d = null;
        try { const b = r.credential.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); d = JSON.parse(decodeURIComponent(escape(atob(b)))); } catch (e) {}
        if (!d || !d.sub) { toast(state.lang === "ru" ? "Не удалось войти через Google" : "Google sign-in failed"); return; }
        const old = storage.get("gd_profile", null) || {};
        storage.set("gd_profile", { name: d.name || [d.given_name, d.family_name].filter(Boolean).join(" "), email: d.email || "", photo: d.picture || "", phone: old.phone || "", tg: "", gId: d.sub });
        storage.set("gd_loggedout", false);
        const back = storage.get("gd_after_login", "") === "checkout"; storage.set("gd_after_login", "");
        toast(t("login_done"));
        const ls = $("#loginSheet"); if (ls) { ls.remove(); document.body.classList.remove("noscroll"); }
        if (back) location.hash = "#checkout"; else rerender();
      } });
      const w = Math.min(360, Math.max(220, el.parentElement.clientWidth || 320));
      google.accounts.id.renderButton(el, { theme: "outline", size: "large", shape: "pill", text: "continue_with", width: w, locale: state.lang === "ru" ? "ru" : "en" });
    }).catch(() => { const w = el.closest(".g-wrap"); if (w) w.hidden = true; });
  }

  // Bottom sheet "sign in to checkout" (opens from the cart, no page change)
  function openLoginSheet() {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    let sh = $("#loginSheet");
    if (sh) sh.remove();
    sh = document.createElement("div");
    sh.className = "lsheet"; sh.id = "loginSheet";
    sh.innerHTML = `<div class="lsheet-back" data-ls="close"></div>
      <div class="lsheet-panel" role="dialog" aria-modal="true" aria-labelledby="lsTitle">
        <button type="button" class="lsheet-x" data-ls="close" aria-label="${t("close")}">×</button>
        <span class="plogin-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 8l4 4-4 4M13 12H3"/></svg></span>
        <h2 id="lsTitle">${L("Войдите, чтобы оформить заказ", "Sign in to check out")}</h2>
        <p>${L("Товары из корзины сохранятся. Вход — через Telegram" + (CFG.googleClientId ? " или Google" : "") + ", без пароля.", "Your cart is kept. Sign in with Telegram" + (CFG.googleClientId ? " or Google" : "") + ", no password.")}</p>
        <button type="button" class="tg-btn ls-tg" data-ls="tg"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M21.6 4.2 2.9 11.4c-1.3.5-1.3 1.2-.2 1.6l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.3-1.5ZM9.9 14.9l-.4 4.1-1.6-5 9.9-6.3-7.9 7.2Z"/></svg><span>${t("tg_login")}</span></button>
        ${CFG.googleClientId ? `<div class="g-wrap"><span class="g-or">${L("или", "or")}</span><div id="lsG" class="g-btn"></div></div>` : ""}
      </div>`;
    document.body.appendChild(sh);
    document.body.classList.add("noscroll");
    requestAnimationFrame(() => sh.classList.add("is-open"));
    storage.set("gd_after_login", "checkout");
    const close = () => { sh.classList.remove("is-open"); document.body.classList.remove("noscroll"); setTimeout(() => sh.remove(), 300); };
    sh.addEventListener("click", async e => {
      const b = e.target.closest("[data-ls]"); if (!b) return;
      if (b.dataset.ls === "close") close();
      else if (b.dataset.ls === "tg") {
        if (CFG.siteUrl && /^https:/.test(location.protocol) && !/claude/.test(location.hostname) && location.hostname !== CFG.siteDomain) { location.href = CFG.siteUrl + "#checkout"; return; }
        const cfg = await telegramConfig();
        if (cfg) { location.replace(telegramLoginUrl(cfg)); return; }
        close(); location.hash = "#checkout"; // no Telegram here (preview): name/phone form on the checkout page
      }
    });
    sh.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
    if (CFG.googleClientId) mountGoogle($("#lsG", sh));
  }

  function viewAccount() {
    const pr = getProfile();
    const logged = !!storage.get("gd_profile", null);
    if (!/[\p{L}\p{N}]/u.test(pr.name || "")) pr.name = "";
    const initials = (pr.name || pr.tg || "").trim().split(/\s+/).map(w => w[0] || "").join("").slice(0, 2).toUpperCase();
    const link = (href, ico, label, ext) => `<a class="plink" href="${href}"${ext ? ' target="_blank" rel="noopener"' : ""}><span class="plink-ico">${ico}</span><span class="plink-t">${label}</span><span class="plink-go">${ext ? PI.ext : PI.go}</span></a>`;
    return {
      title: t("prof_title"),
      html: `<section class="wrap page prof">
        <div class="page-head"><h1>${state.lang === "ru" ? "Мой профиль" : "My profile"}</h1></div>
        ${profTabs("settings")}
        <p class="prof-lead">${state.lang === "ru" ? "Ваша личная информация и всё необходимое для покупок в Madison & Co." : "Your personal information and everything you need at Madison & Co."}</p>
        ${logged ? `        <div class="pcard">
          <div class="pcard-top"><h2>${state.lang === "ru" ? "Профиль" : "Profile"}</h2><button type="button" class="pedit" id="profEditBtn">${state.lang === "ru" ? "Редактировать" : "Edit profile"}</button></div>
          <div class="pwho">
            <span class="pav${initials ? " has" : ""}${pr.photo ? " ph" : ""}" aria-hidden="true">${pr.photo ? `<img src="${esc(pr.photo)}" alt="">` : initials ? esc(initials) : ""}</span>
            <span class="pwho-t"><b>${esc(pr.name || (pr.tg ? "@" + pr.tg : t("prof_guest")))}</b><span>${state.lang === "ru" ? "Добро пожаловать в Madison & Co" : "Welcome to Madison & Co"}</span></span>
          </div>
          <dl class="prows" id="profRows">
            <div><dt>${t("f_name")}</dt><dd>${esc(pr.name || "—")}</dd></div>
            ${pr.tg ? `<div><dt>Username</dt><dd>@${esc(pr.tg)}</dd></div>` : ""}
            ${storage.get("gd_profile", {}) && (storage.get("gd_profile", {}) || {}).email ? `<div><dt>Email</dt><dd>${esc(storage.get("gd_profile", {}).email)}</dd></div>` : ""}
            ${pr.phone || !pr.tg ? `<div><dt>${t("f_phone")}</dt><dd>${esc(pr.phone || "—")}</dd></div>` : ""}
          </dl>
          <form class="form pform" id="profForm" hidden novalidate>
            ${field("pName", t("f_name"), `<input id="pName" autocomplete="name" value="${esc(pr.name)}">`)}
            ${field("pPhone", t("f_phone"), `<input id="pPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+998 XX XXX XX XX" value="${esc(pr.phone || "+998 ")}">`)}
            ${field("pTg", t("f_tg"), `<input id="pTg" autocomplete="off" autocapitalize="off" placeholder="@username" value="${esc(pr.tg ? "@" + pr.tg : "")}">`)}
            <div class="pform-btns"><button type="submit" class="btn cb-go">${t("save")}</button><button type="button" class="btn pcancel" id="profCancel">${t("cancel")}</button></div>
          </form>
        </div>` : `<!--plogin--><div class="pcard plogin">
          <span class="plogin-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 8l4 4-4 4M13 12H3"/></svg></span>
          <h2 class="plogin-h">${t("login_h")}</h2>
          <p class="plogin-p">${t("login_p_tg")}</p>
          <button type="button" class="tg-btn" id="loginBtn"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M21.6 4.2 2.9 11.4c-1.3.5-1.3 1.2-.2 1.6l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.3-1.5ZM9.9 14.9l-.4 4.1-1.6-5 9.9-6.3-7.9 7.2Z"/></svg><span>${t("tg_login")}</span></button>
          ${CFG.googleClientId ? `<div class="g-wrap"><span class="g-or">${state.lang === "ru" ? "или" : "or"}</span><div id="gBtn" class="g-btn"></div></div>` : ""}
          <p class="tg-fallback" id="tgFallback" hidden>${t("tg_fallback")}</p>
          ${storage.get("gd_loggedout", false) ? `<div class="pout-note"><b>${state.lang === "ru" ? "Вы вышли из аккаунта на сайте" : "You are signed out"}</b><span>${state.lang === "ru" ? "Telegram помнит этот телефон, поэтому при следующем входе может не спросить номер. Чтобы спросил: в Telegram откройте Настройки → Конфиденциальность → Активные сайты → этот сайт → Отключить." : "Telegram remembers this device, so next time it may not ask for your number. To make it ask: Telegram → Settings → Privacy → Active websites → this site → Disconnect."}</span></div>` : ""}
          <form class="form pform" id="profForm" hidden novalidate>
            ${field("pName", t("f_name"), `<input id="pName" autocomplete="name" value="${esc(pr.name)}">`)}
            ${field("pPhone", t("f_phone"), `<input id="pPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+998 XX XXX XX XX" value="${esc(pr.phone || "+998 ")}">`)}
            ${field("pTg", t("f_tg"), `<input id="pTg" autocomplete="off" autocapitalize="off" placeholder="@username" value="${esc(pr.tg ? "@" + pr.tg : "")}">`)}
            <div class="pform-btns"><button type="submit" class="btn cb-go">${t("login_go")}</button><button type="button" class="btn pcancel" id="profCancel">${t("cancel")}</button></div>
          </form>
          <ul class="plogin-list">
            <li>${PI.orders}<span>${t("login_l1")}</span></li>
            <li>${PI.favs}<span>${t("login_l2")}</span></li>
            <li>${PI.addr}<span>${t("login_l3")}</span></li>
          </ul>
        </div><!--/plogin-->`}
        <div class="profile-ad-slot" aria-label="Место для рекламы"></div>
        <h2 class="prof-h2">${state.lang === "ru" ? "Помощь и информация" : "Help & information"}</h2>
        <div class="plinks">
          ${link(tgUrl(), PI.support, t("prof_support"), true)}
          ${link("#delivery", PI.truck, t("prof_delivery"))}
          ${link("#contacts", PI.phone, t("nav_contacts"))}
          ${link("#home", PI.globe, t("prof_site"))}
          <button type="button" class="plink" data-action="lang"><span class="plink-ico">${PI.globe}</span><span class="plink-t">${t("acct_lang")}: ${state.lang === "ru" ? "Русский" : "English"}</span><span class="plink-go">⇄</span></button>
        </div>
        ${logged ? `<button type="button" class="pout" id="profOut">${PI.out}<span>${t("prof_out")}</span></button>
        <div class="pout-ask" id="profOutAsk" hidden>
          <p>${t("prof_out_q")}</p>
          <div class="pform-btns"><button type="button" class="btn pout-yes" id="profOutYes">${t("prof_out_yes")}</button><button type="button" class="btn pcancel" id="profOutNo">${t("cancel")}</button></div>
        </div>` : ""}
      </section>`,
      mount(root) {
        const form = $("#profForm", root), rows = $("#profRows", root), btn = $("#profEditBtn", root) || $("#loginBtn", root);
        const extra = root.querySelector(".plogin-list");
        if (CFG.googleClientId && $("#gBtn", root)) mountGoogle($("#gBtn", root));
        const toggle = on => { form.hidden = !on; if (rows) rows.hidden = on; btn.hidden = on; if (extra) extra.hidden = on; if (on) $("#pName").focus(); };
        btn.addEventListener("click", async () => {
          if (btn.id === "loginBtn" && CFG.siteUrl && /^https:/.test(location.protocol) && !/claude/.test(location.hostname) && location.hostname !== CFG.siteDomain) {
            // Telegram login only works on the main address (the bot is bound to it): open it there.
            location.href = CFG.siteUrl + "#account"; return;
          }
          if (btn.id === "loginBtn") {
            const cfg = await telegramConfig();
            if (cfg) { location.replace(telegramLoginUrl(cfg)); return; }
            const fb = $("#tgFallback", root); if (fb) fb.hidden = false;
          }
          toggle(true);
        });
        $("#profCancel", root).addEventListener("click", () => { toggle(false); const fb = $("#tgFallback", root); if (fb) fb.hidden = true; });
        form.addEventListener("submit", e => {
          e.preventDefault();
          const name = $("#pName").value.trim(), phone = $("#pPhone").value.trim();
          const tg = ($("#pTg") ? $("#pTg").value : "").trim().replace(/^@+/, "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 32);
          const dg = phone.replace(/\D/g, "");
          let bad = false;
          [["pName", !name, t("err_name")], ["pPhone", !/^998\d{9}$/.test(dg) && !/^\d{9}$/.test(dg), t("err_phone")]].forEach(([id, isBad, msg]) => {
            const inp = $("#" + id), er = $("#" + id + "Err");
            if (isBad) { inp.setAttribute("aria-invalid", "true"); er.textContent = msg; er.hidden = false; bad = bad || true; }
            else { inp.removeAttribute("aria-invalid"); er.hidden = true; }
          });
          if (bad) return;
          storage.set("gd_profile", { name, phone, tg });
          rerender();
          toast(t(logged ? "prof_saved" : "login_done"));
        });
        const outBtn = $("#profOut", root);
        if (outBtn) outBtn.addEventListener("click", () => { outBtn.hidden = true; $("#profOutAsk").hidden = false; $("#profOutYes").focus(); });
        if (outBtn) $("#profOutNo", root).addEventListener("click", () => { $("#profOutAsk").hidden = true; outBtn.hidden = false; outBtn.focus(); });
        if (outBtn) $("#profOutYes", root).addEventListener("click", () => {
          try { ["gd_profile", "gd_addrs"].forEach(k => localStorage.removeItem(k)); } catch (e) { }
          storage.set("gd_loggedout", true);
          state.addrs = []; state.addrSel = -1;
          rerender();
          toast(t("prof_out_done"));
        });
      }
    };
  }

  function goAddrForm(i, back, type) {
    state.addrBack = back || "addresses"; state.addrType = type || null;
    location.hash = i >= 0 ? "#addr-edit-" + i : "#addr-new";
  }
  function viewAddrForm(i) {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    const a = state.addrs[i];
    if (i >= 0 && !a) return viewAddresses();
    const back = state.addrBack || "addresses";
    const p = getProfile();
    const base = a || { type: state.addrType === "pickup" ? "pickup" : "courier", name: p.name || "", phone: p.phone || "" };
    const backLbl = back === "checkout" ? L("Оформление заказа", "Checkout") : L("Адреса", "Addresses");
    return {
      title: t(a ? "addr_edit" : "addr_new"),
      html: `<section class="wrap page af-page">
        <a class="back-link af-back" href="#${back}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>${backLbl}</a>
        <h1 class="af-h">${t(a ? "addr_edit" : "addr_new")}</h1>
        <div class="ap-formbox af-pagebox" id="afPageBox">${addrFormHtml(base)}</div>
      </section>`,
      mount(root) {
        const box = $("#afPageBox", root);
        box.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") e.preventDefault(); });
        mountAddrForm(box, base, v => {
          if (i >= 0) state.addrs[i] = v; else { state.addrs.push(v); state.addrSel = state.addrs.length - 1; }
          storage.set("gd_addrs", state.addrs);
          if (back === "checkout") state.draft = Object.assign({}, state.draft || {}, { delivery: v.type });
          toast(L("Адрес сохранён", "Address saved"));
          location.hash = "#" + back;
        }, () => { location.hash = "#" + back; });
      }
    };
  }

  function viewAddresses() {
    const L = (r, e) => (state.lang === "ru" ? r : e);
    const PIN = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#111" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.6"/></svg>`;
    const listHtml = () => state.addrs.length ? state.addrs.map((a, i) => `<div class="ap-card">
        <span class="ap-ico">${a.type === "pickup" ? AF_ICO.pickup : AF_ICO.courier}</span>
        <span class="ap-txt"><b>${esc(a.label || (a.type === "pickup" ? L("Самовывоз", "Pickup") : L("Курьер до двери", "Courier to the door")))}</b>
          <span>${esc(addrLine(a))}</span><small>${esc(a.name)} · ${esc(a.phone)}</small></span>
        <span class="ap-acts"><button type="button" class="ap-act" data-ap="edit" data-i="${i}">${t("edit")}</button><button type="button" class="ap-act ap-del" data-ap="del" data-i="${i}" aria-label="${t("remove")}">×</button></span>
      </div>`).join("")
      : `<div class="ap-empty"><span class="ap-pin">${PIN}</span><b>${L("Нет сохранённых адресов", "No saved addresses")}</b>
          <p>${L("Добавьте адрес доставки — курьер до двери или самовывоз. Он подставится при оформлении заказа.", "Add a delivery address — courier or pickup. It will be filled in at checkout.")}</p></div>`;
    return {
      title: t("addr_caps"),
      html: `<section class="wrap page prof">
        <div class="page-head"><h1>${t("addr_caps")}</h1></div>
        ${profTabs("addr")}
        <p class="ap-lead">${L("Курьер до двери или самовывоз — сохраните один раз.", "Courier to the door or pickup — save it once.")}</p>
        <div id="apList">${listHtml()}</div>
        <div id="apForm" class="ap-formbox" hidden></div>
        <button type="button" class="ap-add" id="apAdd"><span aria-hidden="true">+</span> ${t("addr_add")}</button>
      </section>`,
      mount(root) {
        const list = $("#apList", root), formBox = $("#apForm", root), addBtn = $("#apAdd", root);
        const close = () => { formBox.hidden = true; formBox.innerHTML = ""; addBtn.hidden = false; list.hidden = false; };
        const open = i => {
          const a = state.addrs[i];
          formBox.innerHTML = addrFormHtml(a); formBox.hidden = false; addBtn.hidden = true; list.hidden = true;
          mountAddrForm(formBox, a, v => {
            if (i >= 0) state.addrs[i] = v; else { state.addrs.push(v); state.addrSel = state.addrs.length - 1; }
            storage.set("gd_addrs", state.addrs); list.innerHTML = listHtml(); close();
            toast(L("Адрес сохранён", "Address saved"));
          }, close);
          formBox.scrollIntoView({ block: "start", behavior: "smooth" });
        };
        addBtn.addEventListener("click", () => goAddrForm(-1, "addresses"));
        list.addEventListener("click", e => {
          const b = e.target.closest("[data-ap]"); if (!b) return;
          const i = Number(b.dataset.i);
          if (b.dataset.ap === "edit") goAddrForm(i, "addresses");
          else { state.addrs.splice(i, 1); state.addrSel = state.addrs.length ? 0 : -1; storage.set("gd_addrs", state.addrs); list.innerHTML = listHtml(); }
        });
      }
    };
  }

  function viewOrders() {
    return {
      title: t("orders_title"),
      html: `<section class="wrap page">
        <div class="page-head"><h1>${t("nav_orders")}</h1></div>
        ${profTabs("orders")}
        <p class="prof-lead">${t("orders_demo")}</p>
        ${ORDERS.length ? `<div class="olist">${ORDERS.map(o => `<a class="ocard${["awaiting_payment","sent","paid","packing","in_transit"].includes(o.status) ? " is-checking" : ""}" href="#order-${esc(o.id)}">
            <span class="ocard-top"><b class="mono">${esc(o.id)}</b><span class="muted small">${fmtDate(o.createdAt)} · ${t("type_" + o.type)}</span></span>
            <span class="ocard-items">${esc(o.lines.map(l => l.title).join(", "))}</span>
            <span class="ocard-bottom">${pill(o)}<b>${o.total ? money(o.total) : (o.estimate ? t("est_short", { sum: money(o.estimate) }) : "—")}</b></span>
          </a>`).join("")}</div>`
          : `<div class="empty"><p>${t("orders_empty")}</p><a class="btn btn-primary" href="#catalog">${t("cta_catalog")}</a></div>`}
      </section>`
    };
  }

  function viewOrder(id) {
    const o = orderById(id);
    if (!o) return viewNotFound();
    let action = "";
    // Telegram is only for support now: a small help block instead of "send the order to the manager"
    const tgStep = `<div class="panel ord-help">
        <span class="ord-help-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#111" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.6"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.6"/></svg></span>
        <div><b>${t("help_h")}</b><p>${t("ord_help_p")}</p></div>
        <a class="dlv-help-btn ord-help-btn" href="${esc(tgUrl(t("ord_help_msg", { id: o.id })))}" target="_blank" rel="noopener">${t("help_btn")}</a>
      </div>`;
    const realPay = o.payLinks && Object.keys(o.payLinks).length;
    if (o.status === "awaiting_payment" && realPay) {
      action = `<div class="panel">
        <h2>${t("pay_real_title")}</h2>
        ${o.payLinks.payme ? `<a class="btn btn-primary btn-block" href="${esc(o.payLinks.payme)}" target="_blank" rel="noopener">${t("pay_with", { m: "Payme" })} · ${money(o.total)}</a>` : ""}
        ${o.payLinks.click ? `<a class="btn btn-primary btn-block" href="${esc(o.payLinks.click)}" target="_blank" rel="noopener">${t("pay_with", { m: "Click" })} · ${money(o.total)}</a>` : ""}
        <p class="muted small">${t("pay_real_note")}</p>
      </div>`;
    } else if (o.status === "review") {
      action = `<div class="panel"><p>${t("price_wait")}</p>${o.estimate ? `<p class="muted">${t("est_short", { sum: money(o.estimate) })}</p>` : ""}</div>`;
    } else if (o.status === "delivered") {
      action = o.review
        ? `<div class="panel"><h2>${t("your_review")}</h2><p class="stars-show" aria-label="${o.review.stars}/5">${"★".repeat(o.review.stars)}${"☆".repeat(5 - o.review.stars)}</p>${o.review.text ? `<p>${esc(o.review.text)}</p>` : ""}</div>`
        : `<form class="panel form" id="reviewForm">
            <h2>${t("review_title")}</h2>
            <fieldset class="stars"><legend>${t("review_stars")}</legend>
              ${[5, 4, 3, 2, 1].map(n => `<input type="radio" id="star${n}" name="stars" value="${n}" ${n === 5 ? "checked" : ""}><label for="star${n}" aria-label="${n}">★</label>`).join("")}
            </fieldset>
            ${field("rvText", t("review_text"), `<textarea id="rvText" name="text" placeholder="${t("review_ph")}"></textarea>`)}
            <button class="btn btn-primary" type="submit">${t("review_send")}</button>
          </form>`;
    }
    const c = o.customer || {};
    const who = [c.name, c.phone, c.contact, c.city, c.address].filter(Boolean).map(esc).join(" · ");
    const shot = o.link && o.link.shot ? `<div class="panel"><h2>${t("f_shot")}</h2>${photosHtml([o.link.shot])}</div>` : "";
    const html = `<section class="wrap page ord-page">
      <a class="back" href="#orders">← ${t("orders_title")}</a>
      <div class="page-head"><h1>${t("order_n", { id: esc(o.id) })}</h1><p>${pill(o)} <span class="muted small">${fmtDate(o.createdAt)} · ${t("type_" + o.type)}</span></p></div>
      <div class="cart-grid">
        <div>
          ${["paid", "packing", "in_transit", "delivered"].includes(o.status) ? `<div class="pay-ok" data-oid="${esc(o.id)}"><span class="pay-ok-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 12.5 4 4L18 8.5"/></svg></span><div><b>${t("pay_ok_h")}</b><span>${t("pay_ok_p")}</span></div></div>` : ""}
          <h2 class="h-sm">${t("order_track")}</h2>
          ${timelineHtml(o)}
        </div>
        <aside class="ord-side">
          ${isOwner() && NEXT[o.status] ? `<div class="owner-box"><span>Только вы это видите (владелец)</span><button type="button" class="owner-paid" data-action="owner-paid" data-id="${esc(o.id)}">${{ awaiting_payment: "✓ Деньги пришли — подтвердить оплату", sent: "✓ Деньги пришли — подтвердить оплату", paid: "→ Начали собирать заказ", packing: "→ Отправили, заказ в пути", in_transit: "✓ Заказ доставлен" }[o.status]}</button><button type="button" class="owner-demo" data-action="owner-demo" data-id="${esc(o.id)}">${demoRuns[o.id] ? "■ Остановить демо" : "▶ Демо: сами по 30 секунд (только у вас)"}</button></div>` : ""}
          ${tgStep}
          ${action}
          <div class="summary${["paid", "packing", "in_transit", "delivered"].includes(o.status) ? " summary-paid" : ""}">
            <span class="eyebrow">${t("order_items")}</span>
            ${orderLinesHtml(o)}
            ${["paid", "packing", "in_transit", "delivered"].includes(o.status)
              ? `<div class="sum-row sum-total sum-paid"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/></svg>${t("order_paid")}</span><span>${o.total ? money(o.total) : "—"}</span></div>`
              : ["awaiting_payment", "sent"].includes(o.status)
              ? `<div class="sum-row sum-total sum-check"><span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.2 2"/></svg>${t("st_awaiting_payment")}</span><span>${o.total ? money(o.total) : "—"}</span></div><p class="sum-check-note" data-since="${(o.history[o.history.length-1]||{}).at||Date.now()}">${state.lang === "ru" ? "Как только оплата подтвердится, здесь появится «Оплачено»" : "Once payment is confirmed, this will show “Paid”"}</p>`
              : `<div class="sum-row sum-total"><span>${t("order_total")}</span><span>${o.total ? money(o.total) : "—"}</span></div>`}
            ${who ? `<p class="small muted">${t("order_customer")}: ${who}</p>` : ""}
          </div>
          ${shot}
          ${o.text && !tgStep ? `<details class="panel"><summary>${t("order_send")}</summary>${sendPanel(o.text, t("order_word") + " " + o.id)}</details>` : ""}
        </aside>
      </div>
    </section>`;
    return {
      html,
      title: o.id,
      mount(root) {
        const form = $("#reviewForm", root);
        if (!form) return;
        form.addEventListener("submit", e => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(form));
          o.review = { stars: Math.max(1, Math.min(5, Number(d.stars) || 5)), text: String(d.text || "").trim(), at: Date.now() };
          saveOrders();
          toast(t("review_thanks"));
          rerender();
        });
      }
    };
  }

  function adminCard(o, role) {
    const c = o.customer || {};
    const canAct = ROLE_TASKS[role].includes(o.status);
    const note = `<input class="adm-note" id="note-${esc(o.id)}" placeholder="${t("adm_note_ph")}" autocomplete="off">`;
    let acts = "";
    if (canAct) {
      if (o.status === "review") {
        acts = `<label class="small" for="price-${esc(o.id)}">${t("adm_price")}</label>
          <input id="price-${esc(o.id)}" inputmode="numeric" value="${o.estimate || ""}" autocomplete="off">
          ${note}
          <div class="row"><button class="btn btn-primary" type="button" data-action="adm-price" data-id="${esc(o.id)}">${t("adm_send_price")}</button>
          <button class="btn btn-ghost" type="button" data-action="adm-cancel" data-id="${esc(o.id)}">${t("adm_reject")}</button></div>`;
      } else {
        const extra = o.status === "packing"
          ? `<label class="small" for="ph-${esc(o.id)}">${t("adm_photos_opt")}</label>
             <input type="file" id="ph-${esc(o.id)}" accept="image/*" multiple data-oid="${esc(o.id)}">
             <span class="small muted" id="phc-${esc(o.id)}">${pendingPhotos[o.id] ? t("photos_n", { n: pendingPhotos[o.id].length }) : ""}</span>
             ${photosHtml(pendingPhotos[o.id])}
             <label class="small" for="cr-${esc(o.id)}">${t("adm_courier_svc")}</label>
             <select id="cr-${esc(o.id)}">${COURIERS.map(x => `<option value="${esc(x)}">${esc(courierName(x))}</option>`).join("")}</select>`
          : "";
        acts = `${extra}${note}<div class="row">
          <button class="btn btn-primary" type="button" data-action="adm-next" data-id="${esc(o.id)}">${t(NEXT_LABEL[o.status])}</button>
          ${(o.status === "awaiting_payment" || o.status === "sent") ? `<button class="btn btn-ghost" type="button" data-action="adm-cancel" data-id="${esc(o.id)}">${t("adm_cancel_order")}</button>` : ""}
          ${o.status === "paid" ? `<button class="btn btn-ghost" type="button" data-action="adm-refund" data-id="${esc(o.id)}">${t("adm_refund")}</button>` : ""}
        </div>`;
      }
    }
    const link = o.link || null;
    const allPhotos = o.history.reduce((a, h) => a.concat(h.photos || []), []);
    return `<article class="acard${canAct ? " is-task" : ""}">
      <header class="acard-head"><a class="mono" href="#order-${esc(o.id)}"><b>${esc(o.id)}</b></a>${pill(o)}<span class="small muted">${t("type_" + o.type)} · ${fmtDate(o.createdAt)}</span></header>
      ${orderLinesHtml(o)}
      ${link ? `<dl class="facts">
        ${link.url ? `<dt>${t("adm_link")}</dt><dd class="wrap-any">${esc(link.url)}</dd>` : ""}
        ${link.color ? `<dt>${t("f_color")}</dt><dd>${esc(link.color)}</dd>` : ""}
        ${link.cat ? `<dt>${t("f_cat")}</dt><dd>${catName(link.cat)}</dd>` : ""}
        ${link.cny ? `<dt>${t("f_cny")}</dt><dd>¥${esc(link.cny)}</dd>` : ""}
        ${o.estimate ? `<dt>${t("adm_estimate")}</dt><dd>${money(o.estimate)}</dd>` : ""}
      </dl>${link.shot ? photosHtml([link.shot]) : ""}` : ""}
      <p class="small muted">${[c.name, c.phone, c.contact, c.city, c.address, c.pinfl && (t("f_pinfl") + " " + c.pinfl)].filter(Boolean).map(esc).join(" · ")}</p>
      ${o.total ? `<p class="small"><b>${t("order_total")}: ${money(o.total)}</b>${o.payMethod ? ` · ${esc(o.payMethod)}` : ""}</p>` : ""}
      ${!canAct && allPhotos.length ? photosHtml(allPhotos) : ""}
      ${acts ? `<div class="acard-acts">${acts}</div>` : ""}
    </article>`;
  }

  function ownerAllowed() {
    const pr = storage.get("gd_profile", null) || {};
    const emails = (CFG.adminEmails || []).map(x => String(x).trim().toLowerCase());
    const telegram = (CFG.ownerTelegram || []).map(x => String(x).replace(/^@/, "").toLowerCase());
    return !!((pr.email && emails.includes(pr.email.trim().toLowerCase())) ||
      (pr.tg && telegram.includes(pr.tg.toLowerCase())) ||
      (pr.tgId && telegram.includes(String(pr.tgId))));
  }
  const demoRuns = {};
  function isOwner() { return ownerAllowed(); }
  function viewAdmin() {
    const orders = Array.isArray(ORDERS) ? ORDERS : [];
    const paid = orders.filter(o => ["paid", "processing", "shipped", "delivered", "completed"].includes(String(o.status || "").toLowerCase()));
    const revenue = paid.reduce((n, o) => n + (Number(o.total) || 0), 0);
    const pending = orders.filter(o => !["cancelled", "canceled", "delivered", "completed"].includes(String(o.status || "").toLowerCase())).length;
    const categories = [...new Set((PRODUCTS || []).map(p => p.category).filter(Boolean))].length;
    const tile = (label, value, note, href, icon) => `<a class="adm-tile" href="${href}"><span class="adm-tile-icon">${icon}</span><span class="adm-tile-label">${label}</span><strong>${value}</strong><small>${note}</small></a>`;
    return {
      title: "Панель администрации",
      html: `<section class="wrap page admin-dashboard">
        <div class="admin-hero"><div><span class="admin-eyebrow">Madison & Co · CONTROL CENTER</span><h1>Панель администрации</h1><p>Управление магазином и обзор показателей</p></div><span class="admin-secure">OWNER ACCESS</span></div>
        <div class="admin-section-head"><h2>Обзор магазина</h2><span>Текущие данные</span></div>
        <div class="adm-metrics">
          <article class="adm-metric"><span>Заказы</span><strong>${orders.length}</strong><small>Всего заказов</small></article>
          <article class="adm-metric"><span>Продажи</span><strong>${money(revenue)}</strong><small>По заказам с подтверждённой оплатой</small></article>
          <article class="adm-metric"><span>В работе</span><strong>${pending}</strong><small>Активные заказы</small></article>
          <article class="adm-metric"><span>Каталог</span><strong>${(PRODUCTS || []).length}</strong><small>${categories} категорий</small></article>
        </div>
        <div class="admin-section-head"><h2>Управление</h2><span>Разделы</span></div>
        <div class="adm-modules">
          ${tile("Продажи", "Отчёты и выручка", "Анализ заказов и дохода", "#admin-orders", "↗")}
          ${tile("Заказы", "Управление", "Статусы и обработка заказов", "#admin-orders", "▤")}
          ${tile("Товары", "Каталог", "Товары, бренды и цены", "#catalog", "◇")}
          ${tile("Склад", "Остатки", "Размеры и наличие", "#admin-orders", "▦")}
          ${tile("Аналитика", "Показатели", "Продажи и популярные товары", "#admin-orders", "⌁")}
          ${tile("Трейдинг", "Финансовый раздел", "Учёт операций и движения средств", "#admin-trading", "⇄")}
        </div>
        <div class="admin-quick"><a class="btn btn-outline" href="#admin-orders">Открыть управление заказами</a><a class="btn btn-ghost" href="#admin-import">Импорт каталога</a></div>
        <p class="admin-footnote">Показатели рассчитаны по данным, доступным магазину. Финансовый учёт уточняется после подключения серверного источника.</p>
      </section>`
    };
  }
  function viewAdminOrders() {
    const role = ROLES.includes(state.role) ? state.role : "manager";
    const tasks = ORDERS.filter(o => ROLE_TASKS[role].includes(o.status));
    const list = state.adminAll ? ORDERS : tasks;
    const count = r => ORDERS.filter(o => ROLE_TASKS[r].includes(o.status)).length;
    const html = `<section class="wrap page">
        <div class="page-head"><a class="back" href="#admin">← Панель администрации</a><h1>Управление заказами</h1><p class="muted prose">${t("adm_note")}</p></div>
      <a class="btn btn-outline pz-link" href="#admin-import">⇪ ${state.lang === "ru" ? "Импорт товаров с Poizon" : "Import products from Poizon"}</a>
      <div class="seg adm-roles" role="group" aria-label="${t("adm_roles")}">
        ${ROLES.map(r => `<button type="button" data-action="adm-role" data-r="${r}" aria-pressed="${r === role}">${t("role_" + r)}${count(r) ? ` <span class="badge">${count(r)}</span>` : ""}</button>`).join("")}
      </div>
      <div class="chips adm-view">
        <button type="button" class="chip" data-action="adm-all" data-v="0" aria-pressed="${!state.adminAll}">${t("adm_tasks", { n: tasks.length })}</button>
        <button type="button" class="chip" data-action="adm-all" data-v="1" aria-pressed="${!!state.adminAll}">${t("adm_all", { n: ORDERS.length })}</button>
      </div>
      <div class="alist">${list.length ? list.map(o => adminCard(o, role)).join("") : `<div class="empty"><p>${t("adm_empty")}</p></div>`}</div>
      ${ORDERS.length ? `<button class="btn btn-ghost" type="button" data-action="adm-clear">${t("adm_clear")}</button>` : ""}
    </section>`;
    return {
      html,
      title: t("adm_title"),
      mount(root) {
        root.addEventListener("change", async e => {
          const input = e.target;
          if (!(input instanceof HTMLInputElement) || input.type !== "file" || !input.dataset.oid) return;
          const files = Array.from(input.files || []).slice(0, 6);
          try {
            pendingPhotos[input.dataset.oid] = await Promise.all(files.map(f => readPhoto(f, 900)));
          } catch (err) { pendingPhotos[input.dataset.oid] = []; }
          rerender();
        });
      }
    };
  }


    function viewAdminTrading() {
    return { title: "Трейдинг", html: `<section class="wrap page admin-dashboard"><div class="page-head"><a class="back" href="#admin">← Панель администрации</a><h1>Трейдинг</h1><p class="muted prose">Раздел подготовлен для учёта финансовых операций.</p></div><div class="adm-trading-empty"><span>⇄</span><h2>Финансовый учёт</h2><p>Здесь будут отображаться операции, поступления, расходы и баланс после подключения защищённого финансового источника.</p></div></section>` };
  }

  // ===== Admin: Poizon import with visible brand filtering =====
  function viewAdminImport() {
    try { localStorage.setItem("gd_owner", "1"); } catch (e) {}
    const PZ = window.GDPoizon;
    const saved = PZ && PZ.loadSaved();
    const myBrands = (window.GD_BRANDS || []).length;
    const fmt = n => Number(n || 0).toLocaleString("ru-RU");
    const html = `<section class="wrap page pz">
      <a class="back" href="#admin">← ${t("adm_title")}</a>
      <div class="page-head"><h1>Импорт товаров с Poizon</h1>
        <p class="muted prose">Загрузите JSON-выгрузку из официального источника Poizon (API партнёра, фид или ваш экспорт). Импортируются только товары брендов, которые уже есть в магазине (${fmt(myBrands)}), остальные пропускаются. Для каждого товара берутся все фото, модель, артикул и актуальная цена.</p></div>
      <div class="pz-box pp-test"><b>Poparce API</b><span class="muted small" id="ppStat">${window.GDPoparce && GDPoparce.on ? "Токен указан в config.js" : "Токен не указан (config.js → poparce.token)"}</span><button type="button" class="btn btn-outline" id="ppTest">Проверить подключение</button><button type="button" class="btn btn-ghost" id="ppClear">Очистить кеш фото</button>
        <div class="pp-bulk"><b>Загрузить с Poizon фото, размеры и цены</b><span class="muted small">Тратит 2 запроса на товар (поиск + карточка). Сначала самые популярные. Уже загруженные пропускаются.</span>
          <label>Раздел <select id="ppCat"><option value="pont">Новые товары (pont.uz)</option><option value="shoes">Обувь</option><option value="wear">Одежда</option><option value="acc">Аксессуары</option><option value="all">Всё</option></select></label>
          <label>Сколько товаров <input id="ppN" type="number" min="1" max="5000" value="200"></label>
          <button type="button" class="btn btn-primary" id="ppRun">Загрузить</button><span class="muted small" id="ppProg"></span>
          <button type="button" class="btn btn-outline" id="ppSave" hidden>Скачать data/poparce-cache.js</button>
          <button type="button" class="btn btn-ghost" id="ppRecover">Восстановить из памяти браузера (0 запросов)</button></div>
        <div class="pp-bulk"><b>Импорт каталога с Poizon по брендам (настоящие товары)</b><span class="muted small">1 запрос = до 100 товаров одного бренда в одной категории: фото, название, артикул. Точная цена и размеры подгружаются, когда покупатель откроет товар.</span>
          <label>Брендов (самые популярные) <input id="pcB" type="number" min="1" max="1196" value="25"></label>
          <label>Сколько товаров добавить <input id="pcN" type="number" min="1" max="20000" value="500"></label>
          <label><input type="checkbox" class="pcC" value="shoes" checked> Обувь</label><label><input type="checkbox" class="pcC" value="hoodies" checked> Худи</label>
          <label><input type="checkbox" class="pcC" value="tshirts" checked> Футболки</label><label><input type="checkbox" class="pcC" value="pants" checked> Штаны</label>
          <label><input type="checkbox" class="pcC" value="jackets"> Куртки</label><label><input type="checkbox" class="pcC" value="shorts"> Шорты</label>
          <label><input type="checkbox" class="pcC" value="bags"> Сумки</label><label><input type="checkbox" class="pcC" value="caps"> Кепки</label>
          <button type="button" class="btn btn-primary" id="pcRun">Импортировать</button><span class="muted small" id="pcProg"></span>
          <button type="button" class="btn btn-outline" id="pcSave" hidden>Скачать data/poizon-catalog.js</button></div></div>
      <div class="pz-box">
        <label class="pz-drop" id="pzDrop"><input type="file" id="pzFile" accept=".json,application/json" hidden>
          <b>Выбрать JSON-файл</b><span>или перетащите его сюда</span></label>
        <div class="pz-row"><input id="pzUrl" type="url" placeholder="или ссылка на JSON (API с разрешённым доступом)"><button type="button" class="btn btn-ghost" id="pzLoadUrl">Загрузить</button></div>
        <label class="pz-chk"><input type="checkbox" id="pzFen"> Цены в фэнях (делить на 100)</label>
      </div>
      <div class="pz-prog" id="pzProg" hidden><div class="pz-bar"><i id="pzBarFill"></i></div><span id="pzProgT"></span></div>
      <div id="pzOut">${saved && saved.items && saved.items.length ? `<p class="muted">Последний импорт: ${new Date(saved.importedAt).toLocaleString("ru-RU")} · ${esc(saved.source || "")} · ${fmt(saved.items.length)} товаров (видны только на этом устройстве, пока файл не опубликован).</p>` : ""}</div>
    </section>`;
    return {
      html, title: "Импорт с Poizon",
      mount(root) {
        $("#ppTest", root).addEventListener("click", async () => {
          const st = $("#ppStat", root); st.textContent = "Проверяем…";
          try { const r = await GDPoparce.test(); const l = (r && (r.productList || r.list)) || [];
            st.innerHTML = l.length ? `✅ Работает: найдено ${esc(String(r.total || l.length))} · пример: ${esc(l[0].title || "")}` : "⚠️ Ответ пришёл, но товаров нет: " + esc(JSON.stringify(r).slice(0, 200)); }
          catch (e) { st.textContent = "❌ " + (GDPoparce.status() || e.message); }
        });
        $("#ppClear", root).addEventListener("click", () => { GDPoparce.clearCache(); toast("Кеш очищен"); });
        let ppData = Object.assign({}, window.GD_PP || {});
        $("#ppRun", root).addEventListener("click", async () => {
          const btn = $("#ppRun", root), prog = $("#ppProg", root), n = Math.max(1, Math.min(5000, +$("#ppN", root).value || 200)), cat = $("#ppCat", root).value;
          const pool = PRODUCTS.filter(p => (cat === "all" || (cat === "pont" ? p.source === "pont.uz" : DEPT(p) === cat)) && !ppData[p.id]);
          const list = cat === "pont" ? pool.slice(0, n) : popularPick(pool, n);
          btn.disabled = true; let ok = 0, miss = 0, used = 0;
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            prog.textContent = `${i + 1} / ${list.length} · найдено ${ok} · не найдено ${miss} · запросов ≈ ${used}`;
            try {
              const d = await GDPoparce.full(p); used += d ? 2 : 1;
              if (d && ((d.images || []).length || (d.sizes || []).length)) { ppData[p.id] = { spuId: d.spuId, article: d.article, images: d.images.slice(0, 8), sizes: d.sizes, sizeCny: d.sizeCny, soldOut: d.soldOut, minCny: d.minCny, at: new Date().toISOString().slice(0, 10) }; ok++; }
              else miss++;
            } catch (e) {
              // network / auth / limit problems stop the run; a single odd product is just skipped
              if (GDPoparce.status() || /^HTTP (4|5)/.test(String(e.message || ""))) { prog.textContent = "Остановлено (возможно, закончились запросы): " + (GDPoparce.status() || e.message) + ` · сохранено ${Object.keys(ppData).length}`; break; }
              miss++; used += 1;
            }
          }
          btn.disabled = false;
          prog.textContent += ` — готово. Всего сохранено: ${Object.keys(ppData).length}`;
          $("#ppSave", root).hidden = !Object.keys(ppData).length;
          if (Object.keys(ppData).length) $("#ppSave", root).click();   // download right away
        });
        // --- catalog import by brand × category (search only) ---
        const CAT_ZH = { shoes: "鞋", hoodies: "卫衣", tshirts: "短袖T恤", pants: "长裤", jackets: "外套", shorts: "短裤", bags: "包", caps: "帽子" };
        const normB = x => String(x || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
        let pcItems = (window.GD_PZCAT || []).slice();
        const cleanTitle = (t, brand) => {
          let x = String(t || "").replace(/【[^】]*】|\[[^\]]*\]|（[^）]*）|\([^)]*\)/g, " ").replace(/[\u3000-\u9fff\uff00-\uffef]+/g, " ").replace(/\s+/g, " ").trim();
          x = x.replace(new RegExp("^" + brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\s*", "i"), "").trim();
          return (x.match(/[A-Za-z]/g) || []).length >= 3 ? x.slice(0, 80) : "";
        };
        $("#pcRun", root).addEventListener("click", async () => {
          const btn = $("#pcRun", root), prog = $("#pcProg", root);
          const cats = $$(".pcC:checked", root).map(x => x.value);
          const nb = Math.max(1, Math.min(1196, +$("#pcB", root).value || 30));
          const rk = n => { const i = BRAND_RANK.indexOf(n); return i < 0 ? 9999 : i; };
          const brands = BRANDS.slice().sort((a, b) => rk(a.name) - rk(b.name) || (b.popular - a.popular) || (b.count - a.count)).slice(0, nb).map(b => b.name);
          const seen = new Set(pcItems.map(x => x.spuId));
          // interleave: every brand first gets one category, then the next round — mixed brands and categories early
          const jobs = []; for (let r = 0; r < cats.length; r++) brands.forEach((b, bi) => jobs.push([b, cats[(bi + r) % cats.length]]));
          const target = Math.max(1, +$("#pcN", root).value || 500);
          const perQuery = Math.max(25, Math.min(100, Math.ceil(target / Math.max(1, jobs.length)))); // ~25 per query → few requests
          btn.disabled = true; let added = 0, used = 0;
          for (let i = 0; i < jobs.length && added < target; i++) {
            const [brand, cat] = jobs[i];
            prog.textContent = `${i + 1} / ${jobs.length} · ${brand} · ${catName(cat)} · добавлено ${added} · запросов ${used}`;
            try {
              const res = await GDPoparce.search(brand + " " + CAT_ZH[cat], 100); used++;
              const list = [].concat((res && (res.productList || res.list)) || []).filter(Boolean);
              const bn = normB(brand);
              let took = 0;
              list.forEach(x => {
                if (added >= target || took >= perQuery) return;
                const sid = x.spuId || x.productId; if (!sid || seen.has(sid)) return;
                const xb = normB(x.brandName); if (!xb || !(xb.includes(bn) || bn.includes(xb))) return;
                const title = String(x.title || "");
                if (/定制|custom|改色|手绘|涂鸦|童|婴|kids/i.test(title)) return;
                const imgs = [].concat(x.images || []).filter(u => typeof u === "string" && /^https?:/.test(u));
                if (!imgs.length && x.logoUrl) imgs.push(x.logoUrl);
                const name = cleanTitle(title, brand); if (!imgs.length || !name) return;
                const fen = +(x.price || x.minSalePrice || 0);
                seen.add(sid);
                took++;
                pcItems.push({ id: "pz" + sid, spuId: sid, brand, name, category: cat, article: x.articleNumber && /[A-Za-z0-9]/.test(x.articleNumber) ? x.articleNumber : "", images: imgs.slice(0, 4), dewuCny: fen > 0 ? Math.round(fen / 100) : 0 });
                added++;
              });
            } catch (e) { prog.textContent = "Остановлено: " + (GDPoparce.status() || e.message) + ` · добавлено ${added}`; if (GDPoparce.status() || /^HTTP/.test(String(e.message))) break; }
          }
          btn.disabled = false;
          prog.textContent += ` — готово: добавлено ${added} настоящих товаров за ${used} запросов. Всего в каталоге: ${pcItems.length}`;
          $("#pcSave", root).hidden = !pcItems.length;
          if (pcItems.length) $("#pcSave", root).click();
        });
        $("#pcSave", root).addEventListener("click", () => {
          const js = "// Real Poizon products imported in #admin-import. Replace data/poizon-catalog.js with this file.\nwindow.GD_PZCAT = " + JSON.stringify(pcItems) + ";\n";
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([js], { type: "text/javascript" })); a.download = "poizon-catalog.js";
          document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        });
        $("#ppRecover", root).addEventListener("click", () => {
          const c = GDPoparce.cacheDump(), all = window.GD_PRODUCTS || [];
          const byRaw = {}; all.forEach(p => { byRaw[p.id] = p; });
          let n = 0;
          Object.keys(c).forEach(k => {
            if (!k.startsWith("m:")) return;
            const id = k.slice(2), m = c[k] && c[k].v, p = byRaw[id];
            if (!m || !m.spuId || !p || ppData[id]) return;
            const d = c["d:" + m.spuId] && c["d:" + m.spuId].v;
            if (!d || !(d.minCny > 0) || !(d.images || []).length) return;
            if (p.category === "shoes") { const nums = (d.sizes || []).map(parseFloat).filter(x => !isNaN(x)); if (nums.length && Math.max.apply(null, nums) < 37) return; }
            ppData[id] = { spuId: d.spuId || m.spuId, article: d.article, images: d.images.slice(0, 8), sizes: d.sizes, sizeCny: d.sizeCny, soldOut: d.soldOut, minCny: d.minCny, at: new Date().toISOString().slice(0, 10) };
            n++;
          });
          $("#ppProg", root).textContent = `Восстановлено ${n} товаров без запросов · всего ${Object.keys(ppData).length}`;
          if (Object.keys(ppData).length) { $("#ppSave", root).hidden = false; $("#ppSave", root).click(); }
        });
        $("#ppSave", root).addEventListener("click", () => {
          const js = "// Poizon data saved from #admin-import. Replace data/poparce-cache.js with this file.\nwindow.GD_PP = " + JSON.stringify(ppData, null, 1) + ";\n";
          const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([js], { type: "text/javascript" })); a.download = "poparce-cache.js";
          document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        });
        if (!PZ) { $("#pzOut", root).innerHTML = `<div class="empty"><p>Модуль импорта не загрузился.</p></div>`; return; }
        let last = null;
        const prog = $("#pzProg", root), fill = $("#pzBarFill", root), progT = $("#pzProgT", root), out = $("#pzOut", root);
        const render = res => {
          last = res;
          const st = res.stats;
          const ign = Object.entries(res.ignored).sort((a, b) => b[1] - a[1]);
          const inv = Object.entries(res.invalidReasons);
          out.innerHTML = `
            <div class="pz-stats">
              <div><b>${fmt(st.total)}</b><span>в файле</span></div>
              <div class="ok"><b>${fmt(st.matched)}</b><span>импортировано</span></div>
              <div class="skip"><b>${fmt(st.skipped)}</b><span>чужие бренды — пропущено</span></div>
              <div class="bad"><b>${fmt(st.invalid + st.duplicates)}</b><span>без данных / дубли</span></div>
            </div>
            <div class="pz-actions">
              <button type="button" class="btn btn-primary" id="pzSave"${res.items.length ? "" : " disabled"}>Показать в магазине (на этом устройстве)</button>
              <button type="button" class="btn btn-outline" id="pzExport"${res.items.length ? "" : " disabled"}>Скачать файл data/poizon-import.js</button>
              <button type="button" class="btn btn-ghost" id="pzClear">Очистить импорт</button>
            </div>
            <p class="muted small">Чтобы товары увидели все покупатели, пришлите скачанный файл в чат — его добавят на сайт.</p>
            <div class="pz-cols">
              <div class="pz-card"><h3>Пропущенные бренды (${fmt(ign.length)})</h3>
                ${ign.length ? `<ul class="pz-ign">${ign.slice(0, 40).map(([b, n]) => `<li><span>${esc(b)}</span><i>${fmt(n)}</i></li>`).join("")}</ul>${ign.length > 40 ? `<p class="muted small">…и ещё ${fmt(ign.length - 40)}</p>` : ""}` : `<p class="muted small">Нет — все бренды из файла есть в магазине.</p>`}
                ${inv.length ? `<h3>Отклонено</h3><ul class="pz-ign">${inv.map(([w, n]) => `<li><span>${esc(w)}</span><i>${fmt(n)}</i></li>`).join("")}${st.duplicates ? `<li><span>дубли артикула</span><i>${fmt(st.duplicates)}</i></li>` : ""}</ul>` : ""}
              </div>
              <div class="pz-card pz-wide"><h3>Импортированные товары (${fmt(res.items.length)})</h3>
                ${res.items.length ? `<div class="pz-tbl"><table><thead><tr><th></th><th>Бренд</th><th>Модель</th><th>Артикул</th><th>Фото</th><th>Цена ¥</th><th>В магазине</th></tr></thead><tbody>
                  ${res.items.slice(0, 200).map(p => `<tr><td><img src="${esc(p.images[0])}" alt="" loading="lazy" referrerpolicy="no-referrer"></td><td>${esc(p.brand)}</td><td>${esc(p.name)}</td><td class="mono">${esc(p.article)}</td><td>${p.images.length}</td><td>${fmt(p.dewuCny)}</td><td>${money(retailPrice(p.category, p.dewuCny) || 0)}</td></tr>`).join("")}
                </tbody></table></div>${res.items.length > 200 ? `<p class="muted small">Показаны первые 200 из ${fmt(res.items.length)}.</p>` : ""}` : `<p class="muted small">Подходящих товаров нет.</p>`}
              </div>
            </div>`;
        };
        const start = async (text, source) => {
          let json;
          try { json = JSON.parse(text); } catch (e) { out.innerHTML = `<div class="empty"><p>Это не JSON. Проверьте файл.</p></div>`; return; }
          prog.hidden = false; fill.style.width = "0%"; progT.textContent = "Фильтрация по брендам…";
          const res = await PZ.runImport(json, { fen: $("#pzFen", root).checked, source }, (done, total, st) => {
            fill.style.width = (total ? Math.round(done / total * 100) : 100) + "%";
            progT.textContent = `Проверено ${fmt(done)} из ${fmt(total)} · подходит ${fmt(st.matched)} · пропущено ${fmt(st.skipped)}`;
          });
          if (!res.stats.total) { out.innerHTML = `<div class="empty"><p>В файле не найден список товаров (ожидается массив или поле items / data / list).</p></div>`; return; }
          render(res);
        };
        const readFile = f => { if (!f) return; const r = new FileReader(); r.onload = () => start(String(r.result), f.name); r.readAsText(f); };
        $("#pzFile", root).addEventListener("change", e => readFile(e.target.files[0]));
        const drop = $("#pzDrop", root);
        drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("is-over"); });
        drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
        drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("is-over"); readFile(e.dataTransfer.files[0]); });
        $("#pzLoadUrl", root).addEventListener("click", async () => {
          const u = $("#pzUrl", root).value.trim();
          if (!/^https:\/\//i.test(u)) { toast("Нужна ссылка https://"); return; }
          try { const r = await fetch(u); if (!r.ok) throw new Error(r.status); start(await r.text(), u); }
          catch (e) { out.innerHTML = `<div class="empty"><p>Не удалось загрузить ссылку (${esc(String(e.message || e))}). Источник может не разрешать доступ из браузера — скачайте JSON и выберите файл.</p></div>`; }
        });
        out.addEventListener("click", e => {
          if (e.target.closest("#pzSave") && last) { toast(PZ.save(last) ? "Сохранено. Обновите страницу, чтобы увидеть товары в магазине." : "Слишком много для памяти браузера — скачайте файл."); }
          if (e.target.closest("#pzExport") && last) PZ.exportFile(last);
          if (e.target.closest("#pzClear")) { PZ.clear(); last = null; out.innerHTML = ""; prog.hidden = true; toast("Импорт очищен"); }
        });
      }
    };
  }

  function adminAction(action, el) {
    const o = orderById(el.dataset.id);
    if (!o) return;
    const role = state.role || "manager";
    const noteEl = $("#note-" + CSS.escape(o.id));
    const note = noteEl ? noteEl.value.trim() : "";
    const extra = note ? { note } : {};
    if (action === "adm-price") {
      const v = Number(String($("#price-" + CSS.escape(o.id)).value).replace(/\D/g, ""));
      if (!(v > 0)) { toast(t("adm_price_err")); return; }
      o.total = v;
      o.lines[0].price = v;
      pushStatus(o, "awaiting_payment", "manager", extra);
    } else if (action === "adm-cancel") {
      pushStatus(o, "cancelled", "manager", extra);
    } else if (action === "adm-refund") {
      pushStatus(o, "refunded", "manager", { note: note || t("note_refund") });
    } else if (action === "adm-next") {
      const to = NEXT[o.status];
      if (!to) return;
      if (o.status === "packing") {
        const ph = pendingPhotos[o.id] || [];
        if (ph.length) extra.photos = ph;
        extra.courier = $("#cr-" + CSS.escape(o.id)).value;
      }
      if ((o.status === "awaiting_payment" || o.status === "sent") && !extra.note) extra.note = t("note_paid_tg");
      pushStatus(o, to, role, extra);
    }
    if (!saveOrders()) {
      o.history.pop();
      o.status = o.history[o.history.length - 1].status;
      toast(t("store_full"));
      return;
    }
    delete pendingPhotos[o.id];
    rerender();
  }

  /* Actions */

  function saveCart() {
    storage.set("gd_cart", state.cart);
    updateCartCount();
  }

  function addToCart(id, btn) {
    const size = state.sizes[id];
    if (!size) {
      const err = $("#sizeErr");
      if (err) err.hidden = false;
      const first = $(".sz") || $(".size-select") || $(".size");
      if (first) first.focus();
      return;
    }
    if (byId[id] && !(priceAt(byId[id], size) > 0)) { toast(state.lang === "ru" ? "Для этого размера нет подтверждённой цены Poizon — заказ недоступен" : "No verified Poizon price for this size — ordering is disabled"); return; }
    if (byId[id] && isSoldOut(byId[id], size)) { toast(state.lang === "ru" ? "Этого размера сейчас нет" : "Size sold out"); return; }
    const qtyInput = $("#pdpQty");
    const qty = Math.max(1, Math.min(99, Math.floor(Number(qtyInput && qtyInput.value) || 1)));
    if (qtyInput) qtyInput.value = String(qty);
    const line = state.cart.find(l => l.id === id && l.size === size);
    if (line) line.qty += qty;
    else state.cart.push({ id, size, qty });
    saveCart();
    addedFx(btn);
    toast(t("added"), { href: "#cart", label: t("to_cart") });
  }

  function addedFx(btn) {
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cart = $$(".cartbtn").find(c => c.getBoundingClientRect().width > 0);
    // button: smooth "added" state
    if (btn && !btn._fx) {
      const html = btn.innerHTML;
      btn._fx = true;
      btn.classList.add("is-added");
      btn.innerHTML = `<span class="added-in"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>${esc(t("added_short"))}</span>`;
      setTimeout(() => { btn.classList.remove("is-added"); btn.innerHTML = html; btn._fx = false; }, 1500);
    }
    // badge bump
    const badge = $("#cartCount");
    if (badge) { badge.classList.remove("bump"); void badge.offsetWidth; badge.classList.add("bump"); }
    if (cart) { cart.classList.remove("cart-bump"); void cart.offsetWidth; cart.classList.add("cart-bump"); }
    if (reduce) return;
    // picture flies to the cart
    const src = $(".pdp-media") || (btn && btn.closest(".card") && btn.closest(".card").querySelector(".card-art"));
    if (!src) return;
    const a = src.getBoundingClientRect();
    const size = Math.min(a.width, a.height, 220);
    const ghost = document.createElement("div");
    ghost.className = "fly-ghost";
    ghost.innerHTML = src.innerHTML;
    Object.assign(ghost.style, { left: a.left + (a.width - size) / 2 + "px", top: Math.max(a.top + (a.height - size) / 2, 70) + "px", width: size + "px", height: size + "px" });
    document.body.appendChild(ghost);
    const g = ghost.getBoundingClientRect();
    let tx, ty;
    if (cart) { const c = cart.getBoundingClientRect(); tx = c.left + c.width / 2 - (g.left + g.width / 2); ty = c.top + c.height / 2 - (g.top + g.height / 2); }
    else { tx = 0; ty = window.innerHeight - g.top; }
    const anim = ghost.animate([
      { transform: "translate(0,0) scale(1)", opacity: 1, borderRadius: "16px" },
      { transform: `translate(${tx * 0.45}px, ${ty * 0.45 - 60}px) scale(.55)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${tx}px, ${ty}px) scale(.08)`, opacity: 0.3, borderRadius: "50%" }
    ], { duration: 750, easing: "cubic-bezier(.45,0,.25,1)" });
    anim.onfinish = () => ghost.remove();
    setTimeout(() => ghost.remove(), 1200);
  }

  function openOperatorModal(message) {
    const previous = document.getElementById("operatorContactModal");
    if (previous) previous.remove();
    const modal = document.createElement("div");
    modal.id = "operatorContactModal";
    modal.className = "operator-contact-overlay";
    const safeMessage = String(message || "").trim();
    modal.innerHTML = `<div class="operator-contact-backdrop" data-action="operator-close"></div><section class="operator-contact-card" role="dialog" aria-modal="true" aria-labelledby="operatorContactTitle"><button class="operator-contact-x" type="button" data-action="operator-close" aria-label="Закрыть">×</button><h2 id="operatorContactTitle">${state.lang === "ru" ? "Написать оператору" : "Message an operator"}</h2><p class="operator-contact-note">${state.lang === "ru" ? "Поддержка отвечает в Telegram. Скопируйте сообщение и вставьте его в чат — так оператор сразу поймёт, о чём речь." : "Support replies on Telegram. Copy the message and paste it into the chat so the operator knows what you need."}</p><div class="operator-contact-message" id="operatorContactMessage"></div><button class="operator-contact-copy" type="button" data-action="operator-copy">${ICON.copy}${state.lang === "ru" ? "Скопировать" : "Copy"}</button><a class="operator-contact-telegram" href="${esc(tgUrl(safeMessage))}" target="_blank" rel="noopener">${ICON.send}${state.lang === "ru" ? "Открыть Telegram" : "Open Telegram"}</a></section>`;
    document.body.appendChild(modal);
    const box = modal.querySelector("#operatorContactMessage");
    if (box) box.textContent = safeMessage;
    document.body.classList.add("noscroll");
  }

  function openReturnPolicyModal() {
    const old = document.getElementById("returnPolicyModal");
    if (old) old.remove();
    const modal = document.createElement("div");
    modal.id = "returnPolicyModal";
    modal.className = "return-policy-overlay";
    const ru = state.lang === "ru";
    modal.innerHTML = '<div class="return-policy-backdrop" data-action="return-policy-close"></div><section class="return-policy-card" role="dialog" aria-modal="true" aria-labelledby="returnPolicyTitle"><button class="return-policy-x" type="button" data-action="return-policy-close" aria-label="Закрыть">×</button><h2 id="returnPolicyTitle">' + (ru ? 'Товар можно вернуть, если не подойдёт размер или обнаружится брак' : 'You can return the item if the size does not fit or a defect is found') + '</h2><ol><li>' + (ru ? 'Не срывайте пломбы' : 'Do not remove the seals') + '</li><li>' + (ru ? 'В течение 2 дней после получения напишите в Telegram ' : 'Within 2 days after receiving the item, message us on Telegram ') + '<b>@MadisonSupport</b>' + (ru ? ', чтобы оформить возврат.' : ' to request a return.') + '</li><li>' + (ru ? 'Отправьте товар — поддержка подскажет, как это сделать быстро и удобно. Обратную доставку оплачиваем мы.' : 'Send the item — support will guide you through the process. We cover return shipping.') + '</li></ol><a class="return-policy-telegram" href="https://t.me/MadisonSupport" target="_blank" rel="noopener">' + (ru ? 'Перейти' : 'Go to Telegram') + '</a></section>';
    document.body.appendChild(modal);
    document.body.classList.add("noscroll");
  }
  function openSizeGuideModal() {
    const previous = document.getElementById("sizeGuideHelpModal");
    if (previous) previous.remove();
    const modal = document.createElement("div");
    modal.id = "sizeGuideHelpModal";
    modal.className = "size-guide-help-overlay";
    const ru = state.lang === "ru";
    const productId = state.route && state.route.startsWith("p-") ? state.route.slice(2) : "";
    const product = byId[productId];
    const isShoes = !!product && product.category === "shoes";
    const body = isShoes
      ? (ru ? "<p>Проще всего сравнить с парой, которая вам впору. Если она того же бренда и тоже мужская (или женская), берите тот же EU. Если бренд другой, пришлите оператору CM или JP с её бирки — подскажем, какой размер взять.</p><p>Такой пары нет? Встаньте на лист бумаги и измерьте стопу от пятки до самого длинного пальца. Из двух ног возьмите большее значение и пришлите его нам. Размер на бирке больше длины стопы: у Nike примерно на 0,5–1 см.</p>" : "<p>Compare with a pair that fits you well. If it is the same brand and category, choose the same EU size. Otherwise send us the CM or JP value from the label.</p><p>No similar pair? Measure from your heel to your longest toe and use the larger measurement from both feet.</p>")
      : (ru ? '<p>Чтобы измерить обхват груди, оберните сантиметровую ленту под подмышечными впадинами по выступающим точкам груди. Обхват талии измерьте по самой узкой части тела, обхват бёдер — по самой широкой.</p>' : '<p>Measure your chest with a tape under your arms and across the fullest part of your chest. Measure your waist at its narrowest point and your hips at their widest point.</p>');
    modal.innerHTML = '<div class="size-guide-help-backdrop" data-action="close-size-help"></div><section class="size-guide-help-card" role="dialog" aria-modal="true" aria-labelledby="sizeGuideHelpTitle"><button class="size-guide-help-close" type="button" data-action="close-size-help" aria-label="Закрыть">×</button><h2 id="sizeGuideHelpTitle">' + (ru ? (isShoes ? "Как определить размер обуви" : "Как определить размер одежды") : (isShoes ? "How to choose a shoe size" : "How to measure clothing size")) + '</h2><div class="size-guide-help-copy">' + body + '</div><div class="size-guide-help-return"><span aria-hidden="true">◇</span><div>' + (ru ? "Этот товар можно вернуть в течение 2 дней, если не подойдёт размер. " : "You can return this item within 2 days if the size does not fit. ") + '<button type="button" data-action="return-policy">' + (ru ? "Как вернуть товар?" : "How to return?") + '</button></div></div></section>';
    document.body.appendChild(modal);
    document.body.classList.add("noscroll");
  }
  function copyText(text, onDone, onFail) {
    try {
      navigator.clipboard.writeText(text).then(onDone, onFail);
    } catch (e) {
      onFail();
    }
  }

  document.addEventListener("click", e => {
    const more = e.target.closest("#pszMore");
    if (more) { const bar = more.closest(".psz-bar"); bar.classList.toggle("is-open"); more.setAttribute("aria-expanded", bar.classList.contains("is-open")); }
    if (e.target.closest(".ptab")) state.keepScroll = true;
  }, true);
  document.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const f = state.filters;

    if (action === "return-policy") {
      e.preventDefault();
      // Switch dialogs cleanly: close the size guide before opening return details.
      const sizeGuide = document.getElementById("sizeGuideHelpModal");
      if (sizeGuide) sizeGuide.remove();
      openReturnPolicyModal();
      return;
    }
    if (action === "return-policy-close") {
      const modal = document.getElementById("returnPolicyModal");
      if (modal) modal.remove();
      if (!document.querySelector("#sizeGuideHelpModal, #operatorContactModal")) document.body.classList.remove("noscroll");
      return;
    }
    if (action === "operator-open") {
      e.preventDefault();
      openOperatorModal(el.dataset.message || "");
      return;
    }
    if (action === "operator-close") {
      const modal = document.getElementById("operatorContactModal");
      if (modal) modal.remove();
      document.body.classList.remove("noscroll");
      return;
    }
    if (action === "operator-copy") {
      const box = document.getElementById("operatorContactMessage");
      if (box) copyText(box.textContent, () => toast(t("copied")), () => toast(t("copy_fail")));
      return;
    }
    if (action === "brand-cats-next") {
      const bar = el.closest(".brand-cats");
      if (bar) bar.scrollBy({ left: Math.max(220, bar.clientWidth * 0.72), behavior: "smooth" });
      return;
    }
    if (action === "owner-demo") {
      const id = el.dataset.id;
      if (demoRuns[id]) { clearInterval(demoRuns[id]); delete demoRuns[id]; rerender(); return; }
      const step = () => {
        const o = orderById(id);
        if (!o || !NEXT[o.status] || !isOwner()) { clearInterval(demoRuns[id]); delete demoRuns[id]; rerender(); return; }
        pushStatus(o, NEXT[o.status], "manager", NEXT[o.status] === "paid" ? { note: t("note_paid_tg") } : {});
        saveOrders(); rerender();
      };
      demoRuns[id] = setInterval(step, 30000); rerender();
      return;
    }
    if (action === "owner-paid") {
      const o = orderById(el.dataset.id);
      if (o && NEXT[o.status]) {
        const was = o.status;
        pushStatus(o, NEXT[was], "manager", NEXT[was] === "paid" ? { note: t("note_paid_tg") } : {});
        saveOrders(); rerender(); window.scrollTo({ top: 0, behavior: "smooth" });
      }
      return;
    }

    if (action === "lang") {
      state.lang = state.lang === "ru" ? "en" : "ru";
      storage.set("gd_lang", state.lang);
      renderShell();
      rerender();
    } else if (action === "ad-go") {
      if (state.adGo) state.adGo(Number(el.dataset.i));
    } else if (action === "mq-brand") {
      const b = el.dataset.brand;
      if (PRODUCTS.some(p => p.brand === b)) {
        state.brandCat = "all"; navigate("brand-" + b);
      } else {
        state.brQ = b; state.brTab = "all"; state.brLetter = "all"; navigate("brands");
      }
    } else if (action === "open-filters") {
      const sh = $("#fsheet");
      if (sh) { sh.hidden = false; document.body.classList.add("noscroll"); const x = $(".fsheet-x", sh); if (x) x.focus(); }
    } else if (action === "close-filters") {
      const sh = $("#fsheet");
      if (sh) { sh.hidden = true; document.body.classList.remove("noscroll"); const b = $(".ftoggle"); if (b) b.focus(); }
    } else if (action === "clear-filters") {
      Object.assign(f, { gender: "all", brand: "all", color: "all", size: "all", price: "all", tier: "all" });
      ["brandSel", "sizeSel", "priceSel"].forEach(id => { const el2 = $("#" + id); if (el2) el2.value = "all"; });
      updateCatalog();
    } else if (action === "tier") {
      f.tier = el.dataset.k;
      updateCatalog();
    } else if (action === "color") {
      f.color = el.dataset.c;
      updateCatalog();
    } else if (action === "br-view") {
      state.brView = el.dataset.v;
      storage.set("gd_br_view", state.brView);
      rerender();
    } else if (action === "collection") {
      Object.assign(f, { gender: "all", brand: "all", sort: "popular", q: "", color: "all", size: "all", price: "all", tier: "all" });
      if (el.dataset.tier) f.tier = el.dataset.tier;
      if (el.dataset.price) f.price = el.dataset.price;
      if (el.dataset.sort) f.sort = el.dataset.sort;
      state.keepFilters = true;
    } else if (action === "listing-gender") {
      state.filters.gender = el.dataset.g === "women" ? "women" : "men";
      storage.set("gd_catalog_gender", state.filters.gender);
      state.sf = null;
      rerender();
    } else if (action === "gender") {
      f.gender = el.dataset.g;
      updateCatalog();
    } else if (action === "reset") {
      Object.assign(f, { gender: "all", brand: "all", sort: "popular", q: "", color: "all", size: "all", price: "all", tier: "all" });
      $("#q").value = "";
      navigate("catalog");
    } else if (action === "brand") {
      state.brandCat = "all";
      navigate("brand-" + el.dataset.brand);
    } else if (action === "brand-cat") {
      state.brandCat = el.dataset.c;
      updateBrandPage();
    } else if (action === "prefilter") {
      if (el.dataset.sort) f.sort = el.dataset.sort;
      if (el.dataset.g) f.gender = el.dataset.g;
      const target = el.getAttribute("href");
      if (target && /^#catalog(?:-[a-z-]+)?$/.test(target)) {
        e.preventDefault();
        Object.assign(f, { brand: "all", color: "all", size: "all", price: "all", tier: "all", q: "" });
        state.keepFilters = false;
        navigate(target.slice(1));
      }
    } else if (action === "product-back") {
      e.preventDefault();
      const currentProduct = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
      navigate("catalog-" + (currentProduct && currentProduct.category ? currentProduct.category : "shoes"));
    } else if (action === "gallery-dot" || action === "gallery-prev" || action === "gallery-next") {
      const p = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
      const img = $(".pdp-media img");
      if (p && img && p.images.length > 1) {
        let current = p.images.findIndex(src => src === img.dataset.orig);
        if (current < 0) current = 0;
        const index = action === "gallery-dot" ? Number(el.dataset.index) : (current + (action === "gallery-next" ? 1 : -1) + p.images.length) % p.images.length;
        if (p.images[index]) {
          img.dataset.orig = p.images[index];
          img.src = imgUrl(p.images[index], 900);
          $$(".pdp-dot").forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
        }
      }
    } else if (action === "fav") {
      const id = el.dataset.id;
      state.favs = isFav(id) ? state.favs.filter(x => x !== id) : state.favs.concat(id);
      storage.set("gd_favs", state.favs);
      const on = isFav(id);
      $$(`[data-action="fav"][data-id="${CSS.escape(id)}"]`).forEach(b => {
        b.setAttribute("aria-pressed", String(on));
        b.setAttribute("aria-label", t(on ? "fav_remove" : "fav_add"));
      });
      if (state.route === "favorites") rerender();
    } else if (action === "open-size-help") {
      e.preventDefault();
      openSizeGuideModal();
    } else if (action === "close-size-help") {
      const modal = document.getElementById("sizeGuideHelpModal");
      if (modal) modal.remove();
      document.body.classList.remove("noscroll");
    } else if (action === "tg-sent") {
      const o = orderById(el.dataset.id);
      if (o && o.status === "awaiting_payment") {
        pushStatus(o, "sent", "client", { note: t("note_sent") });
        saveOrders();
        setTimeout(rerender, 300);
      }
    } else if (action === "adm-role") {
      state.role = el.dataset.r;
      storage.set("gd_role", state.role);
      rerender();
    } else if (action === "adm-all") {
      state.adminAll = el.dataset.v === "1";
      rerender();
    } else if (action === "adm-clear") {
      if (el.dataset.armed !== "1") {
        el.dataset.armed = "1";
        el.dataset.label = el.textContent;
        el.textContent = t("adm_clear_again");
        setTimeout(() => { if (el.isConnected) { el.dataset.armed = ""; el.textContent = el.dataset.label; } }, 4000);
        return;
      }
      ORDERS.length = 0;
      saveOrders();
      rerender();
    } else if (action.startsWith("adm-")) {
      adminAction(action, el);
    } else if (action === "br-tab") {
      state.brTab = el.dataset.k;
      updateBrands();
    } else if (action === "br-group") {
      state.brGroup = el.dataset.k;
      updateBrands();
    } else if (action === "br-letter") {
      state.brLetter = el.dataset.l;
      updateBrands();
    } else if (action === "home-gender") {
      state.homeGender = el.dataset.g === "women" ? "women" : "men";
      storage.set("gd_home_gender", state.homeGender);
      rerender();
    } else if (action === "slide") {
      if (state.showSlide) state.showSlide(Number(el.dataset.i));
    } else if (action === "go-checkout") {
      // not signed in: the checkout page itself shows the sign-in screen (like Pont)
    } else if (action === "brand-modal-open") {
      const old = document.getElementById("brandSelectOverlay");
      if (old) old.remove();
      const selected = Array.isArray(state.filters.brands) ? state.filters.brands.slice() : (state.filters.brand !== "all" ? [state.filters.brand] : []);
      const brands = brandsFor(state.filters.cat);
      const overlay = document.createElement("div");
      overlay.id = "brandSelectOverlay";
      overlay.className = "shoe-size-overlay brand-select-overlay";
      overlay.innerHTML = `<div class="shoe-size-backdrop" data-action="brand-modal-close"></div><section class="shoe-size-sheet brand-select-sheet" role="dialog" aria-modal="true" aria-labelledby="brandSelectTitle"><button type="button" class="shoe-size-close" data-action="brand-modal-close" aria-label="Закрыть">×</button><h2 id="brandSelectTitle">Бренды</h2><input class="brand-select-search" id="brandSelectSearch" type="search" placeholder="Поиск бренда"><div class="brand-select-tabs"><button type="button" class="is-active" data-action="brand-modal-tab" data-tab="all">⌘ Все</button><button type="button" data-action="brand-modal-tab" data-tab="top">♨ Топ</button><button type="button" data-action="brand-modal-tab" data-tab="premium">♛ Премиум</button><button type="button" data-action="brand-modal-tab" data-tab="budget">◇ Бюджетные</button></div><div class="brand-select-list" id="brandSelectList"></div><div class="shoe-size-actions"><button type="button" class="shoe-size-reset" data-action="brand-modal-reset">Сбросить</button><button type="button" class="shoe-size-apply" data-action="brand-modal-apply">Применить</button></div></section>`;
      document.body.appendChild(overlay);
      const sheet = overlay.querySelector(".brand-select-sheet");
      if (sheet) { sheet.style.setProperty("position","fixed","important"); sheet.style.setProperty("z-index","2147483647","important"); sheet.style.setProperty("left","0","important"); sheet.style.setProperty("right","0","important"); sheet.style.setProperty("bottom","0","important"); sheet.style.setProperty("display","flex","important"); sheet.style.setProperty("visibility","visible","important"); sheet.style.setProperty("opacity","1","important"); sheet.style.setProperty("background","#fff","important"); sheet.style.setProperty("color","#171717","important"); }
      state.brandModal = { selected, tab:"all", query:"", brands };
      const drawBrands = () => {
        const m = state.brandModal, list = document.getElementById("brandSelectList");
        if (!m || !list) return;
        const top = ["Nike","Adidas","New Balance","Puma","Skechers","Crocs","The North Face","Salomon","Vans","UGG","Timberland","Under Armour","Hoka One One","Stone Island","Arcteryx","Calvin Klein","A BATHING APE","YEEZY"];
        const premium = ["Stone Island","Arcteryx","Salomon","Hoka One One","The North Face","A BATHING APE","YEEZY"];
        const budget = ["Skechers","Crocs","Vans","Puma","Adidas","Under Armour","Calvin Klein"];
        const pool = m.brands.filter(b => (!m.query || b.toLowerCase().includes(m.query.toLowerCase())) && (m.tab === "all" || (m.tab === "top" ? top.includes(b) : m.tab === "premium" ? premium.includes(b) : budget.includes(b))));
        list.innerHTML = pool.map(b => `<label class="brand-select-row"><input type="checkbox" data-action="brand-modal-toggle" data-brand="${esc(b)}" ${m.selected.includes(b) ? "checked" : ""}><span>${esc(b)}</span></label>`).join("") || '<p class="brand-select-empty">Бренды не найдены</p>';
        overlay.querySelectorAll(".brand-select-tabs button").forEach(b => b.classList.toggle("is-active", b.dataset.tab === m.tab));
      };
      state.drawBrands = drawBrands;
      drawBrands();
      const search = document.getElementById("brandSelectSearch");
      if (search) search.addEventListener("input", () => { state.brandModal.query = search.value || ""; drawBrands(); });
    } else if (action === "brand-modal-tab") {
      if (state.brandModal) { state.brandModal.tab = el.dataset.tab || "all"; state.drawBrands && state.drawBrands(); }
    } else if (action === "brand-modal-toggle") {
      if (state.brandModal) { const b = el.dataset.brand; state.brandModal.selected = el.checked ? [...new Set(state.brandModal.selected.concat(b))] : state.brandModal.selected.filter(x => x !== b); }
    } else if (action === "brand-modal-reset") {
      if (state.brandModal) { state.brandModal.selected = []; state.drawBrands && state.drawBrands(); }
    } else if (action === "brand-modal-close") {
      document.getElementById("brandSelectOverlay")?.remove(); delete state.brandModal; delete state.drawBrands;
    } else if (action === "brand-modal-apply") {
      if (state.brandModal) {
        state.filters.brands = state.brandModal.selected.slice();
        state.filters.brand = state.filters.brands.length === 1 ? state.filters.brands[0] : "all";
        document.getElementById("brandSelectOverlay")?.remove(); delete state.brandModal; delete state.drawBrands;
        state.keepFilters = true; rerender();
      }
    } else if (action === "size-filter-open") {
      const availableFromCatalog = sizesFor(state.filters.cat);
      // Always show a useful shoe-size grid on the footwear listing, even when
      // imported products have not supplied a sizes[] array yet.
      const standardShoeSizes = ["34","34.5","35","35.5","36","36.5","37","37.5","38","38.5","39","39.5","40","40.5","41","41.5","42","42.5","43","43.5","44","44.5","45","45.5","46","46.5","47","47.5","48","48.5","49","49.5","50","51","52"];
      const available = state.filters.cat === "shoes" || state.filters.cat === "all"
        ? Array.from(new Set([...standardShoeSizes, ...availableFromCatalog])).sort((a, b) => Number(a) - Number(b))
        : availableFromCatalog;
      const overlay = document.createElement("div");
      overlay.className = "shoe-size-overlay";
      overlay.id = "shoeSizeOverlay";
      overlay.innerHTML = `<div class="shoe-size-backdrop" data-action="size-modal-close" style="position:absolute;inset:0;z-index:0"></div><section class="shoe-size-sheet" style="position:fixed!important;z-index:2147483001!important;left:0;right:0;bottom:0;display:flex!important;visibility:visible!important;opacity:1!important;flex-direction:column!important;width:100%!important;min-height:70vh!important;max-height:90vh!important;overflow-y:auto!important;box-sizing:border-box!important;padding:42px 22px 22px!important;border-radius:28px 28px 0 0!important;background:#fff!important;color:#171717!important;box-shadow:0 -12px 50px rgba(0,0,0,.18)!important" role="dialog" aria-modal="true" aria-labelledby="shoeSizeTitle"><button type="button" class="shoe-size-close" data-action="size-modal-close" aria-label="Закрыть">×</button><h2 id="shoeSizeTitle">Размер</h2><div class="shoe-size-tabs" role="tablist"><button type="button" class="is-active" data-action="size-modal-tab" data-scale="EU">EU</button><button type="button" data-action="size-modal-tab" data-scale="US">US</button><button type="button" data-action="size-modal-tab" data-scale="RU">RU</button><button type="button" data-action="size-modal-tab" data-scale="UK">UK</button></div><div class="shoe-size-grid" id="shoeSizeGrid"></div><div class="shoe-size-actions"><button type="button" class="shoe-size-reset" data-action="size-modal-reset">Сбросить</button><button type="button" class="shoe-size-apply" data-action="size-modal-apply">Применить</button></div></section>`;
      document.body.appendChild(overlay);
      const visibleSheet = overlay.querySelector(".shoe-size-sheet");
      if (visibleSheet) {
        visibleSheet.style.setProperty("position", "fixed", "important");
        visibleSheet.style.setProperty("z-index", "2147483647", "important");
        visibleSheet.style.setProperty("left", "0", "important");
        visibleSheet.style.setProperty("right", "0", "important");
        visibleSheet.style.setProperty("bottom", "0", "important");
        visibleSheet.style.setProperty("display", "flex", "important");
        visibleSheet.style.setProperty("visibility", "visible", "important");
        visibleSheet.style.setProperty("opacity", "1", "important");
        visibleSheet.style.setProperty("min-height", "70dvh", "important");
        visibleSheet.style.setProperty("max-height", "90dvh", "important");
        visibleSheet.style.setProperty("overflow-y", "auto", "important");
        visibleSheet.style.setProperty("background", "#fff", "important");
        visibleSheet.style.setProperty("color", "#171717", "important");
        visibleSheet.style.setProperty("pointer-events", "auto", "important");
      }
      state.sizeModal = { productId: "", scale: "EU", draft: state.filters.size === "all" ? "" : String(state.filters.size), values: available, mode: "filter" };
      const drawSizes = () => {
        const m = state.sizeModal, grid = $("#shoeSizeGrid");
        if (!m || !grid) return;
        const convert = v => {
          const n = Number(String(v).replace(",", "."));
          if (!Number.isFinite(n)) return v;
          // Display conversions only; filtering always uses the underlying EU value.
          if (m.scale === "RU") return String(n + 1).replace(/\.0$/, "");
          if (m.scale === "US") return String(Math.max(1, n - 30.5)).replace(/\.0$/, "");
          if (m.scale === "UK") return String(Math.max(1, n - 31.5)).replace(/\.0$/, "");
          return String(v);
        };
        grid.innerHTML = m.values.length ? m.values.map(v => `<button type="button" class="shoe-size-option${m.draft === String(v) ? " is-selected" : ""}" data-action="size-modal-pick" data-size="${esc(v)}">${esc(convert(v))}</button>`).join("") : `<p class="shoe-size-empty">Размеры загружаются при открытии товара. Выберите товар, чтобы увидеть подтверждённые размеры.</p>`;
        $$(".shoe-size-tabs button", overlay).forEach(b => b.classList.toggle("is-active", b.dataset.scale === m.scale));
      };
      state.drawShoeSizes = drawSizes;
      drawSizes();
    } else if (action === "size-modal-open") {
      const product = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
      if (!product) {
        toast(state.lang === "ru" ? "Товар не найден" : "Product not found");
        return;
      }
      if ((!Array.isArray(product.sizes) || !product.sizes.length) && product.source === "pont") {
        preparePontVariantData(product);
        const pending = PONT_VARIANT_REQUESTS.get(pontSourceProductId(product));
        if (pending) {
          toast(state.lang === "ru" ? "Загружаем размеры и цены…" : "Loading sizes and prices…");
          pending.then(() => {
            if (location.hash === "#p-" + product.id && Array.isArray(product.sizes) && product.sizes.length) {
              const button = document.querySelector(".pdp-shoe-size-open");
              if (button) button.click();
            } else if (location.hash === "#p-" + product.id) {
              toast(state.lang === "ru" ? "PONT пока не вернул подтверждённые размеры для этого товара" : "PONT has not returned verified sizes for this product yet");
            }
          });
          return;
        }
      }
      if (!Array.isArray(product.sizes) || !product.sizes.length) {
        toast(state.lang === "ru" ? "Для этого товара пока нет подтверждённых размеров" : "No verified sizes are available for this product yet");
        return;
      }
      const current = state.sizes[product.id] || product.defaultSize || "";
      const overlay = document.createElement("div");
      overlay.className = "shoe-size-overlay";
      overlay.id = "shoeSizeOverlay";
      overlay.innerHTML = `<div class="shoe-size-backdrop" data-action="size-modal-close" style="position:absolute;inset:0;z-index:0"></div><section class="shoe-size-sheet" style="position:fixed!important;z-index:2147483001!important;left:0;right:0;bottom:0;display:flex!important;visibility:visible!important;opacity:1!important;flex-direction:column!important;width:100%!important;min-height:70vh!important;max-height:90vh!important;overflow-y:auto!important;box-sizing:border-box!important;padding:42px 22px 22px!important;border-radius:28px 28px 0 0!important;background:#fff!important;color:#171717!important;box-shadow:0 -12px 50px rgba(0,0,0,.18)!important" role="dialog" aria-modal="true" aria-labelledby="shoeSizeTitle"><button type="button" class="shoe-size-close" data-action="size-modal-close" aria-label="Закрыть">×</button><h2 id="shoeSizeTitle">Размер</h2><div class="shoe-size-tabs" role="tablist"><button type="button" class="is-active" data-action="size-modal-tab" data-scale="EU">EU</button><button type="button" data-action="size-modal-tab" data-scale="US">US</button><button type="button" data-action="size-modal-tab" data-scale="RU">RU</button><button type="button" data-action="size-modal-tab" data-scale="UK">UK</button></div><div class="shoe-size-grid" id="shoeSizeGrid"></div><div class="shoe-size-actions"><button type="button" class="shoe-size-reset" data-action="size-modal-reset">Сбросить</button><button type="button" class="shoe-size-apply" data-action="size-modal-apply">Применить</button></div></section>`;
      document.body.appendChild(overlay);
      const visibleSheet = overlay.querySelector(".shoe-size-sheet");
      if (visibleSheet) {
        visibleSheet.style.setProperty("position", "fixed", "important");
        visibleSheet.style.setProperty("z-index", "2147483647", "important");
        visibleSheet.style.setProperty("left", "0", "important");
        visibleSheet.style.setProperty("right", "0", "important");
        visibleSheet.style.setProperty("bottom", "0", "important");
        visibleSheet.style.setProperty("display", "flex", "important");
        visibleSheet.style.setProperty("visibility", "visible", "important");
        visibleSheet.style.setProperty("opacity", "1", "important");
        visibleSheet.style.setProperty("min-height", "70dvh", "important");
        visibleSheet.style.setProperty("max-height", "90dvh", "important");
        visibleSheet.style.setProperty("overflow-y", "auto", "important");
        visibleSheet.style.setProperty("background", "#fff", "important");
        visibleSheet.style.setProperty("color", "#171717", "important");
        visibleSheet.style.setProperty("pointer-events", "auto", "important");
      }
      state.sizeModal = { productId: product.id, scale: "EU", draft: current ? String(current) : "" };
      const drawSizes = () => {
        const m = state.sizeModal, p = byId[m.productId], grid = $("#shoeSizeGrid");
        if (!m || !p || !grid) return;
        const eu = p.sizes.map(v => String(v));
        const convert = v => {
          const n = Number(String(v).replace(",", "."));
          if (!Number.isFinite(n)) return v;
          if (m.scale === "RU") return String(v);
          if (m.scale === "US") return String(Math.max(1, n - 31.5)).replace(/\.0$/, "");
          if (m.scale === "UK") return String(Math.max(1, n - 32.5)).replace(/\.0$/, "");
          return v;
        };
        grid.innerHTML = eu.map(v => {
          const value = convert(v), price = priceAt(p, v), sold = isSoldOut(p, v), disabled = !(price > 0) || sold;
          return `<button type="button" class="shoe-size-option${m.draft === v ? " is-selected" : ""}${disabled ? " is-disabled" : ""}" data-action="size-modal-pick" data-size="${esc(v)}" ${disabled ? "disabled" : ""}>${esc(value)}${disabled ? '<small>Нет</small>' : ""}</button>`;
        }).join("");
        $$(".shoe-size-tabs button", overlay).forEach(b => b.classList.toggle("is-active", b.dataset.scale === m.scale));
      };
      state.drawShoeSizes = drawSizes;
      drawSizes();
    } else if (action === "size-modal-tab") {
      if (state.sizeModal) { state.sizeModal.scale = el.dataset.scale || "EU"; state.drawShoeSizes && state.drawShoeSizes(); }
    } else if (action === "size-modal-pick") {
      if (state.sizeModal) { state.sizeModal.draft = el.dataset.size || ""; state.drawShoeSizes && state.drawShoeSizes(); }
    } else if (action === "size-modal-reset") {
      if (state.sizeModal) { state.sizeModal.draft = ""; state.drawShoeSizes && state.drawShoeSizes(); }
    } else if (action === "size-modal-close") {
      $("#shoeSizeOverlay")?.remove(); delete state.sizeModal; delete state.drawShoeSizes;
    } else if (action === "size-modal-apply") {
      if (state.sizeModal && state.sizeModal.mode === "filter") {
        state.filters.size = state.sizeModal.draft || "all";
        $("#shoeSizeOverlay")?.remove(); delete state.sizeModal; delete state.drawShoeSizes;
        state.keepFilters = true;
        rerender();
      } else if (state.sizeModal && state.sizeModal.draft) {
        const chosen = state.sizeModal.draft;
        $("#shoeSizeOverlay")?.remove(); delete state.sizeModal; delete state.drawShoeSizes;
        const product = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
        if (product) {
          state.sizes[product.id] = chosen;
          const price = priceAt(product, chosen);
          const pe = $("#pdpPrice"); if (pe && price > 0) pe.innerHTML = priceMarkup(product, chosen, price);
          const stickyPrice = $(".pdp-sticky-buy strong"); if (stickyPrice && price > 0) stickyPrice.innerHTML = priceMarkup(product, chosen, price);
          const pb = $("#buyPrice"); if (pb && price > 0) pb.textContent = money(price);
          document.querySelectorAll(".pbuy-price").forEach(x => { if (price > 0) x.textContent = money(price); });
          const opener = $(".pdp-shoe-size-open strong"); if (opener) opener.textContent = "EU " + sizeLabel(chosen);
          const err = $("#sizeErr"); if (err) err.hidden = true;
        }
      } else toast("Выберите размер");
    } else if (action === "size-out") {
      toast(state.lang === "ru" ? "Этого размера сейчас нет на Poizon" : "This size is sold out on Poizon");
    } else if (action === "size") {
      const pp = byId[el.dataset.id], pv = priceAt(pp, el.dataset.size);
      if (!pp) return;
      state.sizes[el.dataset.id] = el.dataset.size;
      document.querySelectorAll(".size, .sz").forEach(b => b.setAttribute("aria-pressed", String(b === el)));
      if (pv > 0) {
        const pe = $("#pdpPrice");
        if (pe) { pe.innerHTML = priceMarkup(pp, el.dataset.size, pv); pe.classList.remove("pop"); void pe.offsetWidth; pe.classList.add("pop"); }
        const stickyPrice = $(".pdp-sticky-buy strong");
        if (stickyPrice) stickyPrice.innerHTML = priceMarkup(pp, el.dataset.size, pv);
        const ps = $("#pdpSplit"); if (ps) ps.innerHTML = splitLine(pv);
        const pb = $("#buyPrice"); if (pb) pb.textContent = money(pv);
        document.querySelectorAll(".pbuy-price").forEach(x => { x.textContent = money(pv); });
      } else {
        toast(state.lang === "ru" ? "Размер выбран. Цена для него ещё проверяется." : "Size selected. Its price is still being checked.");
      }
      const err = $("#sizeErr");
      if (err) err.hidden = true;
    } else if (action === "size-retry") {
      const product = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
      if (product && product.source === "pont") {
        product.pontVariantError = false;
        preparePontVariantData(product);
        const status = $("#pontVariantStatus");
        if (status) status.firstChild.textContent = state.lang === "ru" ? "Повторно загружаем размеры и цены с PONT…" : "Retrying PONT size and price lookup…";
      }
    } else if (action === "size-more") {
      const sizeBar = $("#pdpSizeBar");
      const product = byId[state.route.startsWith("p-") ? state.route.slice(2) : ""];
      if (product && (!Array.isArray(product.sizes) || !product.sizes.length) && product.source === "pont") {
        product.pontVariantError = false;
        preparePontVariantData(product);
        toast(state.lang === "ru" ? "Загружаем размеры с PONT…" : "Loading sizes from PONT…");
      } else if (sizeBar) {
        const expanded = sizeBar.classList.toggle("is-expanded");
        el.setAttribute("aria-expanded", String(expanded));
      }
    } else if (action === "addr-rm") {
      state.addrs.splice(Number(el.dataset.i), 1);
      state.addrSel = state.addrs.length ? 0 : -1;
      storage.set("gd_addrs", state.addrs);
      rerender();
    } else if (action === "sov-close") {
      closeSearch();
    } else if (action === "sov-g") {
      sovGender = el.dataset.g;
      drawSearch();
    } else if (action === "sov-pick") {
      doSearch(el.dataset.q);
    } else if (action === "sov-cat") {
      Object.assign(state.filters, { q: "", gender: sovGender, brand: "all", color: "all", size: "all", price: "all", tier: "all" });
      const hq = $("#q"); if (hq) hq.value = "";
      closeSearch();
      state.keepFilters = true;
      location.hash = "catalog-" + el.dataset.cat;
    } else if (action === "sov-del") {
      storage.set("gd_recent", recent().filter(x => x !== el.dataset.q));
      drawSearch();
    } else if (action === "sov-clear-all") {
      storage.set("gd_recent", []);
      drawSearch();
    } else if (action === "drawer-open") {
      e.preventDefault();
      openDrawer();
    } else if (action === "drawer-close") {
      closeDrawer();
      if (el.dataset.sort) {
        Object.assign(f, { gender: "all", brand: "all", sort: el.dataset.sort, q: "", color: "all", size: "all", price: "all", tier: "all" });
        state.keepFilters = true;
      }
    } else if (action === "promo") {
      const inp = $("#coPromo"), msg = $("#promoMsg");
      const code = String(inp.value || "").trim().toUpperCase();
      const promos = CFG.promos || {};
      const key = Object.keys(promos).find(k => k.toUpperCase() === code);
      if (!code) { state.promo = null; msg.hidden = true; }
      else if (key && promos[key] > 0) { state.promo = { code: key, pct: promos[key] }; msg.textContent = t("promo_ok", { n: promos[key] }); msg.className = "promo-msg ok"; msg.hidden = false; }
      else { state.promo = null; msg.textContent = t("promo_bad"); msg.className = "promo-msg bad"; msg.hidden = false; }
      const row = $("#promoRow");
      if (row) { row.hidden = !state.promo; row.querySelector(".cb-minus").textContent = "−" + money(promoOff()); }
      $("#coPay").textContent = money(payTotal());
    } else if (action === "add") {
      addToCart(el.dataset.id, el);
    } else if (action === "qty-up" || action === "qty-down") {
      const input = $("#pdpQty");
      if (input) input.value = String(Math.max(1, Math.min(99, (Number(input.value) || 1) + (action === "qty-up" ? 1 : -1))));
    } else if (action === "inc" || action === "dec" || action === "remove") {
      const line = state.cart[Number(el.dataset.i)];
      if (!line) return;
      if (action === "inc") line.qty += 1;
      else if (action === "dec") line.qty = Math.max(1, line.qty - 1);
      else state.cart.splice(Number(el.dataset.i), 1);
      saveCart();
      rerender();
    } else if (action === "gallery-dot") {
      const p = byId[location.hash.split("/").pop()];
      const index = Number(el.dataset.index) || 0;
      const img = $(".pdp-media img");
      if (p && img && p.images[index]) {
        img.dataset.orig = p.images[index];
        img.src = imgUrl(p.images[index], 900);
        $$(".pdp-dot").forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
      }
    } else if (action === "copy") {
      const box = $("#" + el.dataset.target);
      const msg = $("#copyMsg");
      copyText(box.textContent, () => { if (msg) msg.textContent = t("copied"); }, () => {
        const range = document.createRange();
        range.selectNodeContents(box);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        if (msg) msg.textContent = t("copy_fail");
      });
    } else if (action === "copy-val") {
      copyText(el.dataset.val, () => toast(t("copied")), () => toast(t("copy_fail")));
    } else if (action === "clear-cart") {
      state.cart = [];
      state.order = null;
      state.draft = null;
      saveCart();
      toast(t("cart_cleared"));
      navigate("catalog");
    }
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { const sh = $("#fsheet"); if (sh && !sh.hidden) { sh.hidden = true; document.body.classList.remove("noscroll"); } }
  });
  // Give the mobile bottom navigation immediate feedback while the selected view is rendered.
  document.addEventListener("click", e => {
    const tab = e.target && e.target.closest ? e.target.closest(".tab[data-tab]") : null;
    if (!tab) return;
    $$(".tab[data-tab]").forEach(item => {
      item.classList.remove("is-pending");
      if (item !== tab) item.removeAttribute("aria-current");
    });
    tab.setAttribute("aria-current", "page");
    tab.classList.add("is-pending");
  }, true);
  window.addEventListener("hashchange", () => { document.body.classList.remove("noscroll"); onRoute(); });
  renderShell();
  onRoute();

  setInterval(() => {
    document.querySelectorAll(".sum-check-note[data-since]").forEach(el => {
      if (Date.now() - +el.dataset.since >= 30000 && !el.dataset.done) {
        el.dataset.done = 1;
        el.textContent = state.lang === "ru" ? "Проверка заняла дольше обычного — менеджер подтвердит оплату в ближайшее время" : "Taking a bit longer — a manager will confirm your payment shortly";
      }
    });
  }, 1000);

  // 🎉 celebration once per order, when it really becomes paid: fireworks + pop sound + vibration
  function celebrated() { try { return JSON.parse(localStorage.getItem("gd_celebrated") || "[]"); } catch (e) { return []; } }
  function popSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ac = popSound.ac || (popSound.ac = new AC()); if (ac.state === "suspended") ac.resume();
      const play = (t0, vol) => {
        const len = Math.floor(ac.sampleRate * 0.12), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6);
        const src = ac.createBufferSource(); src.buffer = buf;
        const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 0.7;
        const g = ac.createGain(); g.gain.value = vol;
        src.connect(bp); bp.connect(g); g.connect(ac.destination); src.start(ac.currentTime + t0);
      };
      play(0, 1.4); play(0.35, 0.7); play(0.6, 0.5);
    } catch (e) {}
  }
  function fireworks(ox, oy) {
    const cv = document.createElement("canvas"); cv.className = "fw-canvas";
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; document.body.appendChild(cv);
    const cx = cv.getContext("2d"); cx.scale(dpr, dpr);
    const cols = ["#12B53C", "#BDFF14", "#3DDC62", "#FFD23F", "#FF5C8A", "#4FC3FF"];
    const parts = [];
    const burst = (x, y) => { for (let i = 0; i < 70; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 5.5;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: cols[i % cols.length], r: 2 + Math.random() * 2.5 }); } };
    if (ox != null) { burst(ox, oy); burst(ox, oy); }
    setTimeout(() => burst(W * 0.5, H * 0.3), ox != null ? 450 : 0);
    setTimeout(() => burst(W * 0.22, H * 0.22), 800); setTimeout(() => burst(W * 0.78, H * 0.26), 1100);
    setTimeout(() => burst(W * 0.5, H * 0.18), 1450);
    const t0 = performance.now();
    (function frame(now) {
      cx.clearRect(0, 0, W, H);
      parts.forEach(p => { p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.09; p.x += p.vx; p.y += p.vy; p.life -= 0.011;
        if (p.life > 0) { cx.globalAlpha = Math.max(0, p.life); cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 7); cx.fill(); } });
      if (now - t0 < 4000) requestAnimationFrame(frame); else cv.remove();
    })(t0);
  }
  function celebrate(id) {
    const list = celebrated(); if (list.includes(id)) return;
    list.push(id); try { localStorage.setItem("gd_celebrated", JSON.stringify(list.slice(-50))); } catch (e) {}
    const dot = document.querySelector('.tl-item[data-st="paid"] .tl-dot');
    let ox = null, oy = null;
    if (dot) {
      dot.scrollIntoView({ block: "center" });
      const r = dot.getBoundingClientRect(); ox = r.left + r.width / 2; oy = r.top + r.height / 2;
      const ring = document.createElement("span"); ring.className = "boom-ring";
      ring.style.left = ox + "px"; ring.style.top = oy + "px"; document.body.appendChild(ring);
      const ring2 = ring.cloneNode(); ring2.style.animationDelay = ".15s"; document.body.appendChild(ring2);
      const tag = document.createElement("span"); tag.className = "boom-tag"; tag.textContent = "Оплачено!";
      tag.style.left = (ox + 30) + "px"; tag.style.top = oy + "px"; document.body.appendChild(tag);
      dot.closest(".tl-item").classList.add("tl-boom");
      setTimeout(() => { ring.remove(); ring2.remove(); tag.remove(); }, 2200);
    }
    fireworks(ox, oy); popSound(); setTimeout(popSound, 450);
    try { navigator.vibrate && navigator.vibrate([40, 60, 40, 60, 120]); } catch (e) {}
    const box = document.querySelector(".pay-ok"); if (box) box.classList.add("pay-ok-pop");
  }
  setInterval(() => { const el = document.querySelector(".pay-ok[data-oid]"); if (el) celebrate(el.dataset.oid); }, 500);

  // owner mode: tap the GD logo 5 times quickly (works inside the claude.ai preview where you can't type #admin)
  let logoTaps = [];
  document.addEventListener("click", e => {
    if (!e.target.closest("header .logo") || !ownerAllowed()) return;
    const now = Date.now(); logoTaps = logoTaps.filter(x => now - x < 2500); logoTaps.push(now);
    if (logoTaps.length >= 5) {
      logoTaps = [];
      const on = !isOwner();
      try { on ? localStorage.setItem("gd_owner", "1") : localStorage.removeItem("gd_owner"); } catch (err) {}
      toast(on ? "Режим владельца включён ✓" : "Режим владельца выключен");
      try { navigator.vibrate && navigator.vibrate(60); } catch (err) {}
      setTimeout(() => { if (on && ORDERS.length) location.hash = "#order-" + ORDERS[0].id; rerender(); }, 300);
    }
  }, true);

  // ===== Installable app (PWA): "Установить" button, works on Android, iPhone and computers =====
  let installEvt = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; });
  window.addEventListener("appinstalled", () => { installEvt = null; const b = $("#appbar"); if (b) b.hidden = true; toast(state.lang === "ru" ? "Приложение установлено ✓" : "App installed ✓"); });
  if (window.matchMedia && matchMedia("(display-mode: standalone)").matches) { const b = $("#appbar"); if (b) b.hidden = true; }
  // Keep a versioned storefront cache; update it without deleting the active catalogue on every visit.
  if ("serviceWorker" in navigator && location.protocol === "https:" && !/claude|claudeusercontent/.test(location.hostname)) {
    navigator.serviceWorker.register("sw.js?v=23", { updateViaCache: "none" }).then(reg => reg.update()).catch(() => {});
  }
  document.addEventListener("wheel", e => {
    const n = e.target.closest && e.target.closest(".hdr-links");
    if (!n || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || n.scrollWidth <= n.clientWidth) return;
    n.scrollLeft += e.deltaY; e.preventDefault();
  }, { passive: false });
  document.addEventListener("click", async e => {
    if (!e.target.closest("#appInstall")) return;
    if (installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (er) {} installEvt = null; return; }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const ru = state.lang === "ru";
    const msg = ios
      ? (ru ? "На iPhone: нажмите «Поделиться» внизу Safari → «На экран «Домой»» → «Добавить»." : "On iPhone: tap Share in Safari → “Add to Home Screen”.")
      : (ru ? "Откройте меню браузера ⋮ → «Установить приложение» или «Добавить на главный экран». На компьютере — значок ⊕ справа в адресной строке Chrome." : "Open the browser menu ⋮ → “Install app” / “Add to Home screen”. On a computer — the ⊕ icon at the right of Chrome's address bar.");
    toast(msg);
  });
})();
