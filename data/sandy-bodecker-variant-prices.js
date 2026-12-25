/* Exact PONT size prices for eBay x Nike Dunk SB "Sandy Bodecker", product 2942282. */
(function(){
  const item=(window.GD_FEED||[]).find(p=>p.id==="pont-612174944");
  if(!item) return;
  item.sizePrices=Object.assign({},item.sizePrices||{},{"38":{"price":1877740,"currency":"UZS"},"39":{"price":2282540,"currency":"UZS"},"40":{"price":1914140,"currency":"UZS"},"41":{"price":1948720,"currency":"UZS"},"42":{"price":1965100,"currency":"UZS"},"43":{"price":2755640,"currency":"UZS"},"44":{"price":2264340,"currency":"UZS"},"45":{"price":1877740,"currency":"UZS"},"36.5":{"price":2799320,"currency":"UZS"},"37.5":{"price":1677540,"currency":"UZS"},"38.5":{"price":1950540,"currency":"UZS"},"40.5":{"price":1730320,"currency":"UZS"},"42.5":{"price":1859540,"currency":"UZS"},"44.5":{"price":1839520,"currency":"UZS"}});
  item.sizePriceMode="exact_variant";
  /* Keep the sticky purchase price in sync with the 40.5 variant shown in the verified PONT comparison. */
  const entry=item.sizePrices["40.5"], cfg=window.GD_CONFIG||{};
  const factor=Number(cfg.pontPriceFactor), roundTo=Number(cfg.roundTo)||1000;
  if(entry && factor>0) item.price=Math.ceil((Number(entry.price)*factor)/roundTo)*roundTo;
})();