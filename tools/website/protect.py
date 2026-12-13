#!/usr/bin/env python3
"""Password-protect the report pages (bugJournal) in the built site.

GitHub Pages serves static files from a public repository, so there is no server to check a password.
Each report page is therefore replaced by a small unlock page that carries the original page encrypted
(AES-256-GCM, key = PBKDF2-SHA256 of the password) and decrypts it in the browser.

Report text also leaks through feeds, the search index and list cards on other pages; those entries are
removed, and the build is refused if a link to a single report is still readable anywhere else.
The search entries that were removed are kept, gzipped and encrypted with the same key, one file per
month (<section>/search-2026-11.enc, so a daily publish only changes the current month) plus the list
of those files (<section>/search.enc); the unlocked reader searches them (static/journal.js).

Password: environment variable GADGET_SITE_PASSWORD, else "website": {"report_password": "..."} in the
repo-root config.json (never committed). No password means no publish.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import hmac
import json
import os
import re
import sys
from pathlib import Path

SECTION = "bugjournal"  # Hugo lowercases the URL of content/bugJournal
# ponytail: keep the existing salt for compatibility with published reports;
# changing it requires re-encrypting all reports.
SALT = b"gadget-site-reports-v1"
ITERATIONS = 600_000
REPORT_LINK = re.compile(r"/%s/[^/\"'<>\s]+/[^/\"'<>\s]+" % SECTION, re.IGNORECASE)  # /bugjournal/daily/2026-01-01
ARTICLE = re.compile(r"<article\b.*?</article>", re.DOTALL)
ITEM = re.compile(r"<item>.*?</item>\s*", re.DOTALL)

UNLOCK_PAGE = """<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><title>需要密码 · Password required</title>
<meta name="theme-color" content="#ffffff"><script src="/appearance.js"></script>
<link rel="manifest" href="/journal.webmanifest"><style id="lock-style">:root{--bg:#f5f5f7;--fg:#1d1d1f;--card:#fff;--line:#d2d2d7;--dim:#6e6e73}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#000;--fg:#f5f5f7;--card:#1d1d1f;--line:#424245;--dim:#a1a1a6}}
:root[data-theme=dark]{--bg:#000;--fg:#f5f5f7;--card:#1d1d1f;--line:#424245;--dim:#a1a1a6}
body{font:16px -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:radial-gradient(ellipse at top,#2585ef24,transparent 62%),var(--bg);color:var(--fg)}
site-appearance{position:absolute;right:18px;top:14px}
site-appearance select{font:inherit;font-size:14px;padding:7px 12px;color:var(--fg);background:var(--card);border:1px solid var(--line);border-radius:18px;cursor:pointer}
form{box-shadow:0 22px 80px #0001;border:1px solid var(--line);background:var(--card);padding:36px 32px 28px;border-radius:24px;max-width:320px;width:calc(100vw - 96px);text-align:center}
svg{display:block;margin:0 auto 16px}label{font-weight:600;line-height:1.5}
input,button{font:inherit;box-sizing:border-box;width:100%;padding:11px 14px;margin-top:14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--fg)}
button{background:#0071e3;color:#fff;border:0;border-radius:999px;cursor:pointer}#e{color:#e30000;min-height:1.4em;margin:12px 0 0;font-size:14px}
small{display:block;color:var(--dim);margin-top:16px;font-size:12px}
.r{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:16px;font-weight:400;font-size:13px}.r input{width:auto;margin:0}a{display:block;margin-top:8px;color:var(--dim);font-size:13px;text-decoration:none}a:hover{text-decoration:underline}</style></head>
<body><site-appearance></site-appearance><form id="f"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg>
<label for="p">私人日志 · Journals</label>
<input id="p" type="password" autocomplete="current-password" autofocus required>
<label class="r"><input id="r" type="checkbox">在这台设备上记住 · Remember this device</label>
<button>解锁 · Unlock</button><small>不记住时，闲置 15 分钟后锁定 · Otherwise locks after 15 min idle</small><p id="e" role="alert"></p><a id="h" href="/">← 回到首页 · Back to site</a></form>
<script>
const form=document.getElementById("f");try{if(localStorage.getItem("journal-remember"))form.hidden=true}catch{}
if(location.pathname.startsWith("/zh/"))document.getElementById("h").href="/zh/";
const DATA="__DATA__",SALT="__SALT__",ITER=__ITER__,SLOT="report-key";
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
</script><script src="/journal.js" defer></script></body></html>
"""


def configured_password() -> str:
    password = os.environ.get("GADGET_SITE_PASSWORD", "")
    if not password:
        path = Path(os.environ.get("GADGET_CONFIG") or Path(__file__).resolve().parents[2] / "config.json")
        try:
            password = json.loads(path.read_text(encoding="utf-8")).get("website", {}).get("report_password", "")
        except (OSError, ValueError, AttributeError):
            password = ""
    return str(password)


def derive_key(password: str) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), SALT, ITERATIONS)


def encrypt(key: bytes, plain: bytes) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    # The nonce depends on the content, so an unchanged page encrypts to the same bytes (no churn in the
    # published repository) and two different pages never share a nonce.
    nonce = hmac.new(hashlib.sha256(key + b"nonce").digest(), plain, "sha256").digest()[:12]
    return nonce + AESGCM(key).encrypt(nonce, plain, None)


def decrypt(key: bytes, data: bytes) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(key).decrypt(data[:12], data[12:], None)


def unlock_page(key: bytes, plain: bytes) -> str:
    return (UNLOCK_PAGE.replace("__DATA__", base64.b64encode(encrypt(key, plain)).decode())
            .replace("__SALT__", base64.b64encode(SALT).decode()).replace("__ITER__", str(ITERATIONS)))


def write_search_index(section: Path, key: bytes, entries: list) -> None:
    months: dict[str, list] = {}
    for entry in entries:  # .../daily/2026-11-29/ -> 2026-11; weekly (2026-w46) and yearly reports -> 2026
        name = str(entry.get("permalink", "")).rstrip("/").rsplit("/", 1)[-1]
        found = re.search(r"\d{4}(-\d{2})?(?!\d)", name)
        months.setdefault(found.group() if found else "other", []).append(entry)
    files = []
    for month, group in sorted(months.items()):
        files.append(f"search-{month}.enc")
        packed = gzip.compress(json.dumps(group, ensure_ascii=False).encode("utf-8"), mtime=0)  # mtime=0: same input, same bytes
        (section / files[-1]).write_bytes(encrypt(key, packed))
    (section / "search.enc").write_bytes(encrypt(key, json.dumps(files).encode("utf-8")))


def protect(public: Path, password: str) -> int:
    """Encrypt every report page under ``public``; return how many. Raises if report text could still be read."""
    sections = [p for p in public.rglob("*") if p.is_dir() and p.name.lower() == SECTION]
    if not sections:
        return 0
    if not password:
        raise RuntimeError('没有设置报告密码：在 gadget 的 config.json 里加 "website": {"report_password": "你的密码"}，'
                           "或设置环境变量 GADGET_SITE_PASSWORD。未加密的报告不会发布。")
    key = derive_key(password)
    count = 0
    for section in sections:
        for path in section.rglob("*"):
            if path.suffix == ".html":
                path.write_text(unlock_page(key, path.read_bytes()), encoding="utf-8")
                count += 1
            elif path.suffix in (".xml", ".json"):  # feeds of the section repeat the report text
                path.unlink()
    inside = lambda p: any(s in p.parents for s in sections)
    drop = lambda pattern, text: pattern.sub(lambda m: "" if REPORT_LINK.search(m.group()) else m.group(), text)
    for path in public.rglob("*"):
        if path.suffix not in (".html", ".xml", ".json") or inside(path) or ".git" in path.parts:
            continue
        text = path.read_text(encoding="utf-8")
        if path.name == "sitemap.xml":
            text = re.sub(r"<url\b.*?</url>", lambda m: "" if "/bugjournal/" in m[0].lower() else m[0],
                          text, flags=re.DOTALL)
            if "/bugjournal/" in text.lower():
                raise RuntimeError(f"{path} still contains journal links")
            path.write_text(text, encoding="utf-8")
            continue
        if not REPORT_LINK.search(text):
            continue
        if path.suffix == ".json":  # PaperMod search index: a list of pages
            entries = json.loads(text)
            private, visible = [], []
            for entry in entries:
                if REPORT_LINK.search(str(entry.get("permalink", ""))):
                    private.append(entry)
                elif not REPORT_LINK.search(json.dumps(entry)):
                    visible.append(entry)
            text = json.dumps(visible, ensure_ascii=False)
            for section in sections:
                if section.parent == path.parent:
                    write_search_index(section, key, private)
        else:
            text = drop(ITEM if path.suffix == ".xml" else ARTICLE, text)
        if REPORT_LINK.search(text):
            raise RuntimeError(f"{path} 里还能读到指向单篇报告的内容，已停止发布。")
        path.write_text(text, encoding="utf-8")
    return count


if __name__ == "__main__":
    try:
        print(f" -- 已加密 {protect(Path(sys.argv[1]), configured_password())} 个报告页面")
    except RuntimeError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        sys.exit(1)
