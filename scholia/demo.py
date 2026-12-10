"""Sample multi-discipline open-access dataset so any user can preview Scholia instantly."""

from __future__ import annotations

import sqlite3
from typing import Any

from .db import upsert_emails_and_papers
from .decks import build_all_decks

SAMPLE_EMAILS: list[dict[str, Any]] = [
    {
        "email_id": "demo-2026-12-01",
        "sent_at_raw": "Tue, 01 Dec 2026 08:15:00 +0000",
        "sent_at_iso": "2026-12-01T08:15:00+00:00",
        "sent_date": "2026-12-01",
        "subject": "Recommended articles",
        "sender": "Google Scholar Alerts <scholaralerts-noreply@google.com>",
        "papers": [
            {
                "position": 1,
                "title": "Attention Is All You Need",
                "authors": "A Vaswani, N Shazeer, N Parmar, J Uszkoreit, L Jones, AN Gomez, L Kaiser",
                "venue": "Advances in Neural Information Processing Systems",
                "publication_year": 2017,
                "snippet": "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, achieving 28.4 BLEU on WMT 2014 English-to-German translation.",
                "format_tag": "PDF",
                "article_url": "https://arxiv.org/abs/1706.03762",
                "pdf_url": "https://arxiv.org/pdf/1706.03762.pdf",
                "scholar_url": "https://scholar.google.com/scholar?q=Attention+Is+All+You+Need",
                "arxiv_id": "1706.03762",
                "doi": "",
            },
            {
                "position": 2,
                "title": "Highly accurate protein structure prediction with AlphaFold",
                "authors": "J Jumper, R Evans, A Pritzel, T Green, M Figurnov, O Ronneberger, D Hassabis",
                "venue": "Nature",
                "publication_year": 2021,
                "snippet": "Proteins are essential to life, and understanding their structure can facilitate a mechanistic understanding of their function. Here we provide the first computational method that can regularly predict protein structures with atomic accuracy even where no similar structure is known.",
                "format_tag": "PDF",
                "article_url": "https://doi.org/10.1038/s41586-021-03819-2",
                "pdf_url": "https://www.nature.com/articles/s41586-021-03819-2.pdf",
                "scholar_url": "https://scholar.google.com/scholar?q=AlphaFold+Jumper+2021",
                "arxiv_id": "",
                "doi": "10.1038/s41586-021-03819-2",
            },
            {
                "position": 3,
                "title": "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
                "authors": "P Lewis, E Perez, A Piktus, F Petroni, V Karpukhin, N Goyal, H Küttler",
                "venue": "Advances in Neural Information Processing Systems",
                "publication_year": 2020,
                "snippet": "Large pre-trained language models store factual knowledge in their parameters, but accessing and precisely manipulating knowledge remains limited. We explore a general-purpose fine-tuning recipe for retrieval-augmented generation (RAG) combining parametric and non-parametric memory.",
                "format_tag": "PDF",
                "article_url": "https://arxiv.org/abs/2005.11401",
                "pdf_url": "https://arxiv.org/pdf/2005.11401.pdf",
                "scholar_url": "https://scholar.google.com/scholar?q=Retrieval-Augmented+Generation+Lewis",
                "arxiv_id": "2005.11401",
                "doi": "",
            },
            {
                "position": 4,
                "title": "Climate Change Mitigation Through Grid-Scale Long-Duration Energy Storage",
                "authors": "M Sepulveda, JD Jenkins, A Edington, DS Mallapragada, RK Lester",
                "venue": "Nature Energy",
                "publication_year": 2021,
                "snippet": "Decarbonizing electricity systems relies heavily on wind and solar generation whose variability requires firm balancing capacity. We evaluate the design space for long-duration energy storage technologies and identify cost and efficiency thresholds needed to cut system costs by 35%.",
                "format_tag": "HTML",
                "article_url": "https://doi.org/10.1038/s41560-021-00796-8",
                "pdf_url": "",
                "scholar_url": "https://scholar.google.com/scholar?q=Long-Duration+Energy+Storage+Sepulveda",
                "arxiv_id": "",
                "doi": "10.1038/s41560-021-00796-8",
            },
        ],
    },
    {
        "email_id": "demo-2026-12-08",
        "sent_at_raw": "Tue, 08 Dec 2026 08:15:00 +0000",
        "sent_at_iso": "2026-12-08T08:15:00+00:00",
        "sent_date": "2026-12-08",
        "subject": "Recommended articles",
        "sender": "Google Scholar Alerts <scholaralerts-noreply@google.com>",
        "papers": [
            {
                "position": 1,
                "title": "Human-AI Collaboration in Scientific Discovery: Calibration, Agency, and Explanation",
                "authors": "E Chen, L Rossi, S Patel, K Watanabe",
                "venue": "Proceedings of CHI",
                "publication_year": 2026,
                "snippet": "While autonomous AI assistants accelerate literature synthesis, over-reliance degrades scientific judgment. We present a controlled study with 142 researchers demonstrating that structured visual briefings and source-anchored uncertainty cues improve verification accuracy by 27%.",
                "format_tag": "PDF",
                "article_url": "https://arxiv.org/abs/2401.00001",
                "pdf_url": "",
                "scholar_url": "https://scholar.google.com/",
                "arxiv_id": "",
                "doi": "",
            },
            {
                "position": 2,
                "title": "Deliberative Governance and AI-Assisted Citizen Assemblies: Evidence from Six Cities",
                "authors": "M Alvarez, H Lindholm, R Mensah",
                "venue": "Policy & Internet",
                "publication_year": 2026,
                "snippet": "Public consultations often fail to synthesize divergent citizen arguments transparently. Across six municipal deliberative assemblies, structured argument mapping helped participants surface minority viewpoints and reach 68% cross-partisan consensus on urban transit reforms.",
                "format_tag": "HTML",
                "article_url": "https://scholar.google.com/",
                "pdf_url": "",
                "scholar_url": "https://scholar.google.com/",
                "arxiv_id": "",
                "doi": "",
            },
            {
                "position": 3,
                "title": "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
                "authors": "P Lewis, E Perez, A Piktus, F Petroni, V Karpukhin, N Goyal, H Küttler",
                "venue": "Advances in Neural Information Processing Systems",
                "publication_year": 2020,
                "snippet": "Large pre-trained language models store factual knowledge in their parameters, but accessing and precisely manipulating knowledge remains limited.",
                "format_tag": "PDF",
                "article_url": "https://arxiv.org/abs/2005.11401",
                "pdf_url": "https://arxiv.org/pdf/2005.11401.pdf",
                "scholar_url": "https://scholar.google.com/scholar?q=Retrieval-Augmented+Generation+Lewis",
                "arxiv_id": "2005.11401",
                "doi": "",
            },
        ],
    },
]


def seed_demo_database(conn: sqlite3.Connection) -> dict[str, int]:
    res = upsert_emails_and_papers(conn, SAMPLE_EMAILS)
    deck_res = build_all_decks(conn)
    return {**res, **deck_res}
