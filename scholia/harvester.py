"""Open-access PDF harvester and full-text insight extractor for Scholia.

Resolves openly accessible PDFs from:
1. Direct arXiv PDF links
2. Direct [PDF] links from Google Scholar alerts
3. OpenAlex public open-access API (DOI or title match, no API key required)
4. Unpaywall open-access API (when DOI + polite email are available)
5. Semantic Scholar public open-access PDF lookup
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

try:
    import pymupdf  # type: ignore
except ImportError:
    pymupdf = None

USER_AGENT = "ScholiaOpenAccessHarvester/0.2 (+https://github.com/anastluc/scholia)"


def slugify(text: str, max_len: int = 50) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "_", text or "").strip("_")
    return s[:max_len] or "paper"


def build_pdf_filename(paper_id: int, arxiv_id: str, title: str) -> str:
    if arxiv_id:
        safe_arxiv = arxiv_id.replace("/", "_")
        return f"{paper_id}_arXiv_{safe_arxiv}_{slugify(title, 36)}.pdf"
    return f"{paper_id}_{slugify(title, 50)}.pdf"


def http_get_json(url: str, timeout: int = 12) -> dict[str, Any] | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except Exception:
        return None


def lookup_openalex_pdf(doi: str, title: str) -> tuple[str, str]:
    """Query OpenAlex free OA index by DOI or exact title. Returns (pdf_url, source_label)."""
    if doi:
        encoded = urllib.parse.quote(f"https://doi.org/{doi}", safe="")
        data = http_get_json(f"https://api.openalex.org/works/{encoded}")
        if data:
            oa = data.get("best_oa_location") or {}
            pdf_url = oa.get("pdf_url") or (data.get("open_access") or {}).get("oa_url") or ""
            if pdf_url:
                return pdf_url, "openalex"

    if title and len(title) >= 16:
        q = urllib.parse.quote(title[:160])
        data = http_get_json(f"https://api.openalex.org/works?search={q}&per-page=3&filter=is_oa:true")
        results = (data or {}).get("results") or []
        norm_target = re.sub(r"[^a-z0-9]+", "", title.lower())
        for item in results:
            cand_title = item.get("title") or ""
            norm_cand = re.sub(r"[^a-z0-9]+", "", cand_title.lower())
            if norm_cand and (norm_cand == norm_target or norm_target in norm_cand or norm_cand in norm_target):
                oa = item.get("best_oa_location") or {}
                pdf_url = oa.get("pdf_url") or ""
                if pdf_url:
                    return pdf_url, "openalex"
    return "", ""


def lookup_unpaywall_pdf(doi: str) -> tuple[str, str]:
    if not doi:
        return "", ""
    polite_email = os.environ.get("SCHOLIA_CONTACT_EMAIL") or os.environ.get("GMAIL_ADDRESS") or "scholia@example.org"
    encoded = urllib.parse.quote(doi, safe="")
    data = http_get_json(f"https://api.unpaywall.org/v2/{encoded}?email={urllib.parse.quote(polite_email)}")
    if not data:
        return "", ""
    best = data.get("best_oa_location") or {}
    pdf_url = best.get("url_for_pdf") or ""
    if pdf_url:
        return pdf_url, "unpaywall"
    return "", ""


def lookup_semantic_scholar_pdf(doi: str, arxiv_id: str) -> tuple[str, str]:
    ident = f"DOI:{doi}" if doi else (f"ARXIV:{arxiv_id}" if arxiv_id else "")
    if not ident:
        return "", ""
    url = f"https://api.semanticscholar.org/graph/v1/paper/{urllib.parse.quote(ident, safe=':')}?fields=openAccessPdf"
    data = http_get_json(url)
    oa = (data or {}).get("openAccessPdf") or {}
    pdf_url = oa.get("url") or ""
    if pdf_url:
        return pdf_url, "semantic_scholar"
    return "", ""


def download_pdf_file(url: str, dest: Path, timeout: int = 25) -> tuple[bool, str]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; ScholiaHarvester/0.2)",
            "Accept": "application/pdf,application/octet-stream;q=0.9,*/*;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            chunk = resp.read()
            if not chunk.startswith(b"%PDF-"):
                idx = chunk.find(b"%PDF-")
                if idx == -1 or idx > 1024:
                    return False, "Not a valid PDF (HTML/paywall)"
                chunk = chunk[idx:]
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(chunk)
            return True, f"{len(chunk) / 1024:.1f} KB"
    except Exception as exc:
        return False, str(exc)


def _split_sentences(text: str) -> list[str]:
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    cleaned = re.sub(r"^(Abstract|Summary)\s*[:—\-]?\s*", "", cleaned, flags=re.I)
    if not cleaned:
        return []
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", cleaned) if len(s.strip()) > 22]


def extract_pdf_insights(pdf_path: Path) -> dict[str, Any]:
    """Extract abstract, method, finding, quantitative metric, and page count from a local PDF."""
    out: dict[str, Any] = {"pages": 0, "abstract": "", "method": "", "finding": "", "metric": None}
    if pymupdf is None or not pdf_path.exists():
        return out
    try:
        doc = pymupdf.open(pdf_path)
        out["pages"] = len(doc)
        front = "\n".join(doc[i].get_text("text") for i in range(min(2, len(doc))))
        back = ""
        if len(doc) >= 3:
            back = "\n".join(doc[i].get_text("text") for i in range(max(2, len(doc) - 3), len(doc)))
        doc.close()
    except Exception:
        return out

    front_clean = re.sub(r"\s+", " ", re.sub(r"-\s*\n\s*", "", front))
    back_clean = re.sub(r"\s+", " ", re.sub(r"-\s*\n\s*", "", back))

    m_abs = re.search(
        r"\bAbstract\b[\s—:\.\-]*(.{120,1600}?)(?=\b(?:1\.?\s+Introduction|Introduction|Keywords|Index Terms|CCS Concepts)\b)",
        front_clean,
        re.I,
    )
    abstract_text = m_abs.group(1).strip() if m_abs else front_clean[:1200]
    abs_sents = _split_sentences(abstract_text)
    if abs_sents:
        out["abstract"] = " ".join(abs_sents[:3])[:460]

    m_num = re.search(
        r"(\+?\d{1,3}(?:\.\d+)?\s*(?:%|pp|percentage points|x|×)|\b\d{1,3},\d{3}\b)",
        abstract_text,
    )
    if m_num:
        val = m_num.group(1).strip()
        host = next((s for s in abs_sents if val in s), "")
        if host:
            label = host[:105].rstrip(" ,;:") + ("…" if len(host) > 105 else "")
            out["metric"] = {"value": val, "label": label}

    method_sents = [
        s
        for s in abs_sents
        if re.search(
            r"\b(propose|introduce|present|develop|framework|method|approach|architecture|model|algorithm|dataset|experiment)\b",
            s,
            re.I,
        )
    ]
    if method_sents:
        out["method"] = " ".join(method_sents[:2])[:340]

    result_sents = [
        s
        for s in abs_sents
        if re.search(r"\b(show|demonstrate|achieve|outperform|improve|find|reveal|result|evaluat|significant)\b", s, re.I)
    ]
    if result_sents:
        out["finding"] = " ".join(result_sents[:2])[:340]
    elif back_clean:
        m_conc = re.search(r"\b(?:Conclusion|Discussion|Limitations)\b[\s—:\.\-]*(.{100,800})", back_clean, re.I)
        if m_conc:
            c_sents = _split_sentences(m_conc.group(1))
            if c_sents:
                out["finding"] = " ".join(c_sents[:2])[:320]

    return out


def harvest_open_access_pdfs(
    conn: sqlite3.Connection,
    pdfs_dir: Path,
    limit: int = 30,
    arxiv_only: bool = False,
    lookup_oa: bool = True,
    year: int | None = None,
    search_query: str | None = None,
) -> dict[str, int]:
    """Harvest openly accessible PDFs for papers missing local copies and extract text."""
    cur = conn.cursor()
    params: list[Any] = []

    if search_query:
        sql = """
            SELECT p.* FROM papers_fts fts
            JOIN papers p ON p.paper_id = fts.rowid
            WHERE papers_fts MATCH ?
              AND (p.local_pdf_path IS NULL OR p.local_pdf_path = '')
        """
        params.append(search_query)
    else:
        sql = """
            SELECT p.* FROM papers p
            WHERE (p.local_pdf_path IS NULL OR p.local_pdf_path = '')
        """

    if arxiv_only:
        sql += " AND p.arxiv_id != ''"
    elif not lookup_oa:
        sql += " AND (p.pdf_url != '' OR p.arxiv_id != '')"

    if year is not None:
        sql += " AND p.publication_year = ?"
        params.append(year)

    sql += " ORDER BY p.last_recommended_date DESC, p.paper_id DESC"
    if limit > 0:
        sql += " LIMIT ?"
        params.append(limit)

    rows = cur.execute(sql, params).fetchall()
    print(f"[harvest] Checking {len(rows)} paper(s) for open-access PDFs...")

    downloaded = 0
    already_present = 0
    unavailable = 0

    for idx, row in enumerate(rows, 1):
        pid = int(row["paper_id"])
        title = row["title"]
        arxiv_id = (row["arxiv_id"] or "").strip()
        doi = (row["doi"] or "").strip()
        direct_pdf = (row["pdf_url"] or "").strip()

        fname = build_pdf_filename(pid, arxiv_id, title)
        dest = pdfs_dir / fname

        if dest.exists() and dest.stat().st_size > 1000:
            insights = extract_pdf_insights(dest)
            cur.execute(
                """
                UPDATE papers
                SET local_pdf_path = ?, oa_source = COALESCE(NULLIF(oa_source, ''), 'local'),
                    pdf_pages = ?, pdf_abstract = ?, pdf_method = ?, pdf_finding = ?, pdf_metric_json = ?
                WHERE paper_id = ?
                """,
                (
                    str(dest),
                    insights["pages"],
                    insights["abstract"],
                    insights["method"],
                    insights["finding"],
                    json.dumps(insights["metric"]) if insights["metric"] else "",
                    pid,
                ),
            )
            conn.commit()
            already_present += 1
            continue

        # Candidate open-access URLs in priority order
        candidates: list[tuple[str, str]] = []
        if arxiv_id:
            candidates.append((f"https://arxiv.org/pdf/{arxiv_id}.pdf", "arxiv"))
        if direct_pdf and (not candidates or direct_pdf != candidates[0][0]):
            candidates.append((direct_pdf, "scholar_link"))

        if not candidates and lookup_oa and not arxiv_only:
            oa_url, oa_src = lookup_openalex_pdf(doi, title)
            if oa_url:
                candidates.append((oa_url, oa_src))
            elif doi:
                up_url, up_src = lookup_unpaywall_pdf(doi)
                if up_url:
                    candidates.append((up_url, up_src))
                else:
                    s2_url, s2_src = lookup_semantic_scholar_pdf(doi, arxiv_id)
                    if s2_url:
                        candidates.append((s2_url, s2_src))

        success = False
        for cand_url, src_name in candidates:
            print(f"[{idx}/{len(rows)}] #{pid} ({src_name}): {title[:64]}...")
            ok, msg = download_pdf_file(cand_url, dest)
            if ok:
                insights = extract_pdf_insights(dest)
                cur.execute(
                    """
                    UPDATE papers
                    SET local_pdf_path = ?, pdf_url = COALESCE(NULLIF(pdf_url, ''), ?),
                        oa_source = ?, pdf_pages = ?, pdf_abstract = ?, pdf_method = ?,
                        pdf_finding = ?, pdf_metric_json = ?
                    WHERE paper_id = ?
                    """,
                    (
                        str(dest),
                        cand_url,
                        src_name,
                        insights["pages"],
                        insights["abstract"],
                        insights["method"],
                        insights["finding"],
                        json.dumps(insights["metric"]) if insights["metric"] else "",
                        pid,
                    ),
                )
                conn.commit()
                downloaded += 1
                print(f"    -> Saved {fname} ({msg}, {insights['pages']} pp.)")
                success = True
                break
            else:
                print(f"    -> Skipped ({msg})")

        if not success:
            unavailable += 1
        time.sleep(0.35)

    return {"downloaded": downloaded, "already_present": already_present, "unavailable": unavailable}
