"""SQLite storage layer for Scholia local archive & reader state."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

DEFAULT_DATA_DIR = Path(os.environ.get("SCHOLIA_DATA_DIR", "data"))


def resolve_paths(data_dir: Path | str | None = None) -> tuple[Path, Path, Path]:
    base = Path(data_dir) if data_dir else DEFAULT_DATA_DIR
    base = base.resolve()
    db_path = base / "scholia.db"
    pdfs_dir = base / "pdfs"
    base.mkdir(parents=True, exist_ok=True)
    pdfs_dir.mkdir(parents=True, exist_ok=True)
    return base, db_path, pdfs_dir


def normalize_title_key(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (title or "").lower()).strip()


def connect_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS emails (
            email_id TEXT PRIMARY KEY,
            sent_at_raw TEXT,
            sent_at_iso TEXT,
            sent_date TEXT,
            subject TEXT,
            sender TEXT,
            paper_count INTEGER DEFAULT 0,
            body_html TEXT
        );

        CREATE TABLE IF NOT EXISTS papers (
            paper_id INTEGER PRIMARY KEY AUTOINCREMENT,
            scholar_info_id TEXT,
            title_norm TEXT UNIQUE NOT NULL,
            title TEXT NOT NULL,
            authors TEXT DEFAULT '',
            venue TEXT DEFAULT '',
            publication_year INTEGER,
            snippet TEXT DEFAULT '',
            format_tag TEXT,
            article_url TEXT DEFAULT '',
            pdf_url TEXT DEFAULT '',
            local_pdf_path TEXT DEFAULT '',
            oa_source TEXT DEFAULT '',
            pdf_pages INTEGER DEFAULT 0,
            pdf_abstract TEXT DEFAULT '',
            pdf_method TEXT DEFAULT '',
            pdf_finding TEXT DEFAULT '',
            pdf_metric_json TEXT DEFAULT '',
            scholar_url TEXT DEFAULT '',
            arxiv_id TEXT DEFAULT '',
            doi TEXT DEFAULT '',
            first_recommended_date TEXT DEFAULT '',
            last_recommended_date TEXT DEFAULT '',
            times_recommended INTEGER DEFAULT 1,
            like_count INTEGER DEFAULT 0,
            comment_count INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS recommendations (
            rec_id INTEGER PRIMARY KEY AUTOINCREMENT,
            email_id TEXT NOT NULL,
            paper_id INTEGER NOT NULL,
            sent_date TEXT DEFAULT '',
            position INTEGER DEFAULT 1,
            UNIQUE(email_id, paper_id)
        );

        CREATE TABLE IF NOT EXISTS decks (
            paper_id INTEGER PRIMARY KEY,
            primary_topic TEXT NOT NULL,
            topics_json TEXT NOT NULL,
            palette_json TEXT NOT NULL,
            caption TEXT NOT NULL,
            slides_json TEXT NOT NULL,
            bibtex TEXT NOT NULL,
            read_minutes INTEGER DEFAULT 1,
            has_custom_deck INTEGER DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_profile (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            profile_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_likes (
            paper_id INTEGER PRIMARY KEY,
            liked_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_saved (
            paper_id INTEGER PRIMARY KEY,
            saved_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_read (
            paper_id INTEGER PRIMARY KEY,
            last_slide INTEGER DEFAULT 1,
            read_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS collections (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT DEFAULT '',
            paper_ids_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            paper_id INTEGER NOT NULL,
            author_handle TEXT NOT NULL,
            text TEXT NOT NULL,
            slide_index INTEGER DEFAULT 0,
            like_count INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_papers_last_rec ON papers(last_recommended_date DESC);
        CREATE INDEX IF NOT EXISTS idx_papers_times_rec ON papers(times_recommended DESC);
        CREATE INDEX IF NOT EXISTS idx_papers_arxiv ON papers(arxiv_id);
        CREATE INDEX IF NOT EXISTS idx_papers_doi ON papers(doi);
        CREATE INDEX IF NOT EXISTS idx_decks_topic ON decks(primary_topic);
        CREATE INDEX IF NOT EXISTS idx_notes_paper ON notes(paper_id);
        """
    )

    # Full-text search virtual table
    fts_exists = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='papers_fts'"
    ).fetchone()
    if not fts_exists:
        conn.execute(
            """
            CREATE VIRTUAL TABLE papers_fts USING fts5(
                title, authors, venue, snippet, pdf_abstract
            );
            """
        )
    conn.commit()


