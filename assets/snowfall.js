/* AVENUE GLOBAL — gentle snowfall on the home/catalog screen. */
(() => {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let layer = null;
  let observer = null;
  const glyphs = ["❄", "❅", "✧", "·"];

  function isHomeScreen() {
    const root = document.getElementById("app");
    if (!root) return false;
    // The storefront home is rendered dynamically; watch the actual home sections
    // rather than a guessed promo selector.
    return !!root.querySelector(".ab-home-brands, .ab-category, .ab-home, [data-page='home']");
  }

  function createLayer() {
    if (layer) return;
    layer = document.createElement("div");
    layer.id = "ag-snowfall";
    layer.setAttribute("aria-hidden", "true");
    const count = Math.min(34, Math.max(20, Math.round(window.innerWidth / 22)));
    for (let i = 0; i < count; i++) {
      const flake = document.createElement("span");
      flake.className = "ag-snowflake";
      flake.textContent = glyphs[i % glyphs.length];
      flake.style.setProperty("--x", (Math.random() * 100).toFixed(2) + "%");
      flake.style.setProperty("--size", (9 + Math.random() * 10).toFixed(1) + "px");
      flake.style.setProperty("--duration", (10 + Math.random() * 12).toFixed(1) + "s");
      flake.style.setProperty("--delay", (-Math.random() * 22).toFixed(1) + "s");
      flake.style.setProperty("--drift", ((Math.random() - .5) * 90).toFixed(0) + "px");
      flake.style.setProperty("--opacity", (.35 + Math.random() * .42).toFixed(2));
      layer.appendChild(flake);
    }
    document.body.appendChild(layer);
  }

  function sync() {
    if (isHomeScreen()) createLayer();
    else if (layer) {
      layer.remove();
      layer = null;
    }
  }

  function start() {
    sync();
    // Observe body so SPA route changes and a replaced #app are both detected.
    if (observer) observer.disconnect();
    observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("pageshow", sync);
    window.addEventListener("popstate", sync);
    window.addEventListener("resize", sync, { passive: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();