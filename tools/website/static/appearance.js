// Shared by PaperMod pages, the encrypted shell and the mounted reader.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const slot = "pref-theme";
  const normalize = value => ["light", "dark"].includes(value) ? value : "auto";
  let mode = "auto";
  try { mode = normalize(localStorage.getItem(slot)); } catch {}

  const RAYS = '<path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>';
  const ICONS = {
    light: '<circle cx="12" cy="12" r="5"/>' + RAYS,
    dark: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    // Left half of the sun, right half of the moon.
    auto: '<path d="M11 7a5 5 0 0 0 0 10M11 1v2M11 21v2M4.22 4.22l1.42 1.42M1 12h2M4.22 19.78l1.42-1.42M14 3.2a9 9 0 0 1 0 17.6 12 12 0 0 0 0-17.6z"/>',
  };
  const NAMES = { auto: ["System", "跟随系统"], light: ["Light", "浅色"], dark: ["Dark", "深色"] };

  function apply() {
    const theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#000000" : "#ffffff");
    paint();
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

  function paint() {
    for (const button of document.querySelectorAll("site-appearance button")) {
      const zh = root.classList.contains("vault-open") ? root.lang === "zh" : location.pathname.startsWith("/zh/");
      const label = (zh ? "外观：" : "Appearance: ") + NAMES[mode][+zh];
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[mode] + "</svg>";
    }
  }

  customElements.define("site-appearance", class extends HTMLElement {
    connectedCallback() {
      const button = document.createElement("button");
      button.type = "button";
      button.onclick = () => {
        mode = { auto: "light", light: "dark", dark: "auto" }[mode];
        try {
          if (mode === "auto") localStorage.removeItem(slot);
          else localStorage.setItem(slot, mode);
        } catch {}
        apply();
      };
      this.replaceChildren(button);
      paint();
    }
  });
})();