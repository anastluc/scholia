"""Domain-agnostic topic classifier and 5-card visual briefing deck builder.

Works out of the box for any researcher in any academic discipline (STEM, AI,
Biomedicine, Physics, Social Sciences, Humanities, Economics, Law, Climate, etc.),
and supports optional user overrides (`topics.json`) or agent-generated rich decks
(`scholia build-decks --enrich decks.json`).
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .harvester import extract_pdf_insights

# Broad multi-disciplinary taxonomy (generic for any user; customizable via topics.json)
DEFAULT_TOPICS: list[tuple[str, str, str]] = [
    (
        "AI & Machine Learning",
        r"\b(llm|llms|large language model|machine learning|deep learning|neural network|transformer|diffusion|reinforcement learning|agentic|multi-agent|computer vision|nlp|foundation model|alignment)\b",
        "pine",
    ),
    (
        "Human-AI & HCI",
        r"\b(human[\-\–]ai|human[\-\–]computer|hci|user study|usability|co-creation|teaming|interface|companion|explainab|interpretab|xai|visualization)\b",
        "cobalt",
    ),
    (
        "Argumentation & Logic",
        r"\b(argument(s|ation|ative)?|dialectic|reasoning|symbolic|logic|inference|defeasible|fallac(y|ies)|rhetoric|persuasi|stance|claim)\b",
        "vermilion",
    ),
    (
        "Society, Policy & Democracy",
        r"\b(deliberat|democra|policy|governance|regulation|legal|law|judicial|misinformation|disinformation|polarization|civic|ethics|fairness|bias|sociolog)\b",
        "ochre",
    ),
    (
        "Biomedicine & Health",
        r"\b(clinical|patient|medical|biomed|genom|protein|cell|cancer|alzheimer|neurolog|therap|drug|hospital|epidemiol|health|diagnos|crispr|rna)\b",
        "teal",
    ),
    (
        "Physics & Astronomy",
        r"\b(quantum|photon|particle|cosmolog|astrophys|relativity|condens|superconduct|plasma|gravitational|exoplanet|spectroscop)\b",
        "indigo",
    ),
    (
        "Systems, Security & Graphs",
        r"\b(knowledge graph|ontology|retrieval[\-\–]augmented|rag|database|distributed|cybersecurity|cryptograph|privacy|compiler|hardware|robotics|autonomous)\b",
        "slate",
    ),
    (
        "Economics & Finance",
        r"\b(economic|market|monetary|inflation|labor|finance|trading|auction|game theory|incentive|macroeconom|microeconom|pricing)\b",
        "umber",
    ),
    (
        "Climate, Earth & Energy",
        r"\b(climate|carbon|renewable|solar|battery|ecolog|biodiversity|ocean|atmospher|geolog|sustainab|emission|energy)\b",
        "sage",
    ),
    (
        "Mathematics & Theory",
        r"\b(theorem|proof|topology|algebra|combinator|stochastic|optimization|convergence|complexity|manifold|category theory|bayesian)\b",
        "burgundy",
    ),
]

# Crisp Cool-Neutral & High-Contrast Card Palettes (Zero Yellow / Zero Beige)
PALETTES: dict[str, dict[str, str]] = {
    "pine": {
        "id": "pine",
        "deep": "#0A1F24",
        "haze": "#134E4A",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#5EEAD4",
        "mark": "#0F766E",
        "dot": "#14B8A6",
    },
    "vermilion": {
        "id": "vermilion",
        "deep": "#270E18",
        "haze": "#7F1D3A",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#FDA4AF",
        "mark": "#BE123C",
        "dot": "#F43F5E",
    },
    "ochre": {
        "id": "ochre",
        "deep": "#111827",
        "haze": "#1E3A8A",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#93C5FD",
        "mark": "#2563EB",
        "dot": "#3B82F6",
    },
    "cobalt": {
        "id": "cobalt",
        "deep": "#0B162C",
        "haze": "#1D4ED8",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#7DD3FC",
        "mark": "#1D4ED8",
        "dot": "#2563EB",
    },
    "teal": {
        "id": "teal",
        "deep": "#082026",
        "haze": "#0E7490",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#67E8F9",
        "mark": "#0E7490",
        "dot": "#06B6D4",
    },
    "indigo": {
        "id": "indigo",
        "deep": "#13112B",
        "haze": "#3730A3",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#A5B4FC",
        "mark": "#4338CA",
        "dot": "#6366F1",
    },
    "slate": {
        "id": "slate",
        "deep": "#0F172A",
        "haze": "#334155",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#CBD5E1",
        "mark": "#334155",
        "dot": "#64748B",
    },
    "umber": {
        "id": "umber",
        "deep": "#1B122E",
        "haze": "#5B21B6",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#C4B5FD",
        "mark": "#6D28D9",
        "dot": "#8B5CF6",
    },
    "sage": {
        "id": "sage",
        "deep": "#09221A",
        "haze": "#047857",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#6EE7B7",
        "mark": "#047857",
        "dot": "#10B981",
    },
    "burgundy": {
        "id": "burgundy",
        "deep": "#241029",
        "haze": "#701A75",
        "paper": "#F8FAFC",
        "ink": "#0F172A",
        "glow": "#F0ABFC",
        "mark": "#86198F",
        "dot": "#C026D3",
    },
}

COVER_PATTERNS = ["meridian", "contour", "graph", "arch", "folio", "grid"]


def load_topic_rules(data_dir: Path | None = None) -> list[tuple[str, str, str]]:
    """Load optional custom topics from <data_dir>/topics.json, falling back to generic taxonomy."""
    if data_dir:
        custom_file = data_dir / "topics.json"
        if custom_file.exists():
            try:
                raw = json.loads(custom_file.read_text(encoding="utf-8"))
                parsed = []
                for item in raw:
                    name = str(item["name"])
                    pattern = str(item["pattern"])
                    pal = str(item.get("palette", "pine"))
                    if pal not in PALETTES:
                        pal = "pine"
                    parsed.append((name, pattern, pal))
                if parsed:
                    return parsed
            except Exception:
                pass
    return DEFAULT_TOPICS


def classify_topics(
    title: str,
    snippet: str,
    venue: str,
    rules: list[tuple[str, str, str]],
) -> tuple[list[str], str]:
    blob = f"{title} {snippet} {venue}"
    matched: list[tuple[str, str]] = []
    for name, pattern, pal_key in rules:
        if re.search(pattern, blob, re.I):
            matched.append((name, pal_key))
    if matched:
        return [m[0] for m in matched], matched[0][1]
    return ["Interdisciplinary Research"], "slate"


def short_author_label(authors: str | None) -> str:
    if not authors:
        return "Scholar Authors"
    parts = [p.strip() for p in re.split(r",|;", authors) if p.strip()]
    if not parts:
        return "Scholar Authors"
    first = re.sub(r"…|\.\.\.", "", parts[0]).strip()
    tokens = first.split()
    surname = tokens[-1] if tokens else first
    if len(parts) > 1 or "…" in authors:
        return f"{surname} et al."
    return first


def monogram_letter(authors: str | None, title: str) -> str:
    for src in (short_author_label(authors), title):
        for ch in src:
            if ch.isalpha():
                return ch.upper()
    return "S"


def clean_text(text: str | None) -> str:
    if not text:
        return ""
    s = re.sub(r"\s+", " ", text).strip()
    return re.sub(r"^(Abstract|Summary)\s*[:—\-]?\s*", "", s, flags=re.I)


def split_sentences(text: str) -> list[str]:
    s = clean_text(text)
    if not s:
        return []
    return [x.strip() for x in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", s) if len(x.strip()) > 22]


def craft_hook(title: str) -> str:
    t = (title or "").strip()
    if "?" in t:
        q = t.split("?")[0].strip() + "?"
        if 18 <= len(q) <= 105:
            return q
    if ":" in t:
        left, right = t.split(":", 1)
        left, right = left.strip(), right.strip()
        if len(left) <= 22 and len(right) >= 20:
            trimmed = right[:92].rsplit(" ", 1)[0] if len(right) > 95 else right
            return f"{left}: {trimmed}"
        if 24 <= len(left) <= 92:
            return left
    if len(t) > 92:
        return t[:90].rsplit(" ", 1)[0] + "…"
    return t


def build_bibtex(paper: dict[str, Any]) -> str:
    first_author = re.sub(r"[^a-z]", "", short_author_label(paper.get("authors")).split()[0].lower()) or "paper"
    year = paper.get("publication_year") or "2026"
    first_word = re.sub(r"[^a-z0-9]", "", ((paper.get("title") or "study").split()[0]).lower())
    key = f"{first_author}{year}{first_word}{paper['paper_id']}"
    venue = paper.get("venue") or ("arXiv preprint" if paper.get("arxiv_id") else "Google Scholar")
    lines = [
        f"@article{{{key},",
        f"  title = {{{paper['title']}}},",
        f"  author = {{{paper.get('authors') or 'Unknown'}}},",
        f"  journal = {{{venue}}},",
        f"  year = {{{year}}},",
    ]
    if paper.get("arxiv_id"):
        lines.append(f"  eprint = {{{paper['arxiv_id']}}},")
        lines.append("  archivePrefix = {arXiv},")
    if paper.get("doi"):
        lines.append(f"  doi = {{{paper['doi']}}},")
    if paper.get("article_url"):
        lines.append(f"  url = {{{paper['article_url']}}},")
    lines.append("}")
    return "\n".join(lines)


def build_paper_deck(
    row: dict[str, Any],
    primary_topic: str,
    palette_key: str,
) -> tuple[str, dict[str, str], list[dict[str, Any]], int]:
    """Generate a 5-card monograph deck from paper metadata + extracted PDF text."""
    snippet = clean_text(row.get("snippet"))
    abstract = clean_text(row.get("pdf_abstract")) or snippet
    sents = split_sentences(abstract)

    metric = None
    if row.get("pdf_metric_json"):
        try:
            metric = json.loads(row["pdf_metric_json"])
        except Exception:
            metric = None

    hook = craft_hook(row["title"])
    caption = " ".join(sents[:2]) if sents else snippet or row["title"]
    if len(caption) > 260:
        caption = caption[:256].rsplit(" ", 1)[0] + "…"

    problem_text = (
        sents[0]
        if len(sents) >= 1
        else f"Existing work in {primary_topic.lower()} faces open challenges in rigor, generalization, and practical transfer."
    )
    method_text = clean_text(row.get("pdf_method")) or (
        sents[1] if len(sents) >= 2 else f"Introduces a structured investigation of {row['title'].lower()}."
    )
    finding_text = clean_text(row.get("pdf_finding")) or (
        sents[2]
        if len(sents) >= 3
        else f"Evaluates key trade-offs within {primary_topic}, clarifying empirical strengths and boundaries."
    )

    venue_str = row.get("venue") or (f"arXiv:{row['arxiv_id']}" if row.get("arxiv_id") else "Scholar Dispatch")
    year_str = str(row.get("publication_year") or "Recent")
    rec_count = int(row.get("times_recommended") or 1)
    rec_note = (
        f"Surfaced {rec_count}× across your Google Scholar alerts — strong recurring relevance."
        if rec_count > 1
        else f"Surfaced in your Google Scholar alerts on {row.get('last_recommended_date') or 'recent dispatch'}."
    )

    pages = int(row.get("pdf_pages") or 0)
    pattern = COVER_PATTERNS[int(row["paper_id"]) % len(COVER_PATTERNS)]
    palette = PALETTES.get(palette_key, PALETTES["pine"])

    slides: list[dict[str, Any]] = [
        {
            "type": "cover",
            "subtopic": primary_topic,
            "hook": hook,
            "metric": metric,
            "pattern": pattern,
        },
        {
            "type": "before_after",
            "kicker": "Context & Shift",
            "heading": f"What shifts in {primary_topic}",
            "beforeLabel": "Open gap",
            "beforeText": problem_text[:280],
            "afterLabel": "This paper's contribution",
            "afterText": method_text[:300],
            "accentNote": f"Published in {venue_str} ({year_str}).",
        },
        {
            "type": "steps",
            "kicker": "Core Approach",
            "heading": "Three pillars of the study",
            "steps": [
                {"title": "Motivation", "body": problem_text[:180]},
                {"title": "Methodology", "body": method_text[:185]},
                {"title": "Primary signal", "body": finding_text[:185]},
            ],
        },
        {
            "type": "caveat",
            "kicker": "Reading Context",
            "heading": "Provenance & access notes",
            "points": [
                {
                    "title": "Publication metadata",
                    "body": f"{venue_str} ({year_str}) — authored by {row.get('authors') or 'listed authors'}.",
                },
                {"title": "Alert signal", "body": rec_note},
                {
                    "title": "Full-text availability",
                    "body": (
                        f"Full {pages}-page open-access PDF harvested locally and ready to read in one click."
                        if pages > 0
                        else (
                            "Local open-access PDF harvested and available directly from this briefing."
                            if row.get("local_pdf_path")
                            else "Open the publisher/arXiv link or run `scholia harvest` to retrieve available open-access PDFs."
                        )
                    ),
                },
            ],
        },
        {
            "type": "takeaways",
            "kicker": "Executive Brief",
            "heading": "Key takeaways",
            "bullets": [
                problem_text[:180],
                finding_text[:185],
                f"Filed under {primary_topic} · {rec_note}",
            ],
        },
    ]

    read_minutes = 2 if pages > 0 or len(abstract) > 260 else 1
    return caption, palette, slides, read_minutes


def build_all_decks(
    conn: sqlite3.Connection,
    data_dir: Path | None = None,
    extract_missing_pdf_text: bool = False,
    overwrite_custom: bool = False,
) -> dict[str, int]:
    """Generate/update visual decks for all papers in SQLite."""
    rules = load_topic_rules(data_dir)
    cur = conn.cursor()
    rows = [dict(r) for r in cur.execute("SELECT * FROM papers ORDER BY last_recommended_date DESC, paper_id DESC").fetchall()]

    existing_custom = {
        int(r["paper_id"])
        for r in cur.execute("SELECT paper_id FROM decks WHERE has_custom_deck = 1").fetchall()
    }

    now_iso = datetime.now(timezone.utc).isoformat()
    built = 0
    skipped_custom = 0
    pdf_extracted = 0
    pal_keys = list(PALETTES.keys())

    for idx, row in enumerate(rows):
        pid = int(row["paper_id"])
        if pid in existing_custom and not overwrite_custom:
            skipped_custom += 1
            continue

        # Optionally extract PDF insights if local PDF exists but wasn't parsed yet
        if extract_missing_pdf_text and row.get("local_pdf_path") and not row.get("pdf_abstract"):
            pdf_p = Path(row["local_pdf_path"])
            if pdf_p.exists():
                ins = extract_pdf_insights(pdf_p)
                row["pdf_pages"] = ins["pages"]
                row["pdf_abstract"] = ins["abstract"]
                row["pdf_method"] = ins["method"]
                row["pdf_finding"] = ins["finding"]
                row["pdf_metric_json"] = json.dumps(ins["metric"]) if ins["metric"] else ""
                cur.execute(
                    """
                    UPDATE papers
                    SET pdf_pages = ?, pdf_abstract = ?, pdf_method = ?, pdf_finding = ?, pdf_metric_json = ?
                    WHERE paper_id = ?
                    """,
                    (
                        ins["pages"],
                        ins["abstract"],
                        ins["method"],
                        ins["finding"],
                        row["pdf_metric_json"],
                        pid,
                    ),
                )
                pdf_extracted += 1

        topics, pal_key = classify_topics(
            row.get("title") or "",
            f"{row.get('snippet') or ''} {row.get('pdf_abstract') or ''}",
            row.get("venue") or "",
            rules,
        )
        primary_topic = topics[0]

        # Subtle visual variety across adjacent entries
        if idx % 3 == 1:
            h = int(hashlib.md5(f"{pid}-{primary_topic}".encode("utf-8")).hexdigest(), 16)
            pal_key = pal_keys[h % len(pal_keys)]

        caption, palette, slides, read_minutes = build_paper_deck(row, primary_topic, pal_key)
        bibtex = build_bibtex(row)

        cur.execute(
            """
            INSERT INTO decks (
                paper_id, primary_topic, topics_json, palette_json, caption,
                slides_json, bibtex, read_minutes, has_custom_deck, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            ON CONFLICT(paper_id) DO UPDATE SET
                primary_topic = excluded.primary_topic,
                topics_json = excluded.topics_json,
                palette_json = excluded.palette_json,
                caption = excluded.caption,
                slides_json = excluded.slides_json,
                bibtex = excluded.bibtex,
                read_minutes = excluded.read_minutes,
                updated_at = excluded.updated_at
            """,
            (
                pid,
                primary_topic,
                json.dumps(topics, ensure_ascii=False),
                json.dumps(palette, ensure_ascii=False),
                caption,
                json.dumps(slides, ensure_ascii=False),
                bibtex,
                read_minutes,
                now_iso,
            ),
        )
        built += 1

    conn.commit()
    return {"decks_built": built, "skipped_custom": skipped_custom, "pdf_text_extracted": pdf_extracted}


def enrich_decks_from_json(conn: sqlite3.Connection, enrich_path: Path) -> int:
    """Allow an AI agent (Claude, Gemini, ChatGPT) to store bespoke 5-card decks into SQLite."""
    raw = json.loads(enrich_path.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("decks", [])
    cur = conn.cursor()
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = 0

    for item in items:
        pid = int(item["paper_id"])
        row = cur.execute("SELECT * FROM papers WHERE paper_id = ?", (pid,)).fetchone()
        if not row:
            continue
        pal_key = str(item.get("palette", "pine"))
        palette = PALETTES.get(pal_key, PALETTES["pine"])
        topics = item.get("topics") or [item.get("primary_topic") or "Research"]
        primary_topic = str(item.get("primary_topic") or topics[0])
        caption = str(item.get("caption") or row["snippet"] or row["title"])
        slides = item["slides"]
        bibtex = build_bibtex(dict(row))

        cur.execute(
            """
            INSERT INTO decks (
                paper_id, primary_topic, topics_json, palette_json, caption,
                slides_json, bibtex, read_minutes, has_custom_deck, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            ON CONFLICT(paper_id) DO UPDATE SET
                primary_topic = excluded.primary_topic,
                topics_json = excluded.topics_json,
                palette_json = excluded.palette_json,
                caption = excluded.caption,
                slides_json = excluded.slides_json,
                bibtex = excluded.bibtex,
                read_minutes = excluded.read_minutes,
                has_custom_deck = 1,
                updated_at = excluded.updated_at
            """,
            (
                pid,
                primary_topic,
                json.dumps(topics, ensure_ascii=False),
                json.dumps(palette, ensure_ascii=False),
                caption,
                json.dumps(slides, ensure_ascii=False),
                bibtex,
                int(item.get("read_minutes") or 2),
                now_iso,
            ),
        )
        updated += 1

    conn.commit()
    return updated
