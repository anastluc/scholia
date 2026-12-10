"""Zero-dependency local HTTP server for browsing Scholia briefings from SQLite."""

from __future__ import annotations

import json
import mimetypes
import re
import sqlite3
import threading
import urllib.parse
import uuid
import webbrowser
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .db import connect_db
from .decks import PALETTES, monogram_letter, short_author_label


def find_web_dist() -> Path:
    repo_root = Path(__file__).resolve().parent.parent
    candidates = [
        repo_root / "web" / "dist",
        Path.cwd() / "web" / "dist",
    ]
    for c in candidates:
        if (c / "index.html").exists():
            return c
    return candidates[0]


def row_to_paper_dto(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    pid = int(d["paper_id"])
    topics = json.loads(d["topics_json"]) if d.get("topics_json") else [d.get("primary_topic") or "Research"]
    palette = json.loads(d["palette_json"]) if d.get("palette_json") else PALETTES["pine"]
    slides = json.loads(d["slides_json"]) if d.get("slides_json") else []
    local_pdf_path = d.get("local_pdf_path") or ""
    has_local_pdf = bool(local_pdf_path and Path(local_pdf_path).exists())

    return {
        "paperId": pid,
        "docId": str(pid),
        "title": d["title"],
        "authors": d.get("authors") or "",
        "shortAuthor": short_author_label(d.get("authors")),
        "monogram": monogram_letter(d.get("authors"), d["title"]),
        "venue": d.get("venue") or "",
        "publicationYear": d.get("publication_year"),
        "snippet": d.get("snippet") or "",
        "caption": d.get("caption") or d.get("snippet") or d["title"],
        "articleUrl": d.get("article_url") or "",
        "pdfUrl": d.get("pdf_url") or (f"https://arxiv.org/pdf/{d['arxiv_id']}.pdf" if d.get("arxiv_id") else ""),
        "localPdfPath": local_pdf_path,
        "localPdfUrl": f"/api/pdfs/{pid}" if has_local_pdf else "",
        "oaSource": d.get("oa_source") or "",
        "scholarUrl": d.get("scholar_url") or "",
        "arxivId": d.get("arxiv_id") or "",
        "doi": d.get("doi") or "",
        "firstRecommendedDate": d.get("first_recommended_date") or "",
        "lastRecommendedDate": d.get("last_recommended_date") or "",
        "timesRecommended": int(d.get("times_recommended") or 1),
        "primaryTopic": d.get("primary_topic") or topics[0],
        "topics": topics,
        "palette": palette,
        "hasCustomCover": False,
        "coverUrl": "",
        "storagePdfPath": "",
        "storagePdfUrl": "",
        "hasStoragePdf": False,
        "hasLocalPdf": has_local_pdf,
        "slideCount": len(slides),
        "readMinutes": int(d.get("read_minutes") or 1),
        "slides": slides,
        "bibtex": d.get("bibtex") or "",
        "likeCount": int(d.get("like_count") or 0),
        "commentCount": int(d.get("comment_count") or 0),
        "featuredRank": 0 if d.get("has_custom_deck") else 9999,
    }


def make_handler(db_path: Path, dist_dir: Path) -> type[BaseHTTPRequestHandler]:
    db_lock = threading.Lock()

    class ScholiaHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            # Concise access log for API calls only
            if args and isinstance(args[0], str) and "/api/" in args[0]:
                super().log_message(fmt, *args)

        def _send_json(self, payload: Any, status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _read_json(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}

        def _conn(self) -> sqlite3.Connection:
            return connect_db(db_path)

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path
            qs = urllib.parse.parse_qs(parsed.query)

            if path == "/api/health":
                self._send_json({"ok": True, "mode": "local", "db": str(db_path)})
                return

            if path == "/api/stats":
                self._handle_stats()
                return

            if path == "/api/papers":
                self._handle_papers(qs)
                return

            if path == "/api/search":
                self._handle_search(qs)
                return

            if path == "/api/user/state":
                self._handle_user_state()
                return

            m_notes = re.match(r"^/api/papers/(\d+)/notes$", path)
            if m_notes:
                self._handle_get_notes(int(m_notes.group(1)))
                return

            m_pdf = re.match(r"^/api/pdfs/(\d+)$", path)
            if m_pdf:
                self._handle_serve_pdf(int(m_pdf.group(1)))
                return

            self._serve_static(path)

        def do_PUT(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/user/profile":
                body = self._read_json()
                with db_lock:
                    conn = self._conn()
                    row = conn.execute("SELECT profile_json FROM user_profile WHERE id = 1").fetchone()
                    current = json.loads(row["profile_json"]) if row else {}
                    current.update(body)
                    now = datetime.now(timezone.utc).isoformat()
                    conn.execute(
                        """
                        INSERT INTO user_profile (id, profile_json, updated_at)
                        VALUES (1, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET profile_json = excluded.profile_json, updated_at = excluded.updated_at
                        """,
                        (json.dumps(current, ensure_ascii=False), now),
                    )
                    conn.commit()
                    conn.close()
                self._send_json({"ok": True})
                return
            self._send_json({"error": "Not found"}, 404)

        def do_POST(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            path = parsed.path

            m_like = re.match(r"^/api/papers/(\d+)/like$", path)
            if m_like:
                pid = int(m_like.group(1))
                with db_lock:
                    conn = self._conn()
                    exists = conn.execute("SELECT 1 FROM user_likes WHERE paper_id = ?", (pid,)).fetchone()
                    if exists:
                        conn.execute("DELETE FROM user_likes WHERE paper_id = ?", (pid,))
                        conn.execute("UPDATE papers SET like_count = MAX(0, like_count - 1) WHERE paper_id = ?", (pid,))
                        liked = False
                    else:
                        conn.execute(
                            "INSERT INTO user_likes (paper_id, liked_at) VALUES (?, ?)",
                            (pid, datetime.now(timezone.utc).isoformat()),
                        )
                        conn.execute("UPDATE papers SET like_count = like_count + 1 WHERE paper_id = ?", (pid,))
                        liked = True
                    cnt = conn.execute("SELECT like_count FROM papers WHERE paper_id = ?", (pid,)).fetchone()
                    conn.commit()
                    conn.close()
                self._send_json({"liked": liked, "likeCount": int(cnt["like_count"]) if cnt else 0})
                return

            m_save = re.match(r"^/api/papers/(\d+)/save$", path)
            if m_save:
                pid = int(m_save.group(1))
                with db_lock:
                    conn = self._conn()
                    exists = conn.execute("SELECT 1 FROM user_saved WHERE paper_id = ?", (pid,)).fetchone()
                    if exists:
                        conn.execute("DELETE FROM user_saved WHERE paper_id = ?", (pid,))
                        saved = False
                    else:
                        conn.execute(
                            "INSERT INTO user_saved (paper_id, saved_at) VALUES (?, ?)",
                            (pid, datetime.now(timezone.utc).isoformat()),
                        )
                        saved = True
                    conn.commit()
                    conn.close()
                self._send_json({"saved": saved})
                return

            m_read = re.match(r"^/api/papers/(\d+)/read$", path)
            if m_read:
                pid = int(m_read.group(1))
                body = self._read_json()
                slide_idx = int(body.get("slideIndex", 1))
                with db_lock:
                    conn = self._conn()
                    conn.execute(
                        """
                        INSERT INTO user_read (paper_id, last_slide, read_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(paper_id) DO UPDATE SET last_slide = excluded.last_slide, read_at = excluded.read_at
                        """,
                        (pid, slide_idx, datetime.now(timezone.utc).isoformat()),
                    )
                    conn.commit()
                    conn.close()
                self._send_json({"ok": True})
                return

            if path == "/api/collections":
                body = self._read_json()
                name = str(body.get("name") or "Reading Folder").strip()[:80]
                initial_pid = body.get("initialPaperId")
                paper_ids = [str(initial_pid)] if initial_pid else []
                col_id = uuid.uuid4().hex[:12]
                created_at = datetime.now(timezone.utc).isoformat()
                with db_lock:
                    conn = self._conn()
                    conn.execute(
                        "INSERT INTO collections (id, name, description, paper_ids_json, created_at) VALUES (?, ?, '', ?, ?)",
                        (col_id, name, json.dumps(paper_ids), created_at),
                    )
                    conn.commit()
                    conn.close()
                self._send_json(
                    {"id": col_id, "name": name, "description": "", "paperIds": paper_ids, "createdAt": created_at}
                )
                return

            m_col_toggle = re.match(r"^/api/collections/([^/]+)/toggle$", path)
            if m_col_toggle:
                col_id = urllib.parse.unquote(m_col_toggle.group(1))
                body = self._read_json()
                pid = str(body.get("paperId") or "")
                with db_lock:
                    conn = self._conn()
                    row = conn.execute("SELECT * FROM collections WHERE id = ?", (col_id,)).fetchone()
                    if not row:
                        conn.close()
                        self._send_json({"error": "Collection not found"}, 404)
                        return
                    ids: list[str] = json.loads(row["paper_ids_json"])
                    if pid in ids:
                        ids = [x for x in ids if x != pid]
                    elif pid:
                        ids.append(pid)
                    conn.execute("UPDATE collections SET paper_ids_json = ? WHERE id = ?", (json.dumps(ids), col_id))
                    conn.commit()
                    conn.close()
                self._send_json(
                    {
                        "id": col_id,
                        "name": row["name"],
                        "description": row["description"],
                        "paperIds": ids,
                        "createdAt": row["created_at"],
                    }
                )
                return

            m_notes_add = re.match(r"^/api/papers/(\d+)/notes$", path)
            if m_notes_add:
                pid = int(m_notes_add.group(1))
                body = self._read_json()
                text = str(body.get("text") or "").strip()[:1200]
                if not text:
                    self._send_json({"error": "Empty note"}, 400)
                    return
                note_id = uuid.uuid4().hex[:12]
                slide_idx = int(body.get("slideIndex", 0))
                handle = str(body.get("authorHandle") or "local-scholar")[:40]
                created_at = datetime.now(timezone.utc).isoformat()
                with db_lock:
                    conn = self._conn()
                    conn.execute(
                        """
                        INSERT INTO notes (id, paper_id, author_handle, text, slide_index, like_count, created_at)
                        VALUES (?, ?, ?, ?, ?, 0, ?)
                        """,
                        (note_id, pid, handle, text, slide_idx, created_at),
                    )
                    conn.execute("UPDATE papers SET comment_count = comment_count + 1 WHERE paper_id = ?", (pid,))
                    conn.commit()
                    conn.close()
                self._send_json(
                    {
                        "id": note_id,
                        "authorUid": "local",
                        "authorHandle": handle,
                        "text": text,
                        "slideIndex": slide_idx,
                        "likeCount": 0,
                        "createdAt": created_at,
                    }
                )
                return

            m_note_like = re.match(r"^/api/papers/(\d+)/notes/([^/]+)/like$", path)
            if m_note_like:
                note_id = urllib.parse.unquote(m_note_like.group(2))
                with db_lock:
                    conn = self._conn()
                    conn.execute("UPDATE notes SET like_count = like_count + 1 WHERE id = ?", (note_id,))
                    row = conn.execute("SELECT like_count FROM notes WHERE id = ?", (note_id,)).fetchone()
                    conn.commit()
                    conn.close()
                self._send_json({"likeCount": int(row["like_count"]) if row else 0})
                return

            self._send_json({"error": "Not found"}, 404)

        def do_DELETE(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            m_note_del = re.match(r"^/api/papers/(\d+)/notes/([^/]+)$", parsed.path)
            if m_note_del:
                pid = int(m_note_del.group(1))
                note_id = urllib.parse.unquote(m_note_del.group(2))
                with db_lock:
                    conn = self._conn()
                    cur = conn.execute("DELETE FROM notes WHERE id = ? AND paper_id = ?", (note_id, pid))
                    if cur.rowcount > 0:
                        conn.execute(
                            "UPDATE papers SET comment_count = MAX(0, comment_count - 1) WHERE paper_id = ?", (pid,)
                        )
                    conn.commit()
                    conn.close()
                self._send_json({"ok": True})
                return
            self._send_json({"error": "Not found"}, 404)

        def _handle_stats(self) -> None:
            conn = self._conn()
            cur = conn.cursor()
            total_papers = cur.execute("SELECT COUNT(*) FROM papers").fetchone()[0]
            total_emails = cur.execute("SELECT COUNT(*) FROM emails").fetchone()[0]
            total_recs = cur.execute("SELECT COUNT(*) FROM recommendations").fetchone()[0]
            local_pdfs = cur.execute(
                "SELECT COUNT(*) FROM papers WHERE local_pdf_path IS NOT NULL AND local_pdf_path != ''"
            ).fetchone()[0]
            custom_decks = cur.execute("SELECT COUNT(*) FROM decks WHERE has_custom_deck = 1").fetchone()[0]
            dates = cur.execute("SELECT MIN(sent_date), MAX(sent_date) FROM emails").fetchone()

            topic_rows = cur.execute("SELECT primary_topic, palette_json, COUNT(*) AS cnt FROM decks GROUP BY primary_topic ORDER BY cnt DESC").fetchall()
            topics = []
            for r in topic_rows:
                pal = json.loads(r["palette_json"]) if r["palette_json"] else PALETTES["pine"]
                topics.append({"name": r["primary_topic"], "count": int(r["cnt"]), "dot": pal.get("dot", "#2D7A62")})

            conn.close()
            self._send_json(
                {
                    "totalPapers": total_papers,
                    "totalEmails": total_emails,
                    "totalRecommendations": total_recs,
                    "dateMin": dates[0] or "",
                    "dateMax": dates[1] or "",
                    "localPdfCount": local_pdfs,
                    "customCoverCount": 0,
                    "featuredCount": custom_decks,
                    "topics": topics,
                }
            )

        def _handle_papers(self, qs: dict[str, list[str]]) -> None:
            tab = (qs.get("tab") or ["for-you"])[0]
            sort = (qs.get("sort") or ["default"])[0]
            topic = (qs.get("topic") or [""])[0].strip()
            offset = max(0, int((qs.get("offset") or ["0"])[0]))
            limit = max(1, min(100, int((qs.get("limit") or ["20"])[0])))

            conn = self._conn()
            where_clauses: list[str] = []
            params: list[Any] = []
            if topic:
                where_clauses.append("d.primary_topic = ?")
                params.append(topic)

            where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

            if tab == "trending" or sort == "recommended":
                order_sql = "ORDER BY p.times_recommended DESC, p.last_recommended_date DESC, p.paper_id DESC"
            elif sort == "with-pdf":
                order_sql = "ORDER BY (CASE WHEN p.local_pdf_path != '' THEN 1 ELSE 0 END) DESC, p.last_recommended_date DESC, p.paper_id DESC"
            else:
                order_sql = "ORDER BY p.last_recommended_date DESC, p.paper_id DESC"

            total = conn.execute(
                f"SELECT COUNT(*) FROM papers p JOIN decks d ON d.paper_id = p.paper_id {where_sql}",
                params,
            ).fetchone()[0]

            rows = conn.execute(
                f"""
                SELECT p.*, d.primary_topic, d.topics_json, d.palette_json, d.caption,
                       d.slides_json, d.bibtex, d.read_minutes, d.has_custom_deck
                FROM papers p
                JOIN decks d ON d.paper_id = p.paper_id
                {where_sql}
                {order_sql}
                LIMIT ? OFFSET ?
                """,
                [*params, limit, offset],
            ).fetchall()
            conn.close()

            items = [row_to_paper_dto(r) for r in rows]
            self._send_json({"papers": items, "total": total, "hasMore": offset + len(items) < total})

        def _handle_search(self, qs: dict[str, list[str]]) -> None:
            q_raw = (qs.get("q") or [""])[0].strip()
            limit = max(1, min(100, int((qs.get("limit") or ["40"])[0])))
            if not q_raw:
                self._send_json({"papers": [], "total": 0, "hasMore": False})
                return

            conn = self._conn()
            rows = []
            # Clean FTS5 query tokens safely
            tokens = re.findall(r"[A-Za-z0-9]{2,}", q_raw)
            if tokens:
                fts_query = " AND ".join(f'"{t}"*' for t in tokens[:6])
                try:
                    rows = conn.execute(
                        """
                        SELECT p.*, d.primary_topic, d.topics_json, d.palette_json, d.caption,
                               d.slides_json, d.bibtex, d.read_minutes, d.has_custom_deck
                        FROM papers_fts fts
                        JOIN papers p ON p.paper_id = fts.rowid
                        JOIN decks d ON d.paper_id = p.paper_id
                        WHERE papers_fts MATCH ?
                        ORDER BY rank, p.last_recommended_date DESC
                        LIMIT ?
                        """,
                        (fts_query, limit),
                    ).fetchall()
                except sqlite3.OperationalError:
                    rows = []

            if not rows:
                like = f"%{q_raw}%"
                rows = conn.execute(
                    """
                    SELECT p.*, d.primary_topic, d.topics_json, d.palette_json, d.caption,
                           d.slides_json, d.bibtex, d.read_minutes, d.has_custom_deck
                    FROM papers p
                    JOIN decks d ON d.paper_id = p.paper_id
                    WHERE p.title LIKE ? OR p.authors LIKE ? OR p.venue LIKE ? OR p.snippet LIKE ?
                    ORDER BY p.last_recommended_date DESC
                    LIMIT ?
                    """,
                    (like, like, like, like, limit),
                ).fetchall()

            conn.close()
            items = [row_to_paper_dto(r) for r in rows]
            self._send_json({"papers": items, "total": len(items), "hasMore": False})

        def _handle_user_state(self) -> None:
            conn = self._conn()
            prof_row = conn.execute("SELECT profile_json FROM user_profile WHERE id = 1").fetchone()
            profile = json.loads(prof_row["profile_json"]) if prof_row else {}
            liked_ids = [str(r["paper_id"]) for r in conn.execute("SELECT paper_id FROM user_likes").fetchall()]
            saved_ids = [str(r["paper_id"]) for r in conn.execute("SELECT paper_id FROM user_saved").fetchall()]
            read_ids = [
                str(r["paper_id"])
                for r in conn.execute("SELECT paper_id FROM user_read ORDER BY read_at DESC LIMIT 60").fetchall()
            ]
            collections = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "description": r["description"] or "",
                    "paperIds": json.loads(r["paper_ids_json"]),
                    "createdAt": r["created_at"],
                }
                for r in conn.execute("SELECT * FROM collections ORDER BY created_at DESC").fetchall()
            ]
            conn.close()
            self._send_json(
                {
                    "profile": profile,
                    "likedIds": liked_ids,
                    "savedIds": saved_ids,
                    "readIds": read_ids,
                    "collections": collections,
                }
            )

        def _handle_get_notes(self, paper_id: int) -> None:
            conn = self._conn()
            rows = conn.execute(
                "SELECT * FROM notes WHERE paper_id = ? ORDER BY created_at DESC",
                (paper_id,),
            ).fetchall()
            conn.close()
            comments = [
                {
                    "id": r["id"],
                    "authorUid": "local",
                    "authorHandle": r["author_handle"],
                    "text": r["text"],
                    "slideIndex": int(r["slide_index"]),
                    "likeCount": int(r["like_count"]),
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]
            self._send_json({"comments": comments})

        def _handle_serve_pdf(self, paper_id: int) -> None:
            conn = self._conn()
            row = conn.execute("SELECT local_pdf_path FROM papers WHERE paper_id = ?", (paper_id,)).fetchone()
            conn.close()
            if not row or not row["local_pdf_path"]:
                self.send_error(HTTPStatus.NOT_FOUND, "PDF not harvested locally")
                return
            pdf_file = Path(row["local_pdf_path"])
            if not pdf_file.exists():
                self.send_error(HTTPStatus.NOT_FOUND, "Local PDF file missing on disk")
                return
            data = pdf_file.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Disposition", f'inline; filename="{pdf_file.name}"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _serve_static(self, req_path: str) -> None:
            if not (dist_dir / "index.html").exists():
                msg = (
                    "Scholia web bundle not built yet. Run:\n"
                    "  cd web && npm install && npm run build\n"
                    "Then restart `scholia serve`."
                ).encode("utf-8")
                self.send_response(503)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(msg)))
                self.end_headers()
                self.wfile.write(msg)
                return

            rel = req_path.lstrip("/")
            target = (dist_dir / rel).resolve() if rel else (dist_dir / "index.html").resolve()
            try:
                target.relative_to(dist_dir.resolve())
            except ValueError:
                self.send_error(HTTPStatus.FORBIDDEN)
                return

            if not target.exists() or target.is_dir():
                target = (dist_dir / "index.html").resolve()

            if target.name == "index.html":
                html_text = target.read_text(encoding="utf-8")
                injection = '<script>window.__SCHOLIA_MODE__="local";</script>'
                if "</head>" in html_text:
                    html_text = html_text.replace("</head>", f"  {injection}\n  </head>", 1)
                else:
                    html_text = injection + html_text
                data = html_text.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
                return

            mime, _ = mimetypes.guess_type(str(target))
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return ScholiaHandler


def serve_local(
    db_path: Path,
    host: str = "127.0.0.1",
    port: int = 8765,
    open_browser: bool = False,
    dist_dir: Path | None = None,
) -> None:
    resolved_dist = dist_dir or find_web_dist()
    handler_cls = make_handler(db_path, resolved_dist)
    server = ThreadingHTTPServer((host, port), handler_cls)
    url = f"http://{host}:{port}"
    print(f"[serve] Scholia local briefing studio running at {url}")
    print(f"[serve] Database: {db_path}")
    print("[serve] Press Ctrl+C to stop.")
    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[serve] Shutting down cleanly.")
    finally:
        server.server_close()
