---
name: scholia
description: Fetch Google Scholar "Recommended articles" alert emails via any Gmail connector (Claude, Gemini, ChatGPT, Antigravity, MCP, or IMAP), harvest openly accessible paper PDFs into a local SQLite database, distill 5-card visual paper briefings, and launch the local browser viewer. Use whenever the user asks to sync, fetch, harvest, or browse their Google Scholar recommended papers visually.
---

# Scholia — Google Scholar Visual Briefing Pipeline

Turn any researcher's **Google Scholar "Recommended articles"** emails into a private, local SQLite library of harvested open-access PDFs and interactive 5-card visual paper briefings served in the user's local browser.

Works with **any AI agent** (Claude, Gemini / Antigravity, ChatGPT / Codex, Cursor) and **any Gmail connector** (built-in Gmail connector, Gmail MCP server, `gmail` CLI, IMAP, or exported `.eml`/`.mbox`).

## Prerequisites

- Python 3.10+ (recommended: [`uv`](https://docs.astral.sh/uv/), or `python3` with `pip install -e .`)
- Node.js 20+ (only once to build the static web viewer: `cd web && npm install && npm run build`)
- Access to Gmail (via your agent's Gmail connector/MCP, `gmail` CLI, or Gmail IMAP)

## Pipeline Workflow

Run these stages in order from the Scholia repository root. Use `--data-dir <path>` if the user prefers storing their SQLite DB and PDFs outside `./data`.

### Step 1 — Check Sync Status & Watermark

```bash
uv run scholia status
```

This prints JSON containing:
- Current counts (`total_emails`, `total_papers`, `local_pdfs`, `oa_download_candidates`)
- `recommended_gmail_query`: the exact incremental Gmail search query (with a 3-day safety overlap), e.g.:
  ```
  from:scholaralerts-noreply@google.com subject:("Recommended articles") after:2026/11/23
  ```
  On a fresh install, `recommended_gmail_query` omits `after:` so you can fetch the user's archive (start with the most recent 50–100 alerts unless the user asks for full history).

### Step 2 — Fetch Google Scholar Alert Emails

Choose the path that matches your agent environment (see `references/connectors.md` for platform-specific details):

#### Path A — Direct Fetch (`gmail` CLI or IMAP)
If the `gmail` CLI is on `PATH` (e.g. Antigravity Gmail plugin) or `.env` defines `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD`:

```bash
uv run scholia fetch --max-emails 100
```

This automatically fetches, parses, deduplicates, stores in `data/scholia.db`, and builds decks. Skip to **Step 3**.

#### Path B — Universal Agent Gmail Connector / MCP (Claude, ChatGPT, Gemini, Cursor)
1. Call your connected **Gmail search tool** with `recommended_gmail_query` from Step 1.
2. Call your **Gmail read/get message tool** for the returned message IDs. Prefer the raw **HTML body** (`text/html` part), because Google Scholar embeds structured `<h3 class="gse_alrt_title">` links, `[PDF]` tags, venues, and snippets in HTML. (If your connector only returns plain text, Scholia's parser still handles plain text automatically.)
3. Save the fetched messages to `data/fetched_emails.json` using this minimal JSON schema:

```json
[
  {
    "id": "gmail-message-id",
    "date": "Mon, 07 Dec 2026 09:12:00 +0000",
    "subject": "Recommended articles",
    "from": "Google Scholar Alerts <scholaralerts-noreply@google.com>",
    "body_html": "<html>...</html>"
  }
]
```

4. Ingest into the local SQLite database:

```bash
uv run scholia ingest --input data/fetched_emails.json
```

*(Also accepts `.jsonl`, `.eml` files/directories, or Google Takeout `.mbox` files.)*

### Step 3 — Harvest Open-Access Paper PDFs

Google Scholar alert emails contain links rather than PDF attachments. Harvest openly accessible PDFs into `data/pdfs/` and extract full-text abstracts, methods, findings, and metrics into SQLite:

```bash
uv run scholia harvest --limit 30
```

Useful flags:
- `--all` — attempt all pending papers
- `--arxiv-only` — fast, reliable arXiv-only harvest
- `--year 2026` or `--search "topic keyword"` — targeted harvest
- By default, Scholia checks: (1) direct arXiv PDFs, (2) direct `[PDF]` links from the email, (3) **OpenAlex** OA index, (4) **Unpaywall**, and (5) **Semantic Scholar** OA PDFs. Paywalled papers are skipped cleanly without failing the run.

### Step 4 — Build (and Optionally AI-Enrich) 5-Card Visual Briefings

`ingest` and `harvest` automatically build 5-card decks (`Cover`, `Context & Shift`, `Core Approach`, `Reading Context`, `Executive Brief`) and classify papers into broad disciplines.

To rebuild decks (for example after adding custom topics in `data/topics.json`):

```bash
uv run scholia build-decks --extract-pdfs
```

**Optional Agent Enrichment**: If the user asks for richer editorial summaries on their newest papers, read the top 5–10 papers from `data/scholia.db`, craft sharper hooks/metrics/slides in JSON, save to `data/enriched_decks.json`, and run:

```bash
uv run scholia build-decks --enrich data/enriched_decks.json
```

See `references/connectors.md` for the exact `enriched_decks.json` and custom `topics.json` schemas.

### Step 5 — Launch the Local Browser Viewer

Ensure the frontend bundle exists (`web/dist/index.html`). If missing, build it once:

```bash
cd web && npm install && npm run build && cd ..
```

Then start the local Scholia server and open the user's browser:

```bash
uv run scholia serve --open
```

Scholia serves the visual swipeable deck studio at `http://127.0.0.1:8765`, backed 100% by `data/scholia.db` and `data/pdfs/` — with local bookmarks, reading folders, slide-anchored marginalia, BibTeX copy, Focus reader mode, Catalog search, and one-click local PDF viewing.

## Instant Demo Mode

If the user wants to preview Scholia before connecting Gmail:

```bash
uv run scholia demo --open
```
