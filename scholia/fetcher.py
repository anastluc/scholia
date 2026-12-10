"""Connector-agnostic Google Scholar alert email fetcher.

Supports:
1. Antigravity / Google Workspace `gmail` CLI when available on PATH
2. Standard Gmail IMAP when `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` are configured
3. Universal `scholia ingest --input <file>` for Claude, Gemini, ChatGPT, Codex, or MCP connectors
"""

from __future__ import annotations

import email as py_email
import imaplib
import os
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

from .parser import normalize_email_record, parse_rfc822_message

SUBJECT_QUERY = "Recommended articles"


def load_dotenv(root: Path | None = None) -> None:
    candidates = [Path.cwd() / ".env"]
    if root:
        candidates.append(root / ".env")
    for env_path in candidates:
        if env_path.exists():
            for line in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def fetch_via_gmail_cli(after_date: str | None = None, max_emails: int = 100) -> list[dict[str, Any]] | None:
    """Fetch via `gmail` CLI (e.g. Antigravity Gmail plugin). Returns None if CLI is unavailable."""
    gmail_bin = shutil.which("gmail")
    if not gmail_bin:
        return None

    query = f'from:scholaralerts-noreply@google.com subject:("{SUBJECT_QUERY}")'
    if after_date:
        query += f" after:{after_date}"

    print(f"[fetch] Using Gmail CLI: {query}")
    search_proc = subprocess.run(
        [gmail_bin, "readonly", "search", query, "--max", str(max_emails)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if search_proc.returncode != 0 and not search_proc.stdout.strip():
        return None

    row_re = re.compile(
        r"^([0-9a-f]{16})\s+Google Scholar Alerts.*?\s+Recommended articles\s+(.+)$",
        re.M,
    )
    date_to_id: dict[str, str] = {}
    for m in row_re.finditer(search_proc.stdout):
        date_to_id[m.group(2).strip()] = m.group(1).strip()

    if not date_to_id:
        print("[fetch] No new matching Google Scholar emails found.")
        return []

    print(f"[fetch] Reading {len(date_to_id)} email body/bodies via Gmail CLI...")
    read_proc = subprocess.run(
        [gmail_bin, "readonly", "read", query, "--max", str(max_emails)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    blocks = re.split(r"^--- Message \d+ ---\s*$", read_proc.stdout, flags=re.M)
    fetched: list[dict[str, Any]] = []
    for block in blocks[1:]:
        parts = re.split(r"\r?\n---\r?\n", block, maxsplit=1)
        if len(parts) < 2:
            continue
        header_text, body = parts[0], parts[1]
        date_m = re.search(r"^Date:\s*(.+)$", header_text, re.M)
        subj_m = re.search(r"^Subject:\s*(.+)$", header_text, re.M)
        from_m = re.search(r"^From:\s*(.+)$", header_text, re.M)
        if not date_m:
            continue
        date_raw = date_m.group(1).strip()
        rec = normalize_email_record(
            {
                "email_id": date_to_id.get(date_raw, ""),
                "date": date_raw,
                "subject": subj_m.group(1).strip() if subj_m else SUBJECT_QUERY,
                "sender": from_m.group(1).strip() if from_m else "",
                "body_html": body if "<html" in body.lower() or "<h3" in body.lower() else "",
                "body_text": body,
            }
        )
        if rec:
            fetched.append(rec)
    return fetched


def fetch_via_imap(
    gmail_address: str,
    app_password: str,
    after_date: str | None = None,
    max_emails: int = 100,
) -> list[dict[str, Any]]:
    """Fetch Google Scholar alert emails directly via Gmail IMAP."""
    criteria_parts = ['FROM "scholaralerts-noreply@google.com"', f'SUBJECT "{SUBJECT_QUERY}"']
    if after_date:
        imap_date = datetime.strptime(after_date, "%Y/%m/%d").strftime("%d-%b-%Y")
        criteria_parts.append(f"SINCE {imap_date}")
    criteria = "(" + " ".join(criteria_parts) + ")"

    print(f"[fetch] Connecting to imap.gmail.com as {gmail_address} {criteria}...")
    fetched: list[dict[str, Any]] = []

    with imaplib.IMAP4_SSL("imap.gmail.com", 993) as client:
        client.login(gmail_address, app_password)
        status, _ = client.select('"[Gmail]/All Mail"', readonly=True)
        if status != "OK":
            client.select("INBOX", readonly=True)

        typ, data = client.search(None, criteria)
        if typ != "OK" or not data or not data[0]:
            print("[fetch] No matching emails found via IMAP.")
            return []

        msg_nums = data[0].split()[-max_emails:]
        print(f"[fetch] Found {len(msg_nums)} candidate message(s) via IMAP. Parsing...")
        for num in msg_nums:
            typ, msg_data = client.fetch(num, "(RFC822)")
            if typ != "OK" or not msg_data or not msg_data[0]:
                continue
            raw_bytes = msg_data[0][1]
            if not isinstance(raw_bytes, (bytes, bytearray)):
                continue
            msg = py_email.message_from_bytes(raw_bytes)
            rec = parse_rfc822_message(msg, fallback_id=f"imap-{num.decode('ascii', errors='ignore')}")
            if rec:
                fetched.append(rec)
    return fetched


def fetch_scholar_emails(after_date: str | None = None, max_emails: int = 100) -> tuple[str, list[dict[str, Any]]]:
    """Try configured direct Gmail fetchers; returns (source_name, emails)."""
    load_dotenv()

    cli_result = fetch_via_gmail_cli(after_date=after_date, max_emails=max_emails)
    if cli_result is not None:
        return "gmail_cli", cli_result

    gmail_address = os.environ.get("GMAIL_ADDRESS", "").strip()
    app_pw = os.environ.get("GMAIL_APP_PASSWORD", "").strip()
    if gmail_address and app_pw:
        return "imap", fetch_via_imap(gmail_address, app_pw, after_date=after_date, max_emails=max_emails)

    return "none", []
