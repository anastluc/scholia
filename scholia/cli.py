"""Scholia CLI — Generic pipeline for Google Scholar alert harvesting & local visual browsing."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .db import connect_db, get_sync_status, import_legacy_sqlite, resolve_paths, upsert_emails_and_papers
from .decks import build_all_decks, enrich_decks_from_json
from .demo import seed_demo_database
from .fetcher import fetch_scholar_emails
from .harvester import harvest_open_access_pdfs
from .parser import load_emails_from_path
from .server import serve_local


def cmd_status(args: argparse.Namespace) -> None:
    _, db_path, _ = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    status = get_sync_status(conn)
    status["db_path"] = str(db_path)
    conn.close()
    print(json.dumps(status, indent=2, ensure_ascii=False))


def cmd_fetch(args: argparse.Namespace) -> None:
    base_dir, db_path, _ = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    status = get_sync_status(conn)
    after_date = args.after or (None if args.full else (status["recommended_after_date"] or None))

    source, emails = fetch_scholar_emails(after_date=after_date, max_emails=args.max_emails)
    if source == "none":
        print(
            "\nNo direct Gmail CLI or IMAP credentials detected.\n"
            "To fetch via ANY AI Agent Gmail connector (Claude, Gemini, ChatGPT, Cursor, MCP):\n"
            f"  1. Search Gmail with query: {status['recommended_gmail_query']}\n"
            "  2. Save the messages to a JSON file (array of {id, date, subject, from, body_html})\n"
            f"  3. Run: scholia ingest --input fetched_emails.json --data-dir {base_dir}\n"
            "\nOr configure IMAP in .env with GMAIL_ADDRESS and GMAIL_APP_PASSWORD.\n"
        )
        conn.close()
        return

    res = upsert_emails_and_papers(conn, emails)
    deck_res = build_all_decks(conn, data_dir=base_dir)
    conn.close()
    print(json.dumps({"source": source, "fetched_emails": len(emails), **res, **deck_res}, indent=2))


def cmd_ingest(args: argparse.Namespace) -> None:
    base_dir, db_path, _ = resolve_paths(args.data_dir)
    input_path = Path(args.input).resolve()
    emails = load_emails_from_path(input_path)
    conn = connect_db(db_path)
    res = upsert_emails_and_papers(conn, emails)
    deck_res = build_all_decks(conn, data_dir=base_dir)
    conn.close()
    print(json.dumps({"parsed_emails": len(emails), **res, **deck_res}, indent=2))


def cmd_harvest(args: argparse.Namespace) -> None:
    base_dir, db_path, pdfs_dir = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    summary = harvest_open_access_pdfs(
        conn,
        pdfs_dir=pdfs_dir,
        limit=0 if args.all else args.limit,
        arxiv_only=args.arxiv_only,
        lookup_oa=not args.no_oa_lookup,
        year=args.year,
        search_query=args.search,
    )
    deck_res = build_all_decks(conn, data_dir=base_dir)
    conn.close()
    print(json.dumps({**summary, **deck_res}, indent=2))


def cmd_build_decks(args: argparse.Namespace) -> None:
    base_dir, db_path, _ = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    res = build_all_decks(
        conn,
        data_dir=base_dir,
        extract_missing_pdf_text=args.extract_pdfs,
        overwrite_custom=args.overwrite_custom,
    )
    enriched = 0
    if args.enrich:
        enriched = enrich_decks_from_json(conn, Path(args.enrich).resolve())
    conn.close()
    print(json.dumps({**res, "agent_enriched_decks": enriched}, indent=2))


def cmd_import_legacy(args: argparse.Namespace) -> None:
    base_dir, db_path, _ = resolve_paths(args.data_dir)
    legacy_db = Path(args.legacy_db).resolve()
    legacy_root = Path(args.legacy_root).resolve() if args.legacy_root else legacy_db.parent
    conn = connect_db(db_path)
    res = import_legacy_sqlite(legacy_db, conn, legacy_root=legacy_root)
    deck_res = build_all_decks(conn, data_dir=base_dir, extract_missing_pdf_text=args.extract_pdfs)
    conn.close()
    print(json.dumps({**res, **deck_res}, indent=2))


def cmd_demo(args: argparse.Namespace) -> None:
    _, db_path, _ = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    res = seed_demo_database(conn)
    conn.close()
    print(json.dumps({"demo_seeded": True, **res}, indent=2))
    if args.serve or args.open:
        serve_local(db_path, host=args.host, port=args.port, open_browser=args.open)


def cmd_serve(args: argparse.Namespace) -> None:
    base_dir, db_path, _ = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    # Ensure decks exist if papers were inserted without build-decks
    missing = conn.execute(
        "SELECT COUNT(*) FROM papers p LEFT JOIN decks d ON d.paper_id = p.paper_id WHERE d.paper_id IS NULL"
    ).fetchone()[0]
    if missing > 0:
        build_all_decks(conn, data_dir=base_dir)
    conn.close()
    serve_local(db_path, host=args.host, port=args.port, open_browser=args.open)


def cmd_run(args: argparse.Namespace) -> None:
    base_dir, db_path, pdfs_dir = resolve_paths(args.data_dir)
    conn = connect_db(db_path)
    status = get_sync_status(conn)
    after_date = args.after or (status["recommended_after_date"] or None)

    source, emails = fetch_scholar_emails(after_date=after_date, max_emails=args.max_emails)
    if emails:
        upsert_emails_and_papers(conn, emails)
    elif source == "none" and status["total_papers"] == 0:
        print("[run] No Gmail CLI/IMAP configured and DB is empty. Run `scholia ingest` or `scholia demo` first.")

    if args.limit > 0:
        harvest_open_access_pdfs(conn, pdfs_dir=pdfs_dir, limit=args.limit, lookup_oa=True)

    build_all_decks(conn, data_dir=base_dir)
    conn.close()
    serve_local(db_path, host=args.host, port=args.port, open_browser=args.open)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="scholia",
        description="Scholia — Generic Google Scholar alert harvester & local visual paper briefing studio.",
    )
    parser.add_argument("--data-dir", default=None, help="Directory for local SQLite DB and harvested PDFs (default: ./data)")

    sub = parser.add_subparsers(dest="command", required=True)

    p_status = sub.add_parser("status", help="Show local archive statistics and incremental Gmail query")
    p_status.set_defaults(func=cmd_status)

    p_fetch = sub.add_parser("fetch", help="Fetch Google Scholar alert emails via Gmail CLI or IMAP")
    p_fetch.add_argument("--after", help="Override Gmail after:YYYY/MM/DD date")
    p_fetch.add_argument("--full", action="store_true", help="Ignore incremental watermark and scan full history")
    p_fetch.add_argument("--max-emails", type=int, default=100, help="Max emails to fetch per run")
    p_fetch.set_defaults(func=cmd_fetch)

    p_ingest = sub.add_parser("ingest", help="Ingest Google Scholar emails exported from any agent Gmail connector (.json, .jsonl, .eml, .mbox)")
    p_ingest.add_argument("--input", required=True, help="Path to JSON, JSONL, .eml file/folder, or .mbox archive")
    p_ingest.set_defaults(func=cmd_ingest)

    p_harvest = sub.add_parser("harvest", help="Download openly accessible PDFs (arXiv, direct links, OpenAlex, Unpaywall) and extract text")
    p_harvest.add_argument("--limit", type=int, default=30, help="Max papers to harvest in this run (default: 30)")
    p_harvest.add_argument("--all", action="store_true", help="Attempt to harvest all pending papers")
    p_harvest.add_argument("--arxiv-only", action="store_true", help="Only harvest arXiv PDFs")
    p_harvest.add_argument("--no-oa-lookup", action="store_true", help="Skip OpenAlex/Unpaywall/Semantic Scholar OA lookup")
    p_harvest.add_argument("--year", type=int, help="Filter by publication year")
    p_harvest.add_argument("--search", help="Filter by FTS5 keyword query")
    p_harvest.set_defaults(func=cmd_harvest)

    p_decks = sub.add_parser("build-decks", help="Build or refresh 5-card visual briefing decks in local SQLite")
    p_decks.add_argument("--extract-pdfs", action="store_true", help="Extract text from local PDFs missing cached abstracts")
    p_decks.add_argument("--enrich", help="Optional JSON file of AI-crafted bespoke decks to merge")
    p_decks.add_argument("--overwrite-custom", action="store_true", help="Overwrite agent-enriched custom decks")
    p_decks.set_defaults(func=cmd_build_decks)

    p_legacy = sub.add_parser("import-legacy", help="Import an existing scholar_recommendations.db into Scholia")
    p_legacy.add_argument("--legacy-db", required=True, help="Path to legacy SQLite database")
    p_legacy.add_argument("--legacy-root", help="Root folder containing legacy pdfs/ directory")
    p_legacy.add_argument("--extract-pdfs", action="store_true", help="Extract PDF text insights during import")
    p_legacy.set_defaults(func=cmd_import_legacy)

    p_demo = sub.add_parser("demo", help="Populate a sample open-access briefing archive to preview Scholia")
    p_demo.add_argument("--serve", action="store_true", help="Start local server after seeding demo")
    p_demo.add_argument("--open", action="store_true", help="Start local server and open in browser")
    p_demo.add_argument("--host", default="127.0.0.1")
    p_demo.add_argument("--port", type=int, default=8765)
    p_demo.set_defaults(func=cmd_demo)

    p_serve = sub.add_parser("serve", help="Start local web server to browse visual paper briefings in your browser")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=8765)
    p_serve.add_argument("--open", action="store_true", help="Automatically open Scholia in your default browser")
    p_serve.set_defaults(func=cmd_serve)

    p_run = sub.add_parser("run", help="Run full pipeline: fetch -> harvest -> build-decks -> serve")
    p_run.add_argument("--after", help="Override Gmail after:YYYY/MM/DD date")
    p_run.add_argument("--max-emails", type=int, default=100)
    p_run.add_argument("--limit", type=int, default=20, help="Max open-access PDFs to harvest (default: 20)")
    p_run.add_argument("--host", default="127.0.0.1")
    p_run.add_argument("--port", type=int, default=8765)
    p_run.add_argument("--open", action="store_true", help="Automatically open in browser")
    p_run.set_defaults(func=cmd_run)

    return parser


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
