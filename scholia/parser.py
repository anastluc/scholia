"""Universal Google Scholar 'Recommended articles' email parser.

Supports HTML bodies, plain-text fallbacks, JSON/JSONL exports from any AI agent
Gmail connector (Claude, Gemini, ChatGPT, MCP), .eml files, and .mbox archives.
"""

from __future__ import annotations

import email as py_email
import hashlib
import html
import json
import mailbox
import re
from datetime import datetime, timezone
from email.header import decode_header
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse


def clean_html_text(fragment: str) -> str:
    s = re.sub(r"<br\s*/?>", " ", fragment, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = s.replace("\xa0", " ")
    return re.sub(r"\s+", " ", s).strip()


def unwrap_scholar_url(raw_href: str) -> tuple[str, str]:
    """Return (direct_article_url, scholar_redirect_url)."""
    scholar_url = html.unescape(raw_href).strip()
    parsed = urlparse(scholar_url)
    qs = parse_qs(parsed.query)
    if "url" in qs and qs["url"]:
        return unquote(qs["url"][0]), scholar_url
    return scholar_url, scholar_url


def extract_identifiers(article_url: str, meta_text: str) -> tuple[str, str]:
    """Extract (arxiv_id, doi) if present."""
    arxiv_id = ""
    doi = ""

    m_arxiv = re.search(
        r"arxiv\.org/(?:abs|pdf|html)/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)", article_url, re.I
    )
    if not m_arxiv:
        m_arxiv = re.search(r"arXiv:([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)", meta_text, re.I)
    if m_arxiv:
        arxiv_id = m_arxiv.group(1)

    m_doi = re.search(r"(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)", unquote(article_url))
    if m_doi:
        doi = m_doi.group(1).rstrip(".,;)")
        doi = re.sub(r"/(?:pdf|full|abs|html|epdf)$", "", doi, flags=re.I)

    return arxiv_id, doi


def derive_pdf_url(article_url: str, format_tag: str | None, arxiv_id: str) -> str:
    if arxiv_id:
        return f"https://arxiv.org/pdf/{arxiv_id}.pdf"
    low = article_url.lower()
    if format_tag == "PDF" or low.endswith(".pdf") or "/pdf/" in low or "/download/" in low:
        return article_url
    return ""


def parse_meta_line(meta_text: str) -> tuple[str, str, int | None]:
    parts = meta_text.split(" - ", 1)
    authors = parts[0].strip() if parts else ""
    rest = parts[1].strip() if len(parts) > 1 else ""

    year: int | None = None
    venue = rest
    if rest:
        m_year = re.search(r"(?:,\s*|\b)((?:19|20)\d{2})\s*$", rest)
        if m_year:
            year = int(m_year.group(1))
            venue = rest[: m_year.start()].strip(" ,-")
    return authors, venue, year


def parse_email_html(body_html: str) -> list[dict[str, Any]]:
    """Extract all recommended papers from one Google Scholar HTML alert."""
    papers: list[dict[str, Any]] = []
    h3_iter = list(re.finditer(r"<h3[^>]*>(.*?)</h3>", body_html, flags=re.I | re.S))

    for idx, h3_match in enumerate(h3_iter):
        h3_inner = h3_match.group(1)
        a_match = re.search(
            r'<a\s+[^>]*href="([^"]+)"[^>]*class="gse_alrt_title"[^>]*>(.*?)</a>',
            h3_inner,
            flags=re.I | re.S,
        ) or re.search(
            r'<a\s+[^>]*class="gse_alrt_title"[^>]*href="([^"]+)"[^>]*>(.*?)</a>',
            h3_inner,
            flags=re.I | re.S,
        ) or re.search(
            r'<a\s+[^>]*href="([^"]+)"[^>]*>(.*?)</a>',
            h3_inner,
            flags=re.I | re.S,
        )
        if not a_match:
            continue

        raw_href = a_match.group(1)
        title = clean_html_text(a_match.group(2))
        if not title or len(title) < 6:
            continue

        format_tag = ""
        span_match = re.search(r"\[([A-Za-z0-9]+)\]", clean_html_text(h3_inner[: a_match.start()]))
        if span_match:
            format_tag = span_match.group(1).upper()

        section_start = h3_match.end()
        section_end = h3_iter[idx + 1].start() if idx + 1 < len(h3_iter) else len(body_html)
        section_html = body_html[section_start:section_end]

        meta_raw = ""
        meta_match = re.search(
            r'<div[^>]*color:\s*#006621[^>]*>(.*?)</div>',
            section_html,
            flags=re.I | re.S,
        )
        if meta_match:
            meta_raw = clean_html_text(meta_match.group(1))
        authors, venue, pub_year = parse_meta_line(meta_raw)

        snippet = ""
        sni_match = re.search(
            r'<div[^>]*class="gse_alrt_sni"[^>]*>(.*?)</div>',
            section_html,
            flags=re.I | re.S,
        )
        if sni_match:
            snippet = clean_html_text(sni_match.group(1))

        scholar_info_id = ""
        info_match = re.search(r"[?&]info=([A-Za-z0-9_-]+)", section_html) or re.search(
            r"info:([A-Za-z0-9_-]+):scholar\.google\.com", section_html
        )
        if info_match:
            scholar_info_id = info_match.group(1)

        article_url, scholar_url = unwrap_scholar_url(raw_href)
        arxiv_id, doi = extract_identifiers(article_url, meta_raw)
        pdf_url = derive_pdf_url(article_url, format_tag, arxiv_id)

        papers.append(
            {
                "position": len(papers) + 1,
                "scholar_info_id": scholar_info_id,
                "title": title,
                "authors": authors,
                "venue": venue,
                "publication_year": pub_year,
                "snippet": snippet,
                "format_tag": format_tag,
                "article_url": article_url,
                "pdf_url": pdf_url,
                "scholar_url": scholar_url,
                "arxiv_id": arxiv_id,
                "doi": doi,
            }
        )
    return papers


def parse_email_plaintext(body_text: str) -> list[dict[str, Any]]:
    """Fallback parser when an agent Gmail connector returns plain text instead of HTML."""
    papers: list[dict[str, Any]] = []
    lines = [ln.strip() for ln in body_text.splitlines()]
    i = 0
    while i < len(lines):
        line = lines[i]
        # Look for lines containing a scholar_url or http link nearby
        url_m = re.search(r"<?(https?://[^\s>]+)>?", line)
        if url_m and ("scholar.google." in url_m.group(1) or "arxiv.org" in url_m.group(1) or "doi.org" in url_m.group(1)):
            raw_url = url_m.group(1)
            # Title is typically the text before the URL or the previous non-empty line
            title_cand = re.sub(r"<?https?://[^\s>]+>?", "", line).strip(" -[]")
            if len(title_cand) < 10 and i > 0:
                title_cand = lines[i - 1].strip()
            format_tag = ""
            m_tag = re.match(r"^\[([A-Za-z0-9]+)\]\s*(.+)$", title_cand)
            if m_tag:
                format_tag = m_tag.group(1).upper()
                title_cand = m_tag.group(2).strip()

            if len(title_cand) >= 10 and not title_cand.lower().startswith(("cancel", "list", "this message", "google scholar")):
                meta_line = lines[i + 1] if i + 1 < len(lines) else ""
                snippet = lines[i + 2] if i + 2 < len(lines) else ""
                authors, venue, pub_year = parse_meta_line(meta_line)
                article_url, scholar_url = unwrap_scholar_url(raw_url)
                arxiv_id, doi = extract_identifiers(article_url, meta_line)
                pdf_url = derive_pdf_url(article_url, format_tag, arxiv_id)
                papers.append(
                    {
                        "position": len(papers) + 1,
                        "scholar_info_id": "",
                        "title": title_cand,
                        "authors": authors,
                        "venue": venue,
                        "publication_year": pub_year,
                        "snippet": snippet,
                        "format_tag": format_tag,
                        "article_url": article_url,
                        "pdf_url": pdf_url,
                        "scholar_url": scholar_url,
                        "arxiv_id": arxiv_id,
                        "doi": doi,
                    }
                )
        i += 1
    return papers


def parse_date_flexible(raw: Any) -> tuple[str, str, str]:
    """Return (sent_at_raw, sent_at_iso, sent_date) from RFC2822, ISO, or epoch ms."""
    if raw is None or raw == "":
        now = datetime.now(timezone.utc)
        return now.isoformat(), now.isoformat(), now.strftime("%Y-%m-%d")

    s = str(raw).strip()
    if s.isdigit():
        val = int(s)
        if val > 10_000_000_000:
            val = val / 1000.0
        dt = datetime.fromtimestamp(val, tz=timezone.utc)
        return s, dt.isoformat(), dt.strftime("%Y-%m-%d")

    try:
        dt = parsedate_to_datetime(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return s, dt.astimezone(timezone.utc).isoformat(), dt.strftime("%Y-%m-%d")
    except Exception:
        pass

    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return s, dt.astimezone(timezone.utc).isoformat(), dt.strftime("%Y-%m-%d")
    except Exception:
        pass

    m = re.search(r"(\d{4}-\d{2}-\d{2})", s)
    if m:
        return s, f"{m.group(1)}T00:00:00+00:00", m.group(1)

    now = datetime.now(timezone.utc)
    return s, now.isoformat(), now.strftime("%Y-%m-%d")


def normalize_email_record(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize a flexible email dict from any Gmail connector / MCP / JSON export."""
    body_html = (
        raw.get("body_html")
        or raw.get("html")
        or raw.get("html_body")
        or raw.get("bodyHtml")
        or ""
    )
    body_text = raw.get("body_text") or raw.get("text") or raw.get("body") or raw.get("snippet") or ""

    if not body_html and isinstance(body_text, str) and "<h3" in body_text.lower():
        body_html = body_text

    papers = raw.get("papers")
    if not isinstance(papers, list) or not papers:
        if body_html:
            papers = parse_email_html(str(body_html))
        elif body_text:
            papers = parse_email_plaintext(str(body_text))
        else:
            papers = []

    if not papers:
        return None

    date_input = (
        raw.get("sent_at_raw")
        or raw.get("date")
        or raw.get("sent_at_iso")
        or raw.get("internalDate")
        or raw.get("sent_date")
    )
    sent_raw, sent_iso, sent_date = parse_date_flexible(date_input)
    email_id = str(
        raw.get("email_id")
        or raw.get("id")
        or raw.get("message_id")
        or raw.get("messageId")
        or hashlib.sha1(f"{sent_iso}-{papers[0]['title']}".encode("utf-8")).hexdigest()[:16]
    )

    return {
        "email_id": email_id,
        "sent_at_raw": sent_raw,
        "sent_at_iso": sent_iso,
        "sent_date": sent_date,
        "subject": str(raw.get("subject") or "Recommended articles"),
        "sender": str(
            raw.get("sender") or raw.get("from") or "Google Scholar Alerts <scholaralerts-noreply@google.com>"
        ),
        "paper_count": len(papers),
        "body_html": str(body_html).strip(),
        "papers": papers,
    }


def parse_rfc822_message(msg: py_email.message.Message, fallback_id: str = "") -> dict[str, Any] | None:
    date_raw = (msg.get("Date") or "").strip()
    subj_raw = msg.get("Subject") or "Recommended articles"
    decoded_parts = decode_header(subj_raw)
    subject = "".join(
        p.decode(enc or "utf-8", errors="replace") if isinstance(p, bytes) else str(p)
        for p, enc in decoded_parts
    ).strip()

    body_html = ""
    body_text = ""
    if msg.is_multipart():
        for part in msg.walk():
            ctype = part.get_content_type()
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            decoded = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
            if ctype == "text/html" and not body_html:
                body_html = decoded
            elif ctype == "text/plain" and not body_text:
                body_text = decoded
    else:
        payload = msg.get_payload(decode=True)
        if payload:
            decoded = payload.decode(msg.get_content_charset() or "utf-8", errors="replace")
            if msg.get_content_type() == "text/html":
                body_html = decoded
            else:
                body_text = decoded

    return normalize_email_record(
        {
            "email_id": (msg.get("Message-ID") or fallback_id).strip("<>"),
            "date": date_raw,
            "subject": subject,
            "sender": (msg.get("From") or "").strip(),
            "body_html": body_html,
            "body_text": body_text,
        }
    )


def load_emails_from_path(input_path: Path) -> list[dict[str, Any]]:
    """Load and parse Google Scholar alert emails from JSON, JSONL, .eml, dir of .eml, or .mbox."""
    if not input_path.exists():
        raise FileNotFoundError(f"Input path does not exist: {input_path}")

    out: list[dict[str, Any]] = []

    if input_path.is_dir():
        for eml_file in sorted(input_path.glob("*.eml")):
            msg = py_email.message_from_bytes(eml_file.read_bytes())
            rec = parse_rfc822_message(msg, fallback_id=eml_file.stem)
            if rec:
                out.append(rec)
        return out

    suffix = input_path.suffix.lower()
    if suffix == ".eml":
        msg = py_email.message_from_bytes(input_path.read_bytes())
        rec = parse_rfc822_message(msg, fallback_id=input_path.stem)
        if rec:
            out.append(rec)
        return out

    if suffix == ".mbox":
        mbox = mailbox.mbox(str(input_path))
        for idx, msg in enumerate(mbox):
            rec = parse_rfc822_message(msg, fallback_id=f"mbox-{idx}")
            if rec:
                out.append(rec)
        return out

    raw_text = input_path.read_text(encoding="utf-8", errors="replace").strip()
    if not raw_text:
        return []

    if suffix == ".jsonl":
        for line in raw_text.splitlines():
            line = line.strip()
            if not line:
                continue
            obj = json.loads(line)
            rec = normalize_email_record(obj)
            if rec:
                out.append(rec)
        return out

    # Standard .json (list, or {"emails": [...]}, or {"messages": [...]}, or single email object)
    parsed = json.loads(raw_text)
    if isinstance(parsed, list):
        items = parsed
    elif isinstance(parsed, dict):
        items = parsed.get("emails") or parsed.get("messages") or [parsed]
    else:
        items = []

    for obj in items:
        if isinstance(obj, dict):
            rec = normalize_email_record(obj)
            if rec:
                out.append(rec)
    return out
