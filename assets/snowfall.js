/* Gentle snow only while the AVENUE GLOBAL home screen is visible. */
(() => {
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) return;
  let layer = null;
  const flakes = ["❄", "✦", "❅"];
  function sync() {
    const homeVisible = !!document.querySelector("#app .ab-home-brands, #app .ab-category");
    if (homeVisible && !layer) {
      layer = document.createElement("div");
      layer.id = "ag-snowfall";
      layer.setAttribute("aria-hidden", "true");
      const count = window.innerWidth < 600 ? 17 : 27;
      for (let i = 0; i < count; i++) {
        const flake = document.createElement("span");
        flake.className = "ag-snowflake";
        flake.textContent = flakes[i % flakes.length];
        flake.style.setProperty("--x", (Math.random() * 100).toFixed(2) + "%");
        flake.style.setProperty("--size", (7 + Math.random() * 9).toFixed(1) + "px");
        flake.style.setProperty("--duration", (13 + Math.random() * 13).toFixed(1) + "s");
        flake.style.setProperty("--delay", (-Math.random() * 25).toFixed(1) + "s");
        flake.style.setProperty("--drift", ((Math.random() - .5) * 100).toFixed(0) + "px");
        flake.style.setProperty("--opacity", (.28 + Math.random() * .35).toFixed(2));
        layer.appendChild(flake);
      }
      document.body.appendChild(layer);
    } else if (!homeVisible && layer) {
      layer.remove();
      layer = null;
    }
  }
  const start = () => {
    sync();
    new MutationObserver(sync).observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
