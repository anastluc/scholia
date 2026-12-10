# Scholia — Visual Paper Briefings for Google Scholar Alerts

**Scholia** is a local-first, cross-agent research pipeline and visual reading studio. It fetches your **Google Scholar "Recommended articles"** emails through any AI agent's Gmail connector (Claude, Gemini / Antigravity, ChatGPT / Codex, Cursor, or IMAP), harvests openly accessible PDFs into a local SQLite database, distills each paper into a swipeable 5-card archival briefing deck, and serves a fast web studio right in your local browser.

> **Live Demo Deployment (Cloud Archive):** https://instascholar-feed-2026.web.app

---

## Distinct Design & Reading Experience

- **Crisp Cool-Neutral Light & Midnight Graphite Dark Themes** (`Space Grotesk` + `Inter` + `JetBrains Mono`) with electric cobalt accents (`#2563EB`).
- **Social Scroll Feed Experience**: Vertical infinite-scroll paper stream (inspired by X / Bluesky / social feeds without copying Instagram or InstaXiv): global top search bar, author + `@venue` header with one-click PDF badge, title/summary + `#Topic` hashtags **above** the swipeable 5-card visual deck, interactive bottom chapter pills (`1 Cover` · `2 Shift` · `3 Method` · `4 Limits` · `5 Takeaways`), and a crisp inline-count social action bar (`Like`, `Notes`, `Cite`, `Share`, `Bookmark`).
- **Full-Screen Reels Mode + Discover Grid + Bookmarks**: Swipe through papers full-screen, search with SQLite FTS5, organize collections, copy BibTeX in one click, and use keyboard shortcuts (`J`/`K`, `H`/`L`, `S`, `O`, `?`).

---

## Architecture: 4-Stage Local Pipeline

```
  Gmail Connector            Local SQLite DB             Open-Access Harvester          Local Browser Studio
 (Claude / Gemini /   ──▶    data/scholia.db     ──▶     data/pdfs/ + PyMuPDF   ──▶    http://127.0.0.1:8765
  ChatGPT / IMAP)         (dedup + FTS5 + decks)       (arXiv / OpenAlex / OA)        (Spread / Deck / Focus)
```

1. **Fetch / Ingest (`scholia fetch` / `scholia ingest`)**: Pulls Google Scholar `Recommended articles` emails via any agent Gmail connector (JSON/JSONL), `gmail` CLI, Gmail IMAP, `.eml`, or Google Takeout `.mbox`.
2. **Harvest Open-Access Papers (`scholia harvest`)**: Resolves and downloads openly accessible PDFs via arXiv, direct `[PDF]` links, **OpenAlex**, **Unpaywall**, and **Semantic Scholar**, extracting full-text abstracts, methods, findings, and quantitative metrics with PyMuPDF.
3. **Build Visual Decks (`scholia build-decks`)**: Classifies papers across academic disciplines (customizable via `data/topics.json`) and generates structured 5-card visual briefings + BibTeX citations. Supports optional LLM enrichment via `--enrich`.
4. **Browse Locally (`scholia serve --open`)**: Zero-dependency Python HTTP server serving the web UI, local SQLite REST API, and harvested local PDFs — 100% private, zero cloud accounts required.

---

## Quick Start (Try in 60 Seconds)

```bash
# 1. Clone and build the web UI once
git clone https://github.com/anastluc/scholia.git
cd scholia
cd web && npm install && npm run build && cd ..

# 2. Preview immediately with sample open-access briefings
uv run scholia demo --open
```

Your browser opens automatically at `http://127.0.0.1:8765`.

---

## Install as an Agent Skill (Claude, Gemini, ChatGPT, Cursor)

Scholia ships a standard cross-agent skill at [`skills/scholia/SKILL.md`](skills/scholia/SKILL.md):

- **Via `skills` CLI (Claude Code, Codex, Cursor, Antigravity, Gemini CLI):**
  ```bash
  npx skills add anastluc/scholia
  ```
- **Manual copy:** Copy `skills/scholia/` into your agent's skills directory:
  - Claude Code: `~/.claude/skills/scholia/`
  - Gemini / Antigravity: `~/.agents/skills/scholia/`
  - Codex / ChatGPT: `~/.codex/skills/scholia/`

Then simply ask your agent (with its Gmail connector enabled):
> *"Sync my Google Scholar recommended articles with Scholia, harvest open-access PDFs, and open the local visual briefing viewer."*

---

## CLI Reference

```bash
# Check local SQLite status and get the incremental Gmail search query
uv run scholia status

# Fetch directly via Antigravity Gmail CLI or Gmail IMAP (.env)
uv run scholia fetch --max-emails 100

# Ingest emails exported by Claude / ChatGPT / Gemini / MCP (.json, .jsonl, .eml, .mbox)
uv run scholia ingest --input data/fetched_emails.json

# Harvest openly accessible PDFs (arXiv + direct links + OpenAlex + Unpaywall)
uv run scholia harvest --limit 30

# Build or refresh 5-card visual briefing decks (optional AI enrichment JSON)
uv run scholia build-decks --extract-pdfs
uv run scholia build-decks --enrich data/enriched_decks.json

# Launch the local browser viewer
uv run scholia serve --open

# Run full pipeline end-to-end (fetch -> harvest -> build-decks -> serve)
uv run scholia run --limit 25 --open

# Migrate an existing scholar_recommendations.db cleanly
uv run scholia import-legacy --legacy-db scholar_recommendations.db --extract-pdfs
```

### Standalone Gmail IMAP Setup (Optional)

If you want to run `scholia fetch` from a terminal without an AI agent connector, create a `.env` file (gitignored):

```env
GMAIL_ADDRESS=you@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
```

---

## Optional: Cloud Deployment (Firebase Hosting + Firestore)

Scholia defaults to **100% local SQLite mode** when launched via `scholia serve`. If you also want a hosted read-anywhere cloud deployment on Firebase, copy `web/.env.example` to `web/.env.local`, fill in your Firebase web config, and run `cd web && npm run build && cd .. && npx firebase-tools deploy --only hosting`.

---

## License

MIT
