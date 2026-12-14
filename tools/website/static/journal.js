// Loaded only by protect.py's encrypted shell. Never execute scripts from a report.
(() => {
  const $ = selector => document.querySelector(selector);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const idle = 15 * 60 * 1000;
  let key, expires, locked = false, generation = 0, current, rows, base, searchIndex, timer;
  const chinese = () => base.startsWith("/zh/");
  const label = (en, zh) => chinese() ? zh : en;
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("journal-lock") : null;
  try { localStorage.removeItem(SLOT); } catch {} // Retire the old persistent key.

  // "Remember on this device" (off by default): the non-extractable key object is kept in IndexedDB, so
  // this site's scripts can decrypt with it but its bytes can never be read back. A remembered device has
  // no idle lock; Lock or Esc forgets it. FLAG only tells the unlock page to keep the form out of sight.
  const FLAG = "journal-remember";
  let remembered = false;
  function store(mode, run) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("journal", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("keys");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("keys", mode), request = run(tx.objectStore("keys"));
        tx.oncomplete = () => { open.result.close(); resolve(request.result); };
        tx.onerror = tx.onabort = () => reject(tx.error);
      };
    });
  }
  async function forget() {
    remembered = false;
    try { localStorage.removeItem(FLAG); } catch {}
    try { await store("readwrite", keys => keys.delete("key")); } catch {}
  }
  // The key is gone from this device before other tabs are told to lock, so none of them can reopen with it.
  const userLock = () => forget().then(() => lock());
  function lock(notify = true) {
    if (locked) return;
    locked = true;
    generation++;
    headings = [];
    positions.clear();
    clearTimeout(saving);
    clearTimeout(timer);
    if (notify) channel?.postMessage("lock");
    key = current = rows = searchIndex = null;
    document.body.replaceChildren();
    location.reload();
  }
  if (channel) channel.onmessage = () => { if (key) lock(false); };
  function resetIdle() {
    if (!key || locked || remembered) return;
    if (expires && Date.now() >= expires) return lock();
    expires = Date.now() + idle;
    clearTimeout(timer);
    timer = setTimeout(lock, idle);
  }
  for (const event of ["pointerdown", "keydown", "scroll", "touchmove"]) {
    document.addEventListener(event, resetIdle, {capture:true, passive:true});
  }
  addEventListener("pagehide", () => {
    if (key) {
      document.body.replaceChildren();
      locked = true;
      key = rows = current = searchIndex = null;
    }
  });
  addEventListener("pageshow", e => { if (e.persisted && locked) location.reload(); });
  document.addEventListener("visibilitychange", () => { if (key && Date.now() >= expires) lock(); });

  async function decrypt(data, secret = key) {
    return crypto.subtle.decrypt({name:"AES-GCM", iv:data.slice(0,12)}, secret, data.slice(12));
  }
  async function fetchData(path) {
    const response = await fetch(path, {credentials:"omit", referrerPolicy:"no-referrer"});
    if (!response.ok) throw Error(response.status);
    return response;
  }
  async function page(path) {
    const html = await (await fetchData(path)).text();
    const data = html.match(/const DATA="([A-Za-z0-9+/=]+)"/);
    if (!data) throw Error("Expected encrypted page");
    return decoder.decode(await decrypt(bytes(data[1])));
  }
  const parse = html => new DOMParser().parseFromString(html, "text/html");
  const pathOf = url => new URL(url, location.href).pathname;
  function link(row, text) {
    const a = document.createElement("a");
    a.href = row.pathname;
    a.textContent = text;
    return a;
  }

  const smallScreen = matchMedia("(max-width:760px)");
  const defaults = {size:"18", font:"sans", spacing:"1.8", width:"680"};
  let headings = [], positions = new Map(), saving;
  const topEdge = () => $("#reading-tools").getBoundingClientRect().bottom + 16;
  function position() {
    const reader = $("#reader");
    const fraction = reader.scrollTop / Math.max(1, reader.scrollHeight - reader.clientHeight);
    const blocks = $("#entry .post-content")?.children;
    if (!blocks || fraction <= 0 || fraction >= .99) return {fraction};
    // Locate the first visible paragraph without scanning the whole report on scroll.
    const top = topEdge();
    let lo = 0, hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (blocks[mid].getBoundingClientRect().bottom <= top) lo = mid+1;
      else hi = mid;
    }
    const rect = blocks[lo]?.getBoundingClientRect();
    if (!rect?.height || (lo === 0 && rect.top > top)) return {fraction};
    return {fraction, block:lo, offset:(top-rect.top)/rect.height};
  }
  function restore(saved) {
    const reader = $("#reader");
    const block = $("#entry .post-content")?.children[saved?.block];
    if (block) {
      const rect = block.getBoundingClientRect();
      reader.scrollTop += rect.top - topEdge() + rect.height*saved.offset;
    } else reader.scrollTop = (reader.scrollHeight-reader.clientHeight) * (saved?.fraction || 0);
    updateProgress();
  }
  function displayShelf(show) {
    const vault = $("#vault"), button = $("#browse");
    const mobile = smallScreen.matches;
    const saved = !mobile && current && $("#reader").clientHeight && position();
    vault.classList.toggle("browsing", mobile && show);
    vault.classList.toggle("focused", !mobile && !show);
    button.setAttribute("aria-expanded",show);
    button.textContent = mobile && show ? label("Read","阅读") : label("Browse","日志");
    if (saved) restore(saved);
  }
  smallScreen.addEventListener("change", () => { if ($("#vault")) displayShelf(!smallScreen.matches); });

  function setupReading() {
    const panel = $("#typography"), fields = [...panel.querySelectorAll("[data-pref]")];
    let prefs = {...defaults};
    try { Object.assign(prefs, JSON.parse(localStorage.getItem("journal-type"))); } catch {}
    function apply(save) {
      const saved = current && $("#reader").clientHeight && position();
      const paper = $("#paper");
      for (const field of fields) {
        const name = field.dataset.pref;
        field.value = prefs[name];
        if (!field.value) field.value = defaults[name];
        prefs[name] = field.value;
      }
      paper.style.setProperty("--reading-size",prefs.size+"px");
      paper.style.setProperty("--reading-width",prefs.width+"px");
      paper.style.setProperty("--reading-leading",prefs.spacing);
      paper.dataset.font = prefs.font;
      $("#size-value").value = prefs.size+" px";
      if (save) {
        try { localStorage.setItem("journal-type", JSON.stringify(prefs)); } catch {}
      }
      if (saved) restore(saved);
    }
    for (const field of fields) field.oninput = () => {
      prefs[field.dataset.pref] = field.value;
      apply(true);
    };
    $("#reset-reading").onclick = () => { prefs = {...defaults}; apply(true); };
    apply(false);
    displayShelf(!smallScreen.matches);
  }

  function outline(article) {
    const menu = $("#chapters"), content = article.querySelector(".post-content");
    const title = article.querySelector(".post-title");
    menu.replaceChildren(new Option(label("Contents · Top","章节 · 回到开头"),"0"));
    headings = [...article.querySelectorAll(".post-content :is(h2,h3)")];
    for (const [i,h] of headings.entries()) {
      const text = h.textContent.replace(/#\s*$/,"").trim();
      menu.add(new Option((h.tagName === "H3" ? "　· " : "")+text, i+1));
    }
    menu.onchange = () => {
      const heading = headings[menu.selectedIndex-1];
      if (heading) heading.scrollIntoView({block:"start"});
      else $("#reader").scrollTop = 0;
      $("#reader").focus({preventScroll:true});
    };
    if (headings.length) article.querySelector("details.toc")?.remove();
    if (!title || !content) return;
    const text = content.textContent;
    const han = (text.match(/\p{Script=Han}/gu) || []).length;
    const words = (text.match(/[a-z0-9]+/gi) || []).length;
    const minutes = Math.max(1,Math.round(han/400 + words/225));
    const meta = document.createElement("p");
    meta.className = "entry-caption";
    const kind = current.dataset.kind;
    const period = {daily:["Daily","日报"],weekly:["Weekly","周报"],monthly:["Monthly","月报"],yearly:["Yearly","年报"]}[kind];
    meta.textContent = [period && label(...period), !title.textContent.includes(current.dataset.date) && current.dataset.date,
      minutes + label(" min read"," 分钟阅读")].filter(Boolean).join("   ·   ");
    title.before(meta);
  }
  function updateProgress() {
    const reader = $("#reader");
    if (!reader?.clientHeight) return;
    const fraction = Math.min(1, Math.max(0,reader.scrollTop / Math.max(1,reader.scrollHeight-reader.clientHeight)));
    $("#reader progress").value = fraction;
    $("#percentage").textContent = Math.round(fraction*100)+"%";
    const top = topEdge()+30;
    let lo = 0, hi = headings.length;
    while (lo < hi) {
      const mid = (lo+hi) >> 1;
      if (headings[mid].getBoundingClientRect().top <= top) lo = mid+1;
      else hi = mid;
    }
    if (document.activeElement !== $("#chapters")) $("#chapters").selectedIndex = lo;
  }
  async function bookmark() {
    try {
      const data = localStorage.getItem("journal-position");
      if (!data) return;
      const saved = JSON.parse(decoder.decode(await decrypt(bytes(data))));
      const row = rows.find(r => r.pathname === saved.path);
      if (row && saved.fraction > .01 && saved.fraction < .99) {
        if (!positions.has(row.pathname)) positions.set(row.pathname,saved);
        $("#resume").replaceChildren(link(row, label("Continue · ", "续读 · ") + row.dataset.date));
        return row;
      }
    } catch {} // A changed password or disabled storage does not block reading.
  }
  function progress() {
    if (!$("#reader")?.clientHeight || !current) return;
    updateProgress();
    clearTimeout(saving);
    saving = setTimeout(async () => {
      if (!key || !current || !$("#reader")?.clientHeight) return;
      try {
        const path = current.pathname, saved = position();
        positions.set(path,saved);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plain = encoder.encode(JSON.stringify({path, ...saved}));
        const encrypted = await crypto.subtle.encrypt({name:"AES-GCM",iv}, key, plain);
        localStorage.setItem("journal-position", btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted))));
      } catch {}
    }, 180);
  }
  function findPassage(article, term) {
    const body = article.querySelector(".post-content");
    if (!term || !body) return;
    const walker = document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest("style,button,svg")) continue;
      const i = node.data.toLowerCase().indexOf(term);
      if (i < 0) continue;
      const mark = document.createElement("mark");
      const match = node.splitText(i);
      match.splitText(term.length);
      match.replaceWith(mark);
      mark.append(match);
      mark.scrollIntoView({block:"center"});
      break;
    }
  }
  function calendar(month) {
    const grid = $("#calendar");
    grid.replaceChildren();
    const days = rows.filter(r => r.dataset.kind === "daily");
    const months = [...new Set(days.map(r => r.dataset.date.slice(0,7)))].sort();
    if (!months.length) return;
    const select = document.createElement("select");
    select.setAttribute("aria-label", label("Month","月份"));
    for (const m of months) select.add(new Option(m, m));
    select.value = months.includes(month) ? month : months.at(-1);
    select.onchange = () => calendar(select.value);
    grid.append(select);
    const [year, number] = select.value.split("-").map(Number);
    for (const d of label("MTWTFSS","一二三四五六日")) {
      const day = document.createElement("small");
      day.textContent = d;
      grid.append(day);
    }
    for (let i = 1; i <= new Date(year, number, 0).getDate(); i++) {
      const row = days.find(r => r.dataset.date === select.value + "-" + String(i).padStart(2,"0"));
      const item = row ? link(row, i) : document.createElement("span");
      item.textContent = i;
      if (i === 1) item.style.gridColumnStart = (new Date(year,number-1,1).getDay()+6)%7+1;
      if (row && row === current) item.setAttribute("aria-current","date");
      grid.append(item);
    }
  }
  function filter(kind) {
    $("#calendar").hidden = kind !== "daily";
    for (const b of document.querySelectorAll("#periods button")) b.setAttribute("aria-pressed", b.dataset.kind === kind);
    for (const row of rows) row.hidden = row.dataset.kind !== kind;
    let first = true;
    for (const group of document.querySelectorAll(".journal-month")) {
      group.hidden = !group.querySelector("a:not([hidden])");
      group.open = !group.hidden && (first || group.contains(current));
      if (!group.hidden) first = false;
    }
    $("#journal-note").textContent = first ? label("No entries yet","暂无日志") : "";
  }
  function week(date) {
    const d = new Date(date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
    const year = d.getUTCFullYear();
    const n = Math.ceil(((d-Date.UTC(year,0,1))/86400000+1)/7);
    return year+"-w"+String(n).padStart(2,"0");
  }
  function navigate() {
    const {kind,date,slug} = current.dataset;
    const same = rows.filter(r => r.dataset.kind === kind);
    const i = same.indexOf(current);
    const nav = $("#adjacent"), related = $("#related");
    nav.replaceChildren();
    const step = $("#step");
    step.replaceChildren();
    for (const [neighbor,arrow,name] of [[same[i+1],"‹",label("Older","上一篇")],[same[i-1],"›",label("Newer","下一篇")]]) {
      if (!neighbor) continue;
      const a = link(neighbor,arrow);
      a.title = name+" · "+neighbor.dataset.date;
      a.setAttribute("aria-label",a.title);
      step.append(a);
    }
    related.replaceChildren();
    if (same[i+1]) nav.append(link(same[i+1], label("← Older","← 上一篇")));
    if (same[i-1]) nav.append(link(same[i-1], label("Newer →","下一篇 →")));
    for (const row of rows) {
      const type = row.dataset.kind;
      if (type === kind) continue;
      if ((type === "weekly" && kind === "daily" && row.dataset.slug.startsWith(week(date))) ||
          (type === "monthly" && kind !== "yearly" && row.dataset.slug.startsWith(date.slice(0,7))) ||
          (type === "yearly" && row.dataset.slug.startsWith(date.slice(0,4))) ||
          (kind === "weekly" && type === "daily" && slug.startsWith(week(row.dataset.date)))) {
        related.append(link(row, row.dataset.slug.replace(/-(daily|weekly|monthly|yearly)$/, "").toUpperCase()));
      }
    }
  }
  async function read(row, html, push = true, term = "") {
    const token = ++generation;
    if (smallScreen.matches) displayShelf(false);
    if (current && $("#reader").clientHeight) positions.set(current.pathname,position());
    clearTimeout(saving);
    if (!row) {
      $("#entry").textContent = label("No entries yet","暂无日志");
      return;
    }
    try {
      const doc = parse(html || await page(row.pathname));
      if (token !== generation || locked) return;
      const article = doc.querySelector(".post-single");
      if (!article) throw Error("No article");
      // The usage card ships its own stylesheet right before it; every other inline sheet is dropped.
      article.querySelectorAll("script,style:not(:has(+ .usage-card)),iframe,object,embed,.post-footer,.post-meta,.breadcrumbs").forEach(el => el.remove());
      for (const el of article.querySelectorAll("*")) {
        for (const attr of [...el.attributes]) {
          if (/^on/i.test(attr.name) || /^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name);
        }
      }
      if (navigator.clipboard) {
        for (const code of article.querySelectorAll("pre > code")) {
          const copy = document.createElement("button");
          copy.className = "copy-snippet";
          copy.textContent = label("Copy","复制");
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(code.textContent);
              copy.textContent = label("Copied","已复制");
            } catch { copy.textContent = label("Copy failed","复制失败"); }
            setTimeout(() => copy.textContent = label("Copy","复制"),1500);
          };
          code.after(copy);
        }
      }
      current?.removeAttribute("aria-current");
      current = row;
      current.setAttribute("aria-current","page");
      $("#entry").replaceChildren(article);
      outline(article);
      $("#reader").focus({preventScroll:true});
      if (push && location.pathname !== row.pathname) history.pushState(null,"",row.pathname);
      const query = $("#journal-search").value.trim();
      const message = $("#journal-note").textContent;
      filter(row.dataset.kind);
      if (query) $("#journal-note").textContent = message;
      calendar(row.dataset.date.slice(0,7));
      if (query) $("#calendar").hidden = true;
      navigate();
      restore(positions.get(row.pathname));
      findPassage(article,term);
      if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    } catch {
      if (!locked && token === generation) {
        current = null;
        headings = [];
        $("#chapters").replaceChildren();
        $("#step").replaceChildren();
        $("#entry").textContent = label("Unable to open this entry. Try again.","打开失败，请重试。");
        $("#related").replaceChildren();
        $("#adjacent").replaceChildren();
      }
    }
  }

  // Monthly encrypted shards are requested only on first search, with bounded concurrency.
  async function index(root) {
    async function open(name) {
      const data = await (await fetchData(root + name)).arrayBuffer();
      return decrypt(new Uint8Array(data));
    }
    const files = JSON.parse(decoder.decode(await open("search.enc"))).reverse();
    const entries = [];
    for (let i=0; i<files.length; i+=4) {
      if (locked || root !== base) return [];
      const groups = await Promise.all(files.slice(i,i+4).map(async name => {
        const stream = new Blob([await open(name)]).stream().pipeThrough(new DecompressionStream("gzip"));
        return new Response(stream).json();
      }));
      for (const e of groups.flat()) entries.push({...e, text:(e.title+" "+e.permalink+" "+e.content).toLowerCase()});
    }
    return entries;
  }
  async function search() {
    const box = $("#journal-search"), note = $("#journal-note"), out = $("#journal-results");
    const typed = box.value.trim(), words = typed.toLowerCase().split(/\s+/);
    $("#journal-timeline").hidden = $("#periods").hidden = !!typed;
    $("#calendar").hidden = !!typed || !$('#periods [data-kind=daily][aria-pressed=true]');
    out.replaceChildren();
    note.textContent = "";
    if (!typed) return;
    note.textContent = label("Searching…","搜索中…");
    try {
      const entries = await (searchIndex ??= index(base));
      if (!box.isConnected || box.value.trim() !== typed) return;
      const hits = entries.filter(e => words.every(w => e.text.includes(w)));
      for (const e of hits.slice(0,50)) {
        const at = Math.max(0,e.content.toLowerCase().indexOf(words[0])-35);
        const a = link({pathname:pathOf(e.permalink)},e.title);
        a.appendChild(document.createElement("small")).textContent = e.content.slice(at,at+125);
        out.append(a);
      }
      note.textContent = hits.length + label(" results"," 篇") + (hits.length>50 ? label(" · first 50"," · 前 50 篇") : "");
    } catch {
      if (box.isConnected) {
        searchIndex = null;
        note.textContent = label("Search unavailable. Retry later.","索引加载失败，请稍后重试。");
      }
    }
  }

  async function mount(path, initial) {
    const root = path.startsWith("/zh/") ? "/zh/bugjournal/" : "/bugjournal/";
    const doc = parse(path === root && initial ? initial : await page(root));
    const vault = doc.querySelector("#vault");
    if (!vault || locked) throw Error("No journal directory");
    if ($("#lock-style")) {
      const css = doc.querySelector('link[rel~="stylesheet"][href*="assets/css/stylesheet"]');
      await new Promise((resolve,reject) => {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = pathOf(css.href);
        style.onload = resolve;
        style.onerror = reject;
        document.head.append(style);
      });
      $("#lock-style").remove();
      document.documentElement.classList.add("vault-open");
    }
    base = root;
    clearTimeout(saving);
    headings = [];
    current = searchIndex = null;
    document.title = label("Journals","工作日志");
    document.documentElement.lang = label("en","zh");
    document.body.replaceChildren(vault);
    rows = [...vault.querySelectorAll(".journal-month a")].sort((a,b) => b.dataset.date.localeCompare(a.dataset.date));
    $("#reader").onscroll = progress;
    $("#journal-search").oninput = search;
    setupReading();
    $("#browse").onclick = () => displayShelf($("#browse").getAttribute("aria-expanded") !== "true");
    $("#language").onclick = async () => {
      const active = current?.pathname || location.pathname;
      const next = chinese() ? active.slice(3) : "/zh"+active;
      if (current && $("#reader").clientHeight) {
        const saved = position();
        positions.set(active,saved);
        positions.set(next,{fraction:saved.fraction});
      }
      const focus = vault.classList.contains("focused");
      try {
        await mount(next);
        if (focus) displayShelf(false);
        history.pushState(null,"",current?.pathname || base);
      } catch { if (!locked) $("#journal-note").textContent = label("Translation unavailable","译文暂不可用"); }
    };
    for (const b of vault.querySelectorAll("#periods button")) b.onclick = () => filter(b.dataset.kind);
    const saved = await bookmark();
    const direct = rows.find(r => r.pathname === path);
    const kind = path.slice(root.length).split("/")[0] || "daily";
    const target = direct || (path === root && saved) || rows.find(r => r.dataset.kind === kind) ||
      (path === root ? rows[0] : null);
    if (!target) {
      filter(kind);
      calendar();
    }
    await read(target, direct && initial, false);
  }

  document.addEventListener("click", e => {
    if (!key) return;
    if (!e.target.closest("#typography") && $("#typography")) $("#typography").open = false;
    if (e.target.closest(".journal-lock")) return userLock();
    const a = e.target.closest("a");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.getAttribute("href").startsWith("#")) return;
    const row = rows.find(r => r.pathname === a.pathname);
    if (row && a.origin === location.origin && !a.hash) {
      e.preventDefault();
      const term = a.closest("#journal-results") ? $("#journal-search").value.trim().toLowerCase().split(/\s+/)[0] : "";
      read(row,null,true,term);
    }
  });
  document.addEventListener("keydown", e => {
    if (!$("#vault") || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.isComposing || e.keyCode === 229) return; // Esc here only cancels the input method's candidates
    if (e.key === "Escape" && $("#typography").open) {
      $("#typography").open = false;
      return $("#typography summary").focus();
    }
    const field = e.target.closest("input,textarea,select,[contenteditable]");
    if (e.key === "Escape" && field) { // Esc while typing leaves the field (and clears the search); it never locks
      e.preventDefault();
      if (field.id === "journal-search" && field.value) {
        field.value = "";
        search();
      }
      return field.blur();
    }
    if (e.key === "Escape") return userLock();
    if (field) return;
    if (e.key === "[") {
      $("#browse").click();
      if ($("#reader").clientHeight) $("#reader").focus({preventScroll:true});
    }
    if (e.key === "/") {
      e.preventDefault();
      $("#typography").open = false;
      displayShelf(true);
      $("#journal-search").focus();
    }
    if (current && ["ArrowLeft","ArrowRight"].includes(e.key)) {
      const same = rows.filter(r => r.dataset.kind === current.dataset.kind);
      const row = same[same.indexOf(current)+(e.key === "ArrowLeft" ? 1 : -1)];
      if (row) read(row);
    }
  });
  addEventListener("popstate", () => {
    if (!key || location.pathname === current?.pathname || (location.pathname === base && location.hash)) return;
    const row = rows.find(r => r.pathname === location.pathname);
    if (row) read(row,null,false);
    else mount(location.pathname).catch(() => lock(false));
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    $("#e").textContent = "正在打开 · Opening…";
    try {
      const material = await crypto.subtle.importKey("raw",encoder.encode($("#p").value),"PBKDF2",false,["deriveKey"]);
      const secret = await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt:bytes(SALT),iterations:ITER},
        material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const html = decoder.decode(await decrypt(bytes(DATA),secret));
      $("#p").value = "";
      key = secret;
      if ($("#r").checked) {
        try {
          await store("readwrite", keys => keys.put(secret, "key"));
          localStorage.setItem(FLAG, "1");
          remembered = true;
        } catch {} // No storage (private window): this tab still opens, it just is not remembered.
      }
      resetIdle();
      await mount(location.pathname,html);
    } catch {
      if (!$("#e")) return lock(false);
      $("#e").textContent = key ? "目录加载失败 · Unable to load library" : "密码错误或无法解密 · Unable to decrypt";
      key = null;
      clearTimeout(timer);
      button.disabled = false;
    }
  };
  (async () => { // A remembered device opens without the form.
    try { if (!localStorage.getItem(FLAG)) return; } catch { return; }
    let html;
    try {
      const saved = await store("readonly", keys => keys.get("key"));
      html = decoder.decode(await decrypt(bytes(DATA), saved));
      key = saved;
      remembered = true;
    } catch { // No key, or the password changed since: ask again.
      await forget();
      form.hidden = false;
      return;
    }
    try {
      await mount(location.pathname, html);
    } catch {
      if (!$("#e")) return lock(false);
      key = null;
      remembered = false;
      form.hidden = false;
      $("#e").textContent = "目录加载失败 · Unable to load library";
    }
  })();
})();
