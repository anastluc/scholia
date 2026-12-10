"""End-to-end tests for Scholia parser, SQLite DB, deck builder, and local HTTP server."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from scholia.db import connect_db, get_sync_status, upsert_emails_and_papers
from scholia.decks import build_all_decks
from scholia.demo import seed_demo_database
from scholia.parser import load_emails_from_path, parse_email_html
from scholia.server import find_web_dist, make_handler

SAMPLE_SCHOLAR_HTML = """
<html><body>
  <h3><span>[PDF]</span> <a href="https://scholar.google.com/scholar_url?url=https%3A%2F%2Farxiv.org%2Fpdf%2F2501.12345.pdf&hl=en" class="gse_alrt_title">Structured Visual Summaries Improve Literature Screening</a></h3>
  <div style="color:#006621">A Researcher, B Collaborator - Journal of Research Methods, 2026</div>
  <div class="gse_alrt_sni">We evaluate 5-card visual summaries across 120 researchers and find a 42% speedup in literature triage.</div>
</body></html>
"""


class ScholiaPipelineTest(unittest.TestCase):
    def test_html_parser_and_ingest_json(self) -> None:
        papers = parse_email_html(SAMPLE_SCHOLAR_HTML)
        self.assertEqual(len(papers), 1)
        p = papers[0]
        self.assertEqual(p["title"], "Structured Visual Summaries Improve Literature Screening")
        self.assertEqual(p["arxiv_id"], "2501.12345")
        self.assertEqual(p["pdf_url"], "https://arxiv.org/pdf/2501.12345.pdf")
        self.assertEqual(p["publication_year"], 2026)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            export_file = tmp_path / "fetched.json"
            export_file.write_text(
                json.dumps(
                    [
                        {
                            "id": "msg-001",
                            "date": "Mon, 07 Dec 2026 09:00:00 +0000",
                            "subject": "Recommended articles",
                            "from": "Google Scholar Alerts <scholaralerts-noreply@google.com>",
                            "body_html": SAMPLE_SCHOLAR_HTML,
                        }
                    ]
                ),
                encoding="utf-8",
            )
            emails = load_emails_from_path(export_file)
            self.assertEqual(len(emails), 1)

            conn = connect_db(tmp_path / "scholia.db")
            res = upsert_emails_and_papers(conn, emails)
            self.assertEqual(res["new_emails"], 1)
            self.assertEqual(res["new_papers"], 1)

            deck_res = build_all_decks(conn, data_dir=tmp_path)
            self.assertEqual(deck_res["decks_built"], 1)

            status = get_sync_status(conn)
            self.assertEqual(status["total_papers"], 1)
            self.assertIn("after:2026/12/04", status["recommended_gmail_query"])
            conn.close()

    def test_local_http_server_api_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            db_path = tmp_path / "scholia.db"
            conn = connect_db(db_path)
            seed_demo_database(conn)

            # Create a dummy valid PDF and link it to paper #1
            dummy_pdf = tmp_path / "sample.pdf"
            dummy_pdf.write_bytes(b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
            conn.execute("UPDATE papers SET local_pdf_path = ? WHERE paper_id = 1", (str(dummy_pdf),))
            conn.commit()
            conn.close()

            srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(db_path, find_web_dist()))
            port = srv.server_address[1]
            thread = threading.Thread(target=srv.serve_forever, daemon=True)
            thread.start()

            base = f"http://127.0.0.1:{port}"
            try:
                # 1. HTML local-mode injection (when web/dist exists)
                if (find_web_dist() / "index.html").exists():
                    with urllib.request.urlopen(base + "/") as resp:
                        body = resp.read()
                        self.assertEqual(resp.status, 200)
                        self.assertIn(b'window.__SCHOLIA_MODE__="local"', body)

                # 2. Stats & Papers
                with urllib.request.urlopen(base + "/api/stats") as resp:
                    stats = json.loads(resp.read())
                self.assertEqual(stats["totalPapers"], 6)
                self.assertEqual(stats["localPdfCount"], 1)

                with urllib.request.urlopen(base + "/api/papers?limit=10") as resp:
                    papers = json.loads(resp.read())["papers"]
                self.assertEqual(len(papers), 6)
                self.assertEqual(papers[0]["slideCount"], 5)

                # 3. FTS5 search
                with urllib.request.urlopen(base + "/api/search?q=AlphaFold") as resp:
                    found = json.loads(resp.read())["papers"]
                self.assertEqual(len(found), 1)
                self.assertIn("AlphaFold", found[0]["title"])

                # 4. Local PDF serving
                with urllib.request.urlopen(base + "/api/pdfs/1") as resp:
                    self.assertIn("application/pdf", resp.headers.get("Content-Type", ""))
                    self.assertTrue(resp.read().startswith(b"%PDF-"))

                # 5. Mutations: like, save, note, collection
                def post_json(path: str, payload: dict | None = None) -> dict:
                    req = urllib.request.Request(
                        base + path,
                        data=json.dumps(payload or {}).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    with urllib.request.urlopen(req) as r:
                        return json.loads(r.read())

                self.assertTrue(post_json("/api/papers/1/like")["liked"])
                self.assertTrue(post_json("/api/papers/1/save")["saved"])
                note = post_json("/api/papers/1/notes", {"slideIndex": 1, "text": "Key finding", "authorHandle": "tester"})
                self.assertEqual(note["slideIndex"], 1)
                col = post_json("/api/collections", {"name": "To Cite", "initialPaperId": "1"})
                self.assertEqual(col["paperIds"], ["1"])

                with urllib.request.urlopen(base + "/api/user/state") as resp:
                    state = json.loads(resp.read())
                self.assertIn("1", state["likedIds"])
                self.assertIn("1", state["savedIds"])
                self.assertEqual(len(state["collections"]), 1)
            finally:
                srv.shutdown()
                srv.server_close()


if __name__ == "__main__":
    unittest.main()
