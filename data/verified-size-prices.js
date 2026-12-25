// Browser-observed PONT size prices for one verified product.
// Prices are source PONT UZS values; the storefront applies its configured price factor.
(function () {
  var url = "https://pont.uz/product/1237506";
  var prices = {
    "35.5": 3731060, "36.5": 3756540, "38.5": 1701200,
    "39": 1748520, "40": 1624760, "40.5": 1624760,
    "41": 1582900, "42": 1579260, "42.5": 1519200,
    "43": 1579260, "44": 1586540, "44.5": 1548320,
    "45": 1575620, "45.5": 1748520, "46": 1670260,
    "47": 2251600, "47.5": 1704840, "48.5": 2246140,
    "49.5": 2240680
  };
  var feed = window.GD_FEED;
  if (!Array.isArray(feed)) return;
  var item = feed.find(function (x) { return x && x.sourceUrl === url; });
  if (!item) return;
  item.sizePrices = Object.assign({}, item.sizePrices || {});
  Object.keys(prices).forEach(function (size) {
    if ((item.sizes || []).map(String).indexOf(size) !== -1) {
      item.sizePrices[size] = { price: prices[size], currency: "UZS" };
    }
  });
  item.sizePriceMode = "exact_variant";
})();
