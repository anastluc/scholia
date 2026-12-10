import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  FolderPlus,
  MessageSquareText,
  MoreHorizontal,
  Share2,
  Sparkles,
  ThumbsUp,
  Upload,
} from 'lucide-react';
import { AppDataMode, Paper, PaperSlide } from '../types';
import { CoverArtwork } from './CoverArtwork';

interface DeckSpreadProps {
  paper: Paper;
  dataMode: AppDataMode;
  isLiked: boolean;
  isSaved: boolean;
  isFocused?: boolean;
  focusMode?: boolean;
  compactMode?: boolean;
  activeSlideOverride?: number;
  onSlideChange?: (paperId: string, slideIndex: number) => void;
  onToggleLike: (paper: Paper) => void;
  onToggleSave: (paper: Paper) => void;
  onOpenComments: (paper: Paper, slideIndex: number) => void;
  onCopyBibtex: (paper: Paper) => void;
  onShare: (paper: Paper) => void;
  onSelectTopic: (topic: string) => void;
  onOpenUploadPdf: (paper: Paper) => void;
  onOpenCollections: (paper: Paper) => void;
}

function formatDate(iso: string): string {
  if (!iso) return 'Recent';
  const d = new Date(iso + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function slideTabLabel(slide: PaperSlide, idx: number): string {
  switch (slide.type) {
    case 'cover':
      return 'Cover';
    case 'before_after':
      return 'Shift';
    case 'results':
      return 'Data';
    case 'steps':
      return 'Method';
    case 'caveat':
      return 'Context';
    case 'takeaways':
      return 'Brief';
    default:
      return `Card ${idx + 1}`;
  }
}

export const DeckSpread: React.FC<DeckSpreadProps> = ({
  paper,
  dataMode,
  isLiked,
  isSaved,
  isFocused = false,
  focusMode = false,
  compactMode = false,
  activeSlideOverride,
  onSlideChange,
  onToggleLike,
  onToggleSave,
  onOpenComments,
  onCopyBibtex,
  onShare,
  onSelectTopic,
  onOpenUploadPdf,
  onOpenCollections,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const totalSlides = paper.slides.length;

  useEffect(() => {
    if (typeof activeSlideOverride === 'number' && activeSlideOverride !== slideIdx) {
      goToSlide(activeSlideOverride);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlideOverride]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuOpen]);

  const goToSlide = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(totalSlides - 1, nextIdx));
    setSlideIdx(clamped);
    onSlideChange?.(paper.docId, clamped);
    if (trackRef.current) {
      trackRef.current.scrollTo({
        left: clamped * trackRef.current.clientWidth,
        behavior: 'smooth',
      });
    }
  };

  const handleScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== slideIdx && idx >= 0 && idx < totalSlides) {
      setSlideIdx(idx);
      onSlideChange?.(paper.docId, idx);
    }
  };

  const paletteStyle = {
    '--deep': paper.palette.deep,
    '--haze': paper.palette.haze,
    '--paper': paper.palette.paper,
    '--ink': paper.palette.ink,
    '--glow': paper.palette.glow,
    '--mark': paper.palette.mark,
  } as React.CSSProperties;

  const bestPdfHref =
    paper.localPdfUrl || paper.storagePdfUrl || paper.pdfUrl || paper.articleUrl || paper.scholarUrl;
  const hasArchivedPdf = Boolean(paper.localPdfUrl || paper.hasLocalPdf || paper.hasStoragePdf);
  const pdfButtonLabel = paper.localPdfUrl
    ? 'Open local PDF'
    : paper.hasStoragePdf
      ? 'Read archived PDF'
      : paper.pdfUrl
        ? 'Open access PDF'
        : 'Open paper';

  const paperIdLabel = paper.arxivId
    ? `arXiv:${paper.arxivId}`
    : paper.doi
      ? `DOI:${paper.doi.slice(0, 20)}`
      : `FOLIO #${paper.paperId}`;

  const renderDeckViewport = () => (
    <div className="deck-stage" style={paletteStyle}>
      <div className="deck-viewport">
        {/* Corner catalog register ticks */}
        <span className="deck-tick tl" aria-hidden="true" />
        <span className="deck-tick tr" aria-hidden="true" />

        {/* Desktop floating prev/next arrows */}
        {slideIdx > 0 && (
          <button
            type="button"
            className="deck-nav-btn prev"
            aria-label="Previous briefing card"
            onClick={() => goToSlide(slideIdx - 1)}
          >
            <ChevronLeft size={17} />
          </button>
        )}
        {slideIdx < totalSlides - 1 && (
          <button
            type="button"
            className="deck-nav-btn next"
            aria-label="Next briefing card"
            onClick={() => goToSlide(slideIdx + 1)}
          >
            <ChevronRight size={17} />
          </button>
        )}

        {/* Horizontal Snap Track */}
        <div
          className="deck-track"
          ref={trackRef}
          onScroll={handleScroll}
          role="region"
          aria-label={`Visual briefing for ${paper.title}`}
        >
          {paper.slides.map((slide, idx) => {
            const counter = `0${idx + 1} / 0${totalSlides}`;

            if (slide.type === 'cover') {
              return (
                <div key={idx} className="folio-slide folio-deep">
                  <CoverArtwork
                    coverUrl={paper.coverUrl}
                    storageCoverUrl={paper.storageCoverUrl}
                    pattern={slide.pattern}
                    palette={paper.palette}
                    paperId={paper.paperId}
                  />
                  <div className="cover-content">
                    <div className="slide-top-row">
                      <span className="cover-topic-tag">
                        <span className="dot" />
                        {slide.subtopic}
                      </span>
                      <span className="slide-counter-mono">{counter}</span>
                    </div>

                    <div className="cover-bottom-block">
                      <h2 className="cover-hook">{slide.hook}</h2>
                      {slide.metric && (
                        <div className="cover-metric-band">
                          <span className="cover-metric-val">{slide.metric.value}</span>
                          <span className="cover-metric-label">{slide.metric.label}</span>
                        </div>
                      )}
                      <div className="cover-rule" />
                      <p className="cover-full-title">{paper.title}</p>
                      <div className="cover-meta-line">
                        <span>
                          {paper.shortAuthor} · {formatDate(paper.lastRecommendedDate)}
                        </span>
                        <span>{paper.readMinutes} min read</span>
                      </div>
                      <div className="slide-footer-bar">
                        <span className="slide-footer-brand">SCHOLIA</span>
                        <span className="slide-footer-id">{paperIdLabel}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            if (slide.type === 'before_after') {
              return (
                <div key={idx} className="folio-slide folio-paper">
                  <div>
                    <div className="slide-top-row">
                      <span className="paper-slide-kicker">{slide.kicker}</span>
                      <span className="slide-counter-mono">{counter}</span>
                    </div>
                    <h3 className="paper-slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="ba-stack">
                    <div className="ba-card-before">
                      <div className="ba-card-label">{slide.beforeLabel}</div>
                      <p>{slide.beforeText}</p>
                    </div>
                    <div className="ba-card-after">
                      <div className="ba-card-label">{slide.afterLabel}</div>
                      <p>{slide.afterText}</p>
                    </div>
                    {slide.accentNote && <p className="ba-accent-note">{slide.accentNote}</p>}
                  </div>

                  <div className="slide-footer-bar">
                    <span className="slide-footer-brand">SCHOLIA</span>
                    <span className="slide-footer-id">{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'results') {
              return (
                <div key={idx} className="folio-slide folio-paper">
                  <div>
                    <div className="slide-top-row">
                      <span className="paper-slide-kicker">{slide.kicker}</span>
                      <span className="slide-counter-mono">{counter}</span>
                    </div>
                    <h3 className="paper-slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="results-table-wrap">
                    <table className="results-table">
                      <thead>
                        <tr>
                          {slide.columns.map((col, ci) => (
                            <th key={ci}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {slide.rows.map((row, ri) => (
                          <tr key={ri} className={row.highlight ? 'row-highlight' : ''}>
                            {row.cells.map((cell, ci) => (
                              <td key={ci}>{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {slide.footnote && <p className="results-footnote">{slide.footnote}</p>}
                  </div>

                  <div className="slide-footer-bar">
                    <span className="slide-footer-brand">SCHOLIA</span>
                    <span className="slide-footer-id">{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'steps') {
              return (
                <div key={idx} className="folio-slide folio-paper">
                  <div>
                    <div className="slide-top-row">
                      <span className="paper-slide-kicker">{slide.kicker}</span>
                      <span className="slide-counter-mono">{counter}</span>
                    </div>
                    <h3 className="paper-slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="steps-timeline">
                    {slide.steps.map((st, si) => (
                      <div key={si} className="step-row">
                        <div className="step-num-col">
                          <span className="step-num">0{si + 1}</span>
                          <span className="step-line" />
                        </div>
                        <div className="step-body">
                          <h4>{st.title}</h4>
                          <p>{st.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="slide-footer-bar">
                    <span className="slide-footer-brand">SCHOLIA</span>
                    <span className="slide-footer-id">{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'caveat') {
              return (
                <div key={idx} className="folio-slide folio-paper">
                  <div>
                    <div className="slide-top-row">
                      <span className="paper-slide-kicker">{slide.kicker}</span>
                      <span className="slide-counter-mono">{counter}</span>
                    </div>
                    <h3 className="paper-slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="caveat-list">
                    {slide.points.map((pt, pi) => (
                      <div key={pi} className="caveat-item">
                        <h4>{pt.title}</h4>
                        <p>{pt.body}</p>
                      </div>
                    ))}
                  </div>

                  <div className="slide-footer-bar">
                    <span className="slide-footer-brand">SCHOLIA</span>
                    <span className="slide-footer-id">{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            // Final Takeaways Slide
            return (
              <div key={idx} className="folio-slide folio-deep">
                <div>
                  <div className="slide-top-row">
                    <span className="takeaways-kicker">{slide.kicker}</span>
                    <span className="slide-counter-mono">{counter}</span>
                  </div>
                  <h3 className="takeaways-heading">{slide.heading}</h3>
                </div>

                <ul className="takeaways-list">
                  {slide.bullets.map((b, bi) => (
                    <li key={bi}>
                      <span className="takeaways-idx">0{bi + 1}</span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div>
                  <div className="takeaways-ctas">
                    {bestPdfHref && (
                      <a
                        href={bestPdfHref}
                        target="_blank"
                        rel="noreferrer"
                        className="cta-pill primary"
                      >
                        <FileText size={13} />
                        {pdfButtonLabel}
                      </a>
                    )}
                    <button type="button" className="cta-pill" onClick={() => onCopyBibtex(paper)}>
                      BibTeX
                    </button>
                    <button type="button" className="cta-pill" onClick={() => onShare(paper)}>
                      Share
                    </button>
                    {dataMode === 'firebase' && !paper.hasStoragePdf && (
                      <button
                        type="button"
                        className="cta-pill"
                        onClick={() => onOpenUploadPdf(paper)}
                      >
                        <Upload size={12} />
                        Archive PDF
                      </button>
                    )}
                  </div>

                  <div className="slide-footer-bar" style={{ marginTop: 10 }}>
                    <span className="slide-footer-brand">SCHOLIA</span>
                    <span className="slide-footer-id">{paperIdLabel}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Signature Scholia Bottom Chapter Bar (replaces Instagram top story bars) */}
      <div className="chapter-bar" role="tablist" aria-label="Briefing chapters">
        {paper.slides.map((s, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === slideIdx}
            className={`chapter-tab ${i === slideIdx ? 'active' : ''} ${i < slideIdx ? 'visited' : ''}`}
            onClick={() => goToSlide(i)}
          >
            <span className="chapter-num">0{i + 1}</span>
            <span className="chapter-name">{slideTabLabel(s, i)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  if (focusMode) {
    return renderDeckViewport();
  }

  return (
    <article
      id={`post-${paper.docId}`}
      className={`monograph-spread ${compactMode ? 'compact' : ''} ${isFocused ? 'keyboard-focused' : ''}`}
    >
      {/* Left Pane: Tactile Visual Deck */}
      <div className="spread-deck-col">{renderDeckViewport()}</div>

      {/* Right Pane: Bibliographic Dossier & Research Workbench */}
      <div className="spread-dossier-col">
        <div className="dossier-top">
          <div className="dossier-meta-strip">
            <span className="folio-code">NO. {String(paper.paperId).padStart(4, '0')}</span>
            {paper.publicationYear && <span className="meta-chip">{paper.publicationYear}</span>}
            {paper.timesRecommended > 1 && (
              <span className="meta-chip accent">
                <Sparkles size={11} />
                Surfaced {paper.timesRecommended}×
              </span>
            )}
            {hasArchivedPdf && (
              <span className="meta-chip pine">
                {paper.localPdfUrl ? 'Local PDF' : 'Archived PDF'}
              </span>
            )}
          </div>

          <div className="post-more-wrap">
            <button
              type="button"
              className="icon-btn"
              aria-label="More paper actions"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((prev) => !prev);
              }}
            >
              <MoreHorizontal size={18} />
            </button>

            {menuOpen && (
              <div className="post-dropdown" onClick={(e) => e.stopPropagation()}>
                {bestPdfHref && (
                  <a href={bestPdfHref} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}>
                    <FileText size={15} />
                    {pdfButtonLabel}
                  </a>
                )}
                {paper.scholarUrl && (
                  <a href={paper.scholarUrl} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}>
                    <ArrowUpRight size={15} />
                    View on Google Scholar
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onCopyBibtex(paper);
                    setMenuOpen(false);
                  }}
                >
                  <Copy size={15} />
                  Copy BibTeX citation
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenCollections(paper);
                    setMenuOpen(false);
                  }}
                >
                  <FolderPlus size={15} />
                  Add to reading folder…
                </button>
                {dataMode === 'firebase' && !paper.hasStoragePdf && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenUploadPdf(paper);
                      setMenuOpen(false);
                    }}
                  >
                    <Upload size={15} />
                    Upload PDF to Cloud Storage
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Title & Attribution */}
        <div className="dossier-body">
          <div className="dossier-venue">
            {paper.venue || (paper.arxivId ? `arXiv preprint · ${paper.arxivId}` : 'Scholarly Alert')}
          </div>
          <h3 className="dossier-title">{paper.title}</h3>
          <div className="dossier-authors">{paper.authors || paper.shortAuthor}</div>

          {/* Topic Chips */}
          <div className="dossier-topics">
            {paper.topics.slice(0, 4).map((t) => (
              <button
                key={t}
                type="button"
                className="dossier-topic-btn"
                onClick={() => onSelectTopic(t)}
              >
                <span className="topic-dot" style={{ background: paper.palette.dot }} />
                {t}
              </button>
            ))}
          </div>

          {/* Synopsis */}
          <p className="dossier-synopsis">
            {captionExpanded || paper.caption.length <= 210
              ? paper.caption
              : `${paper.caption.slice(0, 206)}…`}
            {paper.caption.length > 210 && (
              <button
                type="button"
                className="more-link"
                onClick={() => setCaptionExpanded((e) => !e)}
              >
                {captionExpanded ? 'Show less' : 'Read full note'}
              </button>
            )}
          </p>
        </div>

        {/* Research Action Workbench */}
        <div className="dossier-footer">
          <div className="dossier-primary-actions">
            {bestPdfHref && (
              <a
                href={bestPdfHref}
                target="_blank"
                rel="noreferrer"
                className="workbench-btn primary"
              >
                <FileText size={15} />
                {pdfButtonLabel}
              </a>
            )}
            {(paper.articleUrl || paper.scholarUrl) && (
              <a
                href={paper.articleUrl || paper.scholarUrl}
                target="_blank"
                rel="noreferrer"
                className="workbench-btn"
              >
                Source
                <ArrowUpRight size={14} />
              </a>
            )}
            <button
              type="button"
              className="workbench-btn"
              onClick={() => onCopyBibtex(paper)}
              title="Copy BibTeX"
            >
              <Copy size={14} />
              BibTeX
            </button>
          </div>

          <div className="dossier-utility-row">
            <div className="dossier-utility-left">
              <button
                type="button"
                className={`util-pill ${isLiked ? 'endorsed' : ''}`}
                onClick={() => onToggleLike(paper)}
                aria-label={isLiked ? 'Remove endorsement' : 'Endorse paper'}
              >
                <ThumbsUp size={15} fill={isLiked ? 'currentColor' : 'none'} />
                <span>{paper.likeCount > 0 ? paper.likeCount : 'Endorse'}</span>
              </button>

              <button
                type="button"
                className="util-pill"
                onClick={() => onOpenComments(paper, slideIdx)}
                aria-label="Open slide annotations"
              >
                <MessageSquareText size={15} />
                <span>
                  {paper.commentCount > 0
                    ? `${paper.commentCount} ${paper.commentCount === 1 ? 'note' : 'notes'}`
                    : 'Annotate'}
                </span>
              </button>

              <button
                type="button"
                className="util-pill"
                onClick={() => onOpenCollections(paper)}
                aria-label="Organize into collection"
              >
                <FolderPlus size={15} />
                <span>Folder</span>
              </button>

              <button
                type="button"
                className="util-pill"
                onClick={() => onShare(paper)}
                aria-label="Share briefing"
              >
                <Share2 size={14} />
              </button>
            </div>

            <button
              type="button"
              className={`util-pill save-pill ${isSaved ? 'saved' : ''}`}
              onClick={() => onToggleSave(paper)}
              aria-label={isSaved ? 'Remove from Reading Room' : 'Save to Reading Room'}
            >
              <Bookmark size={15} fill={isSaved ? 'currentColor' : 'none'} />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>
          </div>

          <div className="dossier-stamp">
            <span>Alerted {formatDate(paper.lastRecommendedDate)}</span>
            <span>·</span>
            <span>
              {totalSlides} cards · {paper.readMinutes} min
            </span>
          </div>
        </div>
      </div>
    </article>
  );
};