def rebuild_fts(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM papers_fts;")
    conn.execute(
        """
        INSERT INTO papers_fts(rowid, title, authors, venue, snippet, pdf_abstract)
        SELECT paper_id,
               COALESCE(title, ''),
               COALESCE(authors, ''),
               COALESCE(venue, ''),
               COALESCE(snippet, ''),
               COALESCE(pdf_abstract, '')
        FROM papers;
        """
    )
    conn.commit()


def upsert_emails_and_papers(conn: sqlite3.Connection, emails: list[dict[str, Any]]) -> dict[str, int]:
    """Insert or merge parsed Google Scholar emails and their papers."""
    cur = conn.cursor()
    new_emails = 0
    new_papers = 0
    new_recs = 0

    for em in emails:
        email_id = str(em.get("email_id") or "").strip()
        if not email_id:
            continue

        papers = em.get("papers") or []
        sent_date = str(em.get("sent_date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))

        exists = cur.execute("SELECT 1 FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        if not exists:
            cur.execute(
                """
                INSERT INTO emails (email_id, sent_at_raw, sent_at_iso, sent_date, subject, sender, paper_count, body_html)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    email_id,
                    em.get("sent_at_raw") or "",
                    em.get("sent_at_iso") or "",
                    sent_date,
                    em.get("subject") or "Recommended articles",
                    em.get("sender") or "Google Scholar Alerts <scholaralerts-noreply@google.com>",
                    len(papers),
                    em.get("body_html") or "",
                ),
            )
            new_emails += 1

        for idx, p in enumerate(papers, 1):
            title = (p.get("title") or "").strip()
            if not title:
                continue
            title_norm = normalize_title_key(title)
            if not title_norm:
                continue

            row = cur.execute("SELECT * FROM papers WHERE title_norm = ?", (title_norm,)).fetchone()
            if row:
                paper_id = int(row["paper_id"])
                first_date = min(d for d in [row["first_recommended_date"], sent_date] if d) if row["first_recommended_date"] else sent_date
                last_date = max(d for d in [row["last_recommended_date"], sent_date] if d) if row["last_recommended_date"] else sent_date
                cur.execute(
                    """
                    UPDATE papers
                    SET scholar_info_id = COALESCE(NULLIF(scholar_info_id, ''), ?),
                        authors = CASE WHEN length(?) > length(COALESCE(authors, '')) THEN ? ELSE authors END,
                        venue = COALESCE(NULLIF(venue, ''), ?),
                        publication_year = COALESCE(publication_year, ?),
                        snippet = CASE WHEN length(?) > length(COALESCE(snippet, '')) THEN ? ELSE snippet END,
                        format_tag = COALESCE(NULLIF(format_tag, ''), ?),
                        article_url = COALESCE(NULLIF(article_url, ''), ?),
                        pdf_url = COALESCE(NULLIF(pdf_url, ''), ?),
                        scholar_url = COALESCE(NULLIF(scholar_url, ''), ?),
                        arxiv_id = COALESCE(NULLIF(arxiv_id, ''), ?),
                        doi = COALESCE(NULLIF(doi, ''), ?),
                        first_recommended_date = ?,
                        last_recommended_date = ?
                    WHERE paper_id = ?
                    """,
                    (
                        p.get("scholar_info_id") or "",
                        p.get("authors") or "",
                        p.get("authors") or "",
                        p.get("venue") or "",
                        p.get("publication_year"),
                        p.get("snippet") or "",
                        p.get("snippet") or "",
                        p.get("format_tag") or "",
                        p.get("article_url") or "",
                        p.get("pdf_url") or "",
                        p.get("scholar_url") or "",
                        p.get("arxiv_id") or "",
                        p.get("doi") or "",
                        first_date,
                        last_date,
                        paper_id,
                    ),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO papers (
                        scholar_info_id, title_norm, title, authors, venue, publication_year,
                        snippet, format_tag, article_url, pdf_url, scholar_url, arxiv_id, doi,
                        first_recommended_date, last_recommended_date, times_recommended
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (
                        p.get("scholar_info_id") or "",
                        title_norm,
                        title,
                        p.get("authors") or "",
                        p.get("venue") or "",
                        p.get("publication_year"),
                        p.get("snippet") or "",
                        p.get("format_tag") or "",
                        p.get("article_url") or "",
                        p.get("pdf_url") or "",
                        p.get("scholar_url") or "",
                        p.get("arxiv_id") or "",
                        p.get("doi") or "",
                        sent_date,
                        sent_date,
                    ),
                )
                paper_id = int(cur.lastrowid)
                new_papers += 1

            rec_exists = cur.execute(
                "SELECT 1 FROM recommendations WHERE email_id = ? AND paper_id = ?",
                (email_id, paper_id),
            ).fetchone()
            if not rec_exists:
                cur.execute(
                    """
                    INSERT INTO recommendations (email_id, paper_id, sent_date, position)
                    VALUES (?, ?, ?, ?)
                    """,
                    (email_id, paper_id, sent_date, int(p.get("position") or idx)),
                )
                new_recs += 1

    # Recompute exact recommendation counts
    cur.execute(
        """
        UPDATE papers
        SET times_recommended = COALESCE(
            (SELECT COUNT(*) FROM recommendations r WHERE r.paper_id = papers.paper_id),
            1
        )
        """
    )
    conn.commit()
    rebuild_fts(conn)
    return {"new_emails": new_emails, "new_papers": new_papers, "new_recommendations": new_recs}


def get_sync_status(conn: sqlite3.Connection) -> dict[str, Any]:
    cur = conn.cursor()
    total_emails = cur.execute("SELECT COUNT(*) FROM emails").fetchone()[0]
    total_papers = cur.execute("SELECT COUNT(*) FROM papers").fetchone()[0]
    total_recs = cur.execute("SELECT COUNT(*) FROM recommendations").fetchone()[0]
    total_decks = cur.execute("SELECT COUNT(*) FROM decks").fetchone()[0]
    local_pdfs = cur.execute(
        "SELECT COUNT(*) FROM papers WHERE local_pdf_path IS NOT NULL AND local_pdf_path != ''"
    ).fetchone()[0]
    oa_candidates = cur.execute(
        """
        SELECT COUNT(*) FROM papers
        WHERE (local_pdf_path IS NULL OR local_pdf_path = '')
          AND (pdf_url != '' OR arxiv_id != '' OR doi != '')
        """
    ).fetchone()[0]
    date_row = cur.execute("SELECT MIN(sent_date), MAX(sent_date) FROM emails").fetchone()
    min_date, max_date = (date_row[0] or "", date_row[1] or "")

    recommended_after = ""
    if max_date:
        try:
            dt = datetime.strptime(max_date, "%Y-%m-%d") - timedelta(days=3)
            recommended_after = dt.strftime("%Y/%m/%d")
        except ValueError:
            recommended_after = ""

    return {
        "total_emails": total_emails,
        "total_papers": total_papers,
        "total_recommendations": total_recs,
        "total_decks": total_decks,
        "local_pdfs": local_pdfs,
        "oa_download_candidates": oa_candidates,
        "date_min": min_date,
        "date_max": max_date,
        "recommended_gmail_query": (
            f'from:scholaralerts-noreply@google.com subject:("Recommended articles") after:{recommended_after}'
            if recommended_after
            else 'from:scholaralerts-noreply@google.com subject:("Recommended articles")'
        ),
        "recommended_after_date": recommended_after,
    }


def import_legacy_sqlite(
    legacy_db_path: Path,
    target_conn: sqlite3.Connection,
    legacy_root: Path | None = None,
) -> dict[str, int]:
    """Import an existing legacy scholar_recommendations.db cleanly without mutating it."""
    if not legacy_db_path.exists():
        raise FileNotFoundError(f"Legacy database not found: {legacy_db_path}")

    src = sqlite3.connect(legacy_db_path)
    src.row_factory = sqlite3.Row
    cur = target_conn.cursor()

    emails_copied = 0
    for r in src.execute("SELECT * FROM emails").fetchall():
        d = dict(r)
        cur.execute(
            """
            INSERT OR IGNORE INTO emails (email_id, sent_at_raw, sent_at_iso, sent_date, subject, sender, paper_count, body_html)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                d.get("email_id"),
                d.get("sent_at_raw") or "",
                d.get("sent_at_iso") or "",
                d.get("sent_date") or "",
                d.get("subject") or "Recommended articles",
                d.get("sender") or "",
                d.get("paper_count") or 0,
                d.get("body_html") or "",
            ),
        )
        emails_copied += cur.rowcount

    papers_copied = 0
    id_map: dict[int, int] = {}
    for r in src.execute("SELECT * FROM papers ORDER BY paper_id ASC").fetchall():
        d = dict(r)
        title = (d.get("title") or "").strip()
        if not title:
            continue
        tnorm = normalize_title_key(title)
        local_pdf = d.get("local_pdf_path") or ""
        if local_pdf and legacy_root:
            candidate = (legacy_root / local_pdf).resolve()
            if candidate.exists():
                local_pdf = str(candidate)

        existing = cur.execute("SELECT paper_id FROM papers WHERE title_norm = ?", (tnorm,)).fetchone()
        if existing:
            id_map[int(d["paper_id"])] = int(existing["paper_id"])
            if local_pdf:
                cur.execute(
                    "UPDATE papers SET local_pdf_path = COALESCE(NULLIF(local_pdf_path, ''), ?) WHERE paper_id = ?",
                    (local_pdf, int(existing["paper_id"])),
                )
            continue

        cur.execute(
            """
            INSERT INTO papers (
                scholar_info_id, title_norm, title, authors, venue, publication_year,
                snippet, format_tag, article_url, pdf_url, local_pdf_path, scholar_url,
                arxiv_id, doi, first_recommended_date, last_recommended_date, times_recommended
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                d.get("scholar_info_id") or "",
                tnorm,
                title,
                d.get("authors") or "",
                d.get("venue") or "",
                d.get("publication_year"),
                d.get("snippet") or "",
                d.get("format_tag") or "",
                d.get("article_url") or "",
                d.get("pdf_url") or "",
                local_pdf,
                d.get("scholar_url") or "",
                d.get("arxiv_id") or "",
                d.get("doi") or "",
                d.get("first_recommended_date") or "",
                d.get("last_recommended_date") or "",
                int(d.get("times_recommended") or 1),
            ),
        )
        id_map[int(d["paper_id"])] = int(cur.lastrowid)
        papers_copied += 1

    recs_copied = 0
    for r in src.execute("SELECT * FROM recommendations").fetchall():
        d = dict(r)
        mapped_pid = id_map.get(int(d["paper_id"]))
        if not mapped_pid:
            continue
        cur.execute(
            """
            INSERT OR IGNORE INTO recommendations (email_id, paper_id, sent_date, position)
            VALUES (?, ?, ?, ?)
            """,
            (d.get("email_id"), mapped_pid, d.get("sent_date") or "", int(d.get("position") or 1)),
        )
        recs_copied += cur.rowcount

    src.close()
    target_conn.commit()
    rebuild_fts(target_conn)
    return {"emails_imported": emails_copied, "papers_imported": papers_copied, "recommendations_imported": recs_copied}
