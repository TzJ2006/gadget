// Shared by PaperMod pages, the encrypted shell and the mounted reader.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const slot = "pref-theme";
  const normalize = value => ["light", "dark"].includes(value) ? value : "auto";
  let mode = "auto";
  try { mode = normalize(localStorage.getItem(slot)); } catch {}

  function apply() {
    const theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#000000" : "#ffffff");
    for (const select of document.querySelectorAll("site-appearance select")) select.value = mode;
  }
  apply();
  system.addEventListener("change", apply);
  addEventListener("storage", event => {
    if (event.key !== slot && event.key !== null) return;
    mode = normalize(event.newValue);
    apply();
  });
  addEventListener("pageshow", event => {
    if (event.persisted) {
      try { mode = normalize(localStorage.getItem(slot)); } catch {}
    }
    apply();
  });

  customElements.define("site-appearance", class extends HTMLElement {
    connectedCallback() {
      const zh = root.classList.contains("vault-open") ? root.lang === "zh" : location.pathname.startsWith("/zh/");
      const select = document.createElement("select");
      select.setAttribute("aria-label", zh ? "外观" : "Appearance");
      select.add(new Option(zh ? "跟随系统" : "System", "auto"));
      select.add(new Option(zh ? "浅色" : "Light", "light"));
      select.add(new Option(zh ? "深色" : "Dark", "dark"));
      select.value = mode;
      select.onchange = () => {
        mode = normalize(select.value);
        try {
          if (mode === "auto") localStorage.removeItem(slot);
          else localStorage.setItem(slot, mode);
        } catch {}
        apply();
      };
      this.replaceChildren(select);
    }
  });
})();