# Scholia Connector & Customization Reference

## 1. Connecting Gmail Across Different AI Agents

Scholia decouples **email retrieval** from **parsing, harvesting, and browsing**, so any agent with Gmail access can drive it.

### Claude (Claude Desktop / Claude Code)
- Enable the official **Gmail Connector** (or any Gmail MCP server such as `@modelcontextprotocol/server-gmail` / `gmail-mcp`).
- Search with `from:scholaralerts-noreply@google.com subject:("Recommended articles")` (+ `after:YYYY/MM/DD` from `scholia status`).
- Fetch full message content (HTML preferred; plain text also supported), write to `data/fetched_emails.json`, and run:
  ```bash
  uv run scholia ingest --input data/fetched_emails.json
  ```

### Gemini / Antigravity
- If the Antigravity **Gmail plugin** (`gmail` CLI) is connected, simply run:
  ```bash
  uv run scholia fetch --max-emails 100
  ```
- If using a Gmail MCP server in Gemini CLI, follow the same JSON export + `scholia ingest` contract as Claude.

### ChatGPT / Codex
- Use the connected **Gmail Connector** or Gmail MCP tool to search for `from:scholaralerts-noreply@google.com subject:("Recommended articles")`.
- Save message objects to `data/fetched_emails.json` and run `uv run scholia ingest --input data/fetched_emails.json`.

### Standalone / Headless (Gmail IMAP)
1. Create a Google App Password (16 characters) for your account.
2. Add to `.env` in the repository root (gitignored):
   ```env
   GMAIL_ADDRESS=you@gmail.com
   GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
   ```
3. Run:
   ```bash
   uv run scholia run --limit 30 --open
   ```

### Offline Archive (Google Takeout `.mbox` or `.eml` Folder)
Export your Google Scholar label via Google Takeout (`.mbox`) or save `.eml` files to a folder, then run:
```bash
uv run scholia ingest --input /path/to/scholar_alerts.mbox
```

---

## 2. Optional Custom Disciplines (`data/topics.json`)

By default, Scholia classifies papers using a broad 10-discipline scholarly taxonomy. To tailor disciplines to your exact research field, create `data/topics.json`:

```json
[
  {
    "name": "Computational Biology",
    "pattern": "\\b(protein|alphafold|genom|crispr|rna|molecular)\\b",
    "palette": "teal"
  },
  {
    "name": "Causal Inference",
    "pattern": "\\b(causal|counterfactual|instrumental variable|diff-in-diff)\\b",
    "palette": "vermilion"
  }
]
```

Available palettes: `pine`, `vermilion`, `ochre`, `cobalt`, `teal`, `indigo`, `slate`, `umber`, `sage`, `burgundy`.

Then rebuild decks:
```bash
uv run scholia build-decks
```

---

## 3. Optional Agent-Crafted Editorial Decks (`--enrich`)

An AI agent can upgrade specific papers with custom-written 5-card decks by writing a JSON file and passing `--enrich`:

```json
[
  {
    "paper_id": 42,
    "primary_topic": "AI & Machine Learning",
    "topics": ["AI & Machine Learning", "Human-AI & HCI"],
    "palette": "pine",
    "caption": "Two-sentence editorial summary shown in the dossier pane.",
    "read_minutes": 2,
    "slides": [
      {
        "type": "cover",
        "subtopic": "Evaluation",
        "hook": "Short punchy question or thesis headline?",
        "metric": { "value": "+18%", "label": "Key quantitative finding from the paper" },
        "pattern": "meridian"
      },
      {
        "type": "before_after",
        "kicker": "Context & Shift",
        "heading": "What changed",
        "beforeLabel": "Prior assumption",
        "beforeText": "...",
        "afterLabel": "This paper's shift",
        "afterText": "...",
        "accentNote": "One crisp takeaway line."
      },
      {
        "type": "steps",
        "kicker": "Methodology",
        "heading": "How it works",
        "steps": [
          { "title": "Step one", "body": "..." },
          { "title": "Step two", "body": "..." },
          { "title": "Step three", "body": "..." }
        ]
      },
      {
        "type": "caveat",
        "kicker": "Limitations",
        "heading": "Where to be careful",
        "points": [
          { "title": "Scope", "body": "..." },
          { "title": "Trade-off", "body": "..." }
        ]
      },
      {
        "type": "takeaways",
        "kicker": "Executive Brief",
        "heading": "Why it matters",
        "bullets": ["Point 1", "Point 2", "Point 3"]
      }
    ]
  }
]
```
