import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  FolderPlus,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Quote,
  Share2,
  Sparkles,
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

function formatRelativeOrDate(iso: string): string {
  if (!iso) return 'Recent';
  const d = new Date(iso + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function slideLabel(slide: PaperSlide, idx: number): string {
  switch (slide.type) {
    case 'cover':
      return 'Cover';
    case 'before_after':
      return 'Shift';
    case 'results':
      return 'Results';
    case 'steps':
      return 'Method';
    case 'caveat':
      return 'Limits';
    case 'takeaways':
      return 'Takeaways';
    default:
      return `Slide ${idx + 1}`;
  }
}

export const DeckSpread: React.FC<DeckSpreadProps> = ({
  paper,
  dataMode,
  isLiked,
  isSaved,
  isFocused = false,
  focusMode = false,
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

  // Force crisp cool neutral paper ground inside slides (overrides any warm/yellow tint)
  const paletteStyle = {
    '--deep': paper.palette.deep,
    '--haze': paper.palette.haze,
    '--paper': '#F8FAFC',
    '--ink': '#0F172A',
    '--glow': paper.palette.glow,
    '--mark': paper.palette.mark,
  } as React.CSSProperties;

  const bestPdfHref =
    paper.localPdfUrl || paper.storagePdfUrl || paper.pdfUrl || paper.articleUrl || paper.scholarUrl;
  const hasDirectPdf = Boolean(paper.localPdfUrl || paper.hasLocalPdf || paper.hasStoragePdf || paper.pdfUrl);
  const pdfLabel = paper.localPdfUrl
    ? 'Local PDF'
    : paper.hasStoragePdf
      ? 'Stored PDF'
      : paper.pdfUrl
        ? 'PDF'
        : 'Paper';

  const paperIdLabel = paper.arxivId
    ? `arXiv:${paper.arxivId}`
    : paper.doi
      ? `DOI:${paper.doi.slice(0, 20)}`
      : `#${paper.paperId}`;

  const renderCarousel = () => (
    <div className="deck-stage" style={paletteStyle}>
      <div className="deck-viewport">
        {/* Slide Index Pill (top-right, clean social media badge) */}
        <div className="deck-counter-pill" aria-hidden="true">
          {slideIdx + 1} / {totalSlides}
        </div>

        {/* Floating Prev / Next Arrows */}
        {slideIdx > 0 && (
          <button
            type="button"
            className="deck-nav-btn prev"
            aria-label="Previous slide"
            onClick={() => goToSlide(slideIdx - 1)}
          >
            <ChevronLeft size={18} />
          </button>
        )}
        {slideIdx < totalSlides - 1 && (
          <button
            type="button"
            className="deck-nav-btn next"
            aria-label="Next slide"
            onClick={() => goToSlide(slideIdx + 1)}
          >
            <ChevronRight size={18} />
          </button>
        )}

        {/* Horizontal Snap Track */}
        <div
          className="deck-track"
          ref={trackRef}
          onScroll={handleScroll}
          role="region"
          aria-label={`Slides for ${paper.title}`}
        >
          {paper.slides.map((slide, idx) => {
            if (slide.type === 'cover') {
              return (
                <div key={idx} className="slide-card slide-dark">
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
                        <span>{paper.shortAuthor}</span>
                        <span>{paperIdLabel}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            if (slide.type === 'before_after') {
              return (
                <div key={idx} className="slide-card slide-light">
                  <div>
                    <span className="slide-kicker">{slide.kicker}</span>
                    <h3 className="slide-heading">{slide.heading}</h3>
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

                  <div className="slide-footer">
                    <span>Scholia</span>
                    <span>{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'results') {
              return (
                <div key={idx} className="slide-card slide-light">
                  <div>
                    <span className="slide-kicker">{slide.kicker}</span>
                    <h3 className="slide-heading">{slide.heading}</h3>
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

                  <div className="slide-footer">
                    <span>Scholia</span>
                    <span>{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'steps') {
              return (
                <div key={idx} className="slide-card slide-light">
                  <div>
                    <span className="slide-kicker">{slide.kicker}</span>
                    <h3 className="slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="steps-timeline">
                    {slide.steps.map((st, si) => (
                      <div key={si} className="step-row">
                        <div className="step-num-col">
                          <span className="step-num">{si + 1}</span>
                          <span className="step-line" />
                        </div>
                        <div className="step-body">
                          <h4>{st.title}</h4>
                          <p>{st.body}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="slide-footer">
                    <span>Scholia</span>
                    <span>{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            if (slide.type === 'caveat') {
              return (
                <div key={idx} className="slide-card slide-light">
                  <div>
                    <span className="slide-kicker">{slide.kicker}</span>
                    <h3 className="slide-heading">{slide.heading}</h3>
                  </div>

                  <div className="caveat-list">
                    {slide.points.map((pt, pi) => (
                      <div key={pi} className="caveat-item">
                        <h4>{pt.title}</h4>
                        <p>{pt.body}</p>
                      </div>
                    ))}
                  </div>

                  <div className="slide-footer">
                    <span>Scholia</span>
                    <span>{paperIdLabel}</span>
                  </div>
                </div>
              );
            }

            // Final Takeaways Slide
            return (
              <div key={idx} className="slide-card slide-dark">
                <div>
                  <span className="takeaways-kicker">{slide.kicker}</span>
                  <h3 className="takeaways-heading">{slide.heading}</h3>
                </div>

                <ul className="takeaways-list">
                  {slide.bullets.map((b, bi) => (
                    <li key={bi}>
                      <span className="takeaways-bullet-dot" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div>
                  <div className="takeaways-ctas">
                    {bestPdfHref && (
                      <a href={bestPdfHref} target="_blank" rel="noreferrer" className="cta-pill primary">
                        <FileText size={13} />
                        Open {pdfLabel}
                      </a>
                    )}
                    <button type="button" className="cta-pill" onClick={() => onCopyBibtex(paper)}>
                      Copy BibTeX
                    </button>
                    {dataMode === 'firebase' && !paper.hasStoragePdf && (
                      <button type="button" className="cta-pill" onClick={() => onOpenUploadPdf(paper)}>
                        <Upload size={12} />
                        Upload PDF
                      </button>
                    )}
                  </div>
                  <div className="slide-footer dark-footer">
                    <span>Scholia</span>
                    <span>{paperIdLabel}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Interactive Chapter Pills directly beneath the media deck */}
      <div className="chapter-strip" role="tablist" aria-label="Deck slides">
        {paper.slides.map((s, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === slideIdx}
            className={`chapter-pill ${i === slideIdx ? 'active' : ''}`}
            onClick={() => goToSlide(i)}
          >
            <span className="chapter-idx">{i + 1}</span>
            <span>{slideLabel(s, i)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  if (focusMode) {
    return renderCarousel();
  }

  return (
    <article
      id={`post-${paper.docId}`}
      className={`feed-post ${isFocused ? 'keyboard-focused' : ''}`}
    >
      {/* Social Post Header (X / Bluesky rhythm) */}
      <header className="feed-post-header">
        <div className="feed-post-author-group">
          <div
            className="author-avatar"
            style={{ background: paper.palette.deep, color: paper.palette.glow }}
          >
            {paper.monogram}
          </div>
          <div className="author-meta">
            <div className="author-line">
              <span className="author-name">{paper.shortAuthor}</span>
              <span className="author-dot">·</span>
              <span className="post-time">{formatRelativeOrDate(paper.lastRecommendedDate)}</span>
              {paper.timesRecommended > 1 && (
                <span className="trending-chip">
                  <Sparkles size={11} />
                  {paper.timesRecommended}×
                </span>
              )}
            </div>
            <div className="author-subline">
              {paper.venue ? `${paper.venue.slice(0, 42)}${paper.venue.length > 42 ? '…' : ''}` : paperIdLabel}
              {paper.publicationYear ? ` · ${paper.publicationYear}` : ''}
            </div>
          </div>
        </div>

        <div className="feed-post-header-right">
          {bestPdfHref && hasDirectPdf && (
            <a
              href={bestPdfHref}
              target="_blank"
              rel="noreferrer"
              className="header-pdf-chip"
              title="Open paper PDF"
            >
              <FileText size={13} />
              <span>{pdfLabel}</span>
            </a>
          )}

          <div className="post-more-wrap">
            <button
              type="button"
              className="icon-btn"
              aria-label="More options"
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
                    Open {pdfLabel}
                  </a>
                )}
                {(paper.articleUrl || paper.scholarUrl) && (
                  <a
                    href={paper.articleUrl || paper.scholarUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setMenuOpen(false)}
                  >
                    <ArrowUpRight size={15} />
                    Open source page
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
                  Copy BibTeX
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenCollections(paper);
                    setMenuOpen(false);
                  }}
                >
                  <FolderPlus size={15} />
                  Add to collection…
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
                    Upload PDF to Cloud
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Post Lead-in Copy ABOVE the Carousel (Distinct from Instagram!) */}
      <div className="feed-post-copy">
        <h3 className="feed-post-title">{paper.title}</h3>
        <p className="feed-post-caption">
          {captionExpanded || paper.caption.length <= 185
            ? paper.caption
            : `${paper.caption.slice(0, 182)}…`}
          {paper.caption.length > 185 && (
            <button
              type="button"
              className="more-link"
              onClick={() => setCaptionExpanded((e) => !e)}
            >
              {captionExpanded ? 'less' : 'more'}
            </button>
          )}
        </p>

        <div className="feed-post-tags">
          {paper.topics.slice(0, 3).map((t) => (
            <button
              key={t}
              type="button"
              className="hashtag-pill"
              onClick={() => onSelectTopic(t)}
            >
              #{t.replace(/\s+/g, '')}
            </button>
          ))}
        </div>
      </div>

      {/* Swipeable Visual Deck */}
      {renderCarousel()}

      {/* Crisp Social Action Bar with Inline Counts + Quick BibTeX */}
      <footer className="feed-action-bar">
        <div className="feed-action-group">
          <button
            type="button"
            className={`social-pill-btn ${isLiked ? 'liked' : ''}`}
            onClick={() => onToggleLike(paper)}
            aria-label={isLiked ? 'Unlike paper' : 'Like paper'}
          >
            <Heart size={17} fill={isLiked ? 'currentColor' : 'none'} />
            <span>{paper.likeCount}</span>
          </button>

          <button
            type="button"
            className="social-pill-btn"
            onClick={() => onOpenComments(paper, slideIdx)}
            aria-label="Slide notes"
          >
            <MessageCircle size={17} />
            <span>{paper.commentCount}</span>
          </button>

          <button
            type="button"
            className="social-pill-btn"
            onClick={() => onCopyBibtex(paper)}
            aria-label="Copy BibTeX"
            title="Copy BibTeX citation"
          >
            <Quote size={16} />
            <span>Cite</span>
          </button>

          <button
            type="button"
            className="social-pill-btn"
            onClick={() => onShare(paper)}
            aria-label="Share paper"
          >
            <Share2 size={16} />
          </button>
        </div>

        <div className="feed-action-right">
          <button
            type="button"
            className="social-pill-btn"
            onClick={() => onOpenCollections(paper)}
            aria-label="Add to collection"
            title="Add to collection"
          >
            <FolderPlus size={17} />
          </button>

          <button
            type="button"
            className={`social-pill-btn ${isSaved ? 'saved' : ''}`}
            onClick={() => onToggleSave(paper)}
            aria-label={isSaved ? 'Remove bookmark' : 'Bookmark paper'}
          >
            <Bookmark size={17} fill={isSaved ? 'currentColor' : 'none'} />
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </footer>
    </article>
  );
};
