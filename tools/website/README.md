# tools/website

Hugo blog and the script that publishes it. Deep guide: [AGENTS.md](AGENTS.md).

## Hugo roots

`config.yml`, `content/`, `layouts/`, `static/`, `archetypes/`, `assets/`.

A human page has no `gadget_generated: true` marker. Generated pages carry that marker. The pipeline will not overwrite a human page.

## Markdown and mathematics

Use `\(x + y\)` for inline math and `\[...\]` or `$$...$$` for display math. Hugo renders formulas to native MathML at build time; no browser script is required. A single `$` remains ordinary text so dollar prices cannot consume surrounding Markdown. Keep a blank line between headings and tables or lists.

## Private journals

Open **Journal** in the navigation or press `g` then `j`. The encrypted reader opens
the last unfinished entry or the latest daily report. Use `/` for search, the left
and right arrows to move between reports of the same period, and `Esc` to lock.
**Browse** or `[` toggles the sidebar. On mobile it switches between reading
and the calendar. The section menu above the text jumps to a heading, and
search results highlight the first matching term in the report when available.
Use **Aa** to adjust font, size, line spacing and column width. These preferences
are shared by both languages. Reading position follows the visible paragraph
when you change the layout.

The browser holds the key in memory until you lock, leave, reload, or spend 15
minutes idle. Tick **Remember this device** on the unlock page (off by default)
to skip the password on that browser: the key is then kept in IndexedDB as a
non-extractable key, there is no idle lock, and **Lock** or `Esc` forgets the
device. Use it only on a device that is yours. Reading progress is encrypted locally. Search loads encrypted
monthly files on demand when a query is entered. The public repository still
shows dated paths even though the sitemap omits them.

A plain Hugo build contains readable reports. Keep it private. To test the
reader, build into an empty temporary destination, run `protect.py` against
that directory, then serve the protected directory on loopback. The reader
requires a secure browser context (HTTPS or loopback).

## Pipeline

`update.sh` (macOS, Linux, Git Bash) and `update.ps1` (Windows) run compression, translation, preflight, the Hugo build, and the push.

Python scripts next to them: `compress_image.py`, `compress_video.py`, `translate_content.py`, `translate_site_batch.py`, `preflight_check.py`, `publish.py`, `generated_paths.py`.

## public/

`public/` is a separate git repo (`tzj2006/tzj2006.github.io`). The update scripts commit and push it. Do not commit into `public/` from this repo.

## Where new files go

- A hand-written page: `content/`, without `gadget_generated: true`. Bilingual pages are `file.md` and `file.zh.md`.
- Layouts: `layouts/`. Theme CSS: `assets/`. Files Hugo copies unchanged: `static/`. New content types: `archetypes/`.
- A pipeline step: a script beside `update.sh`, called from `update.sh` and `update.ps1`.
