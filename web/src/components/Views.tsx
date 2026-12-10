import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Database,
  FileText,
  FolderPlus,
  LogOut,
  MessageSquareText,
  Search,
  Share2,
  Terminal,
  ThumbsUp,
} from 'lucide-react';
import {
  AppDataMode,
  CatalogStats,
  FeedTab,
  Paper,
  SortOrder,
  UserCollection,
  UserProfile,
} from '../types';
import { DeckSpread } from './DeckSpread';
import { CoverArtwork } from './CoverArtwork';

/* ==================== CATALOG VIEW (INDEX GRID) ==================== */
interface ExploreViewProps {
  papers: Paper[];
  stats: CatalogStats | null;
  onOpenPaperInFeed: (paper: Paper) => void;
  onSearchRemote: (queryText: string) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  papers,
  stats,
  onOpenPaperInFeed,
  onSearchRemote,
}) => {
  const [queryText, setQueryText] = useState('');
  const [topicFilter, setTopicFilter] = useState('All');
  const [onlyPdf, setOnlyPdf] = useState(false);
  const [onlyIllustrated, setOnlyIllustrated] = useState(false);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return papers.filter((p) => {
      if (topicFilter !== 'All' && !p.topics.includes(topicFilter)) return false;
      if (onlyPdf && !(p.localPdfUrl || p.hasLocalPdf || p.hasStoragePdf || p.pdfUrl)) return false;
      if (onlyIllustrated && !p.hasCustomCover) return false;
      if (!q) return true;
      const hay = `${p.title} ${p.authors} ${p.venue} ${p.arxivId} ${p.doi} ${p.primaryTopic} ${p.snippet}`.toLowerCase();
      return hay.includes(q);
    });
  }, [papers, queryText, topicFilter, onlyPdf, onlyIllustrated]);

  return (
    <div className="catalog-container">
      <div className="section-intro">
        <div>
          <span className="section-eyebrow">ARCHIVAL INDEX</span>
          <h1 className="page-heading">Paper Catalog</h1>
        </div>
        <div className="catalog-count-badge">
          {filtered.length.toLocaleString()} {filtered.length === 1 ? 'entry' : 'entries'} loaded
        </div>
      </div>

      <div className="catalog-search-bar">
        <Search size={18} color="var(--ink-muted)" />
        <input
          type="text"
          placeholder="Search titles, authors, venues, DOIs, or arXiv IDs…"
          value={queryText}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (e.target.value.trim().length >= 3) {
              onSearchRemote(e.target.value.trim());
            }
          }}
        />
        {queryText && (
          <button
            type="button"
            className="text-clear-btn"
            onClick={() => setQueryText('')}
          >
            Clear
          </button>
        )}
      </div>

      <div className="topic-ribbon">
        <button
          type="button"
          className={`topic-pill ${topicFilter === 'All' ? 'active' : ''}`}
          onClick={() => setTopicFilter('All')}
        >
          All fields
        </button>
        <button
          type="button"
          className={`topic-pill ${onlyPdf ? 'active' : ''}`}
          onClick={() => setOnlyPdf((v) => !v)}
        >
          <FileText size={12} />
          PDF available
        </button>
        {(stats?.customCoverCount ?? 0) > 0 && (
          <button
            type="button"
            className={`topic-pill ${onlyIllustrated ? 'active' : ''}`}
            onClick={() => setOnlyIllustrated((v) => !v)}
          >
            Illustrated editions
          </button>
        )}
        {(stats?.topics || []).map((t) => (
          <button
            key={t.name}
            type="button"
            className={`topic-pill ${topicFilter === t.name ? 'active' : ''}`}
            onClick={() => setTopicFilter(t.name)}
          >
            <span className="topic-dot" style={{ background: t.dot }} />
            {t.name}
          </button>
        ))}
      </div>

      <div className="catalog-grid">
        {filtered.slice(0, 72).map((paper) => {
          const cover = paper.slides[0];
          const hook = cover?.type === 'cover' ? cover.hook : paper.title;
          const pattern = cover?.type === 'cover' ? cover.pattern : 'orbital';
          return (
            <button
              key={paper.docId}
              type="button"
              className="catalog-card"
              style={
                {
                  '--deep': paper.palette.deep,
                  '--haze': paper.palette.haze,
                  '--glow': paper.palette.glow,
                  background: paper.palette.deep,
                } as React.CSSProperties
              }
              onClick={() => onOpenPaperInFeed(paper)}
            >
              <CoverArtwork
                coverUrl={paper.coverUrl}
                storageCoverUrl={paper.storageCoverUrl}
                pattern={pattern}
                palette={paper.palette}
                paperId={paper.paperId}
              />
              <div className="catalog-card-top">
                <span className="catalog-folio-num">#{paper.paperId}</span>
                <span className="catalog-slide-badge">{paper.slideCount} cards</span>
              </div>
              <div className="catalog-card-text">
                <div className="catalog-card-topic">{paper.primaryTopic}</div>
                <p className="catalog-card-hook">{hook}</p>
                <div className="catalog-card-author">
                  {paper.shortAuthor}
                  {paper.publicationYear ? ` · ${paper.publicationYear}` : ''}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ==================== FOCUS VIEW (DISTRACTION-FREE DECK READER) ==================== */
interface FlowViewProps {
  papers: Paper[];
  dataMode: AppDataMode;
  likedIds: Set<string>;
  savedIds: Set<string>;
  onBack: () => void;
  onToggleLike: (paper: Paper) => void;
  onToggleSave: (paper: Paper) => void;
  onOpenComments: (paper: Paper, slideIndex: number) => void;
  onCopyBibtex: (paper: Paper) => void;
  onShare: (paper: Paper) => void;
  onSelectTopic: (topic: string) => void;
  onOpenUploadPdf: (paper: Paper) => void;
  onOpenCollections: (paper: Paper) => void;
  onMarkRead: (paperId: string, slideIdx: number) => void;
}

export const FlowView: React.FC<FlowViewProps> = ({
  papers,
  dataMode,
  likedIds,
  savedIds,
  onBack,
  onToggleLike,
  onToggleSave,
  onOpenComments,
  onCopyBibtex,
  onShare,
  onSelectTopic,
  onOpenUploadPdf,
  onOpenCollections,
  onMarkRead,
}) => {
  const [idx, setIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);

  if (!papers.length) {
    return (
      <div className="focus-stage">
        <p>Loading focus briefings…</p>
      </div>
    );
  }

  const paper = papers[idx % papers.length];
  const bestPdfHref = paper.localPdfUrl || paper.storagePdfUrl || paper.pdfUrl || paper.articleUrl;

  const stepPaper = (dir: number) => {
    setIdx((prev) => (prev + dir + papers.length) % papers.length);
    setSlideIdx(0);
  };

  return (
    <main className="focus-stage">
      <div className="focus-header">
        <div className="focus-header-left">
          <button type="button" className="secondary-btn" onClick={onBack}>
            <ChevronLeft size={16} />
            Exit Focus
          </button>
          <div className="focus-paper-tag">
            <span className="folio-code">NO. {String(paper.paperId).padStart(4, '0')}</span>
            <span className="focus-author">{paper.shortAuthor}</span>
            <span className="focus-topic">· {paper.primaryTopic}</span>
          </div>
        </div>

        <div className="focus-header-right">
          <span className="focus-counter">
            {idx + 1} / {papers.length}
          </span>
          <div className="focus-stepper">
            <button type="button" className="icon-btn" onClick={() => stepPaper(-1)} aria-label="Previous paper">
              <ChevronUp size={18} />
            </button>
            <button type="button" className="icon-btn" onClick={() => stepPaper(1)} aria-label="Next paper">
              <ChevronDown size={18} />
            </button>
          </div>
        </div>
      </div>

      <div className="focus-body">
        <div className="focus-deck-wrap" key={paper.docId}>
          <DeckSpread
            paper={paper}
            dataMode={dataMode}
            focusMode
            isLiked={likedIds.has(paper.docId)}
            isSaved={savedIds.has(paper.docId)}
            onSlideChange={(pid, sIdx) => {
              setSlideIdx(sIdx);
              onMarkRead(pid, sIdx);
            }}
            onToggleLike={onToggleLike}
            onToggleSave={onToggleSave}
            onOpenComments={onOpenComments}
            onCopyBibtex={onCopyBibtex}
            onShare={onShare}
            onSelectTopic={onSelectTopic}
            onOpenUploadPdf={onOpenUploadPdf}
            onOpenCollections={onOpenCollections}
          />
        </div>

        <aside className="focus-sidebar">
          <div className="focus-sidebar-venue">
            {paper.venue || (paper.arxivId ? `arXiv:${paper.arxivId}` : 'Recommended Paper')}
          </div>
          <h2 className="focus-sidebar-title">{paper.title}</h2>
          <div className="focus-sidebar-authors">{paper.authors}</div>
          <p className="focus-sidebar-caption">{paper.caption}</p>

          <div className="focus-actions-grid">
            {bestPdfHref && (
              <a href={bestPdfHref} target="_blank" rel="noreferrer" className="workbench-btn primary">
                <FileText size={15} />
                Read PDF
              </a>
            )}
            <button
              type="button"
              className={`util-pill ${likedIds.has(paper.docId) ? 'endorsed' : ''}`}
              onClick={() => onToggleLike(paper)}
            >
              <ThumbsUp size={15} fill={likedIds.has(paper.docId) ? 'currentColor' : 'none'} />
              {paper.likeCount > 0 ? paper.likeCount : 'Endorse'}
            </button>
            <button
              type="button"
              className={`util-pill ${savedIds.has(paper.docId) ? 'saved' : ''}`}
              onClick={() => onToggleSave(paper)}
            >
              <Bookmark size={15} fill={savedIds.has(paper.docId) ? 'currentColor' : 'none'} />
              {savedIds.has(paper.docId) ? 'Saved' : 'Save'}
            </button>
            <button
              type="button"
              className="util-pill"
              onClick={() => onOpenComments(paper, slideIdx)}
            >
              <MessageSquareText size={15} />
              Notes ({paper.commentCount})
            </button>
            <button type="button" className="util-pill" onClick={() => onShare(paper)}>
              <Share2 size={14} />
              Share
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
};

/* ==================== READING ROOM (LIBRARY) ==================== */
interface LibraryViewProps {
  papersById: Map<string, Paper>;
  dataMode: AppDataMode;
  savedIds: Set<string>;
  likedIds: Set<string>;
  readIds: string[];
  collections: UserCollection[];
  user: User | null;
  onOpenAuth: () => void;
  onOpenPaperInFeed: (paper: Paper) => void;
  onCreateCollection: (name: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  papersById,
  dataMode,
  savedIds,
  likedIds,
  readIds,
  collections,
  user,
  onOpenAuth,
  onOpenPaperInFeed,
  onCreateCollection,
}) => {
  const [tab, setTab] = useState<'collections' | 'saved' | 'liked' | 'recent'>('saved');
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [colName, setColName] = useState('');

  const resolveList = (ids: string[]) =>
    ids.map((id) => papersById.get(id)).filter((p): p is Paper => Boolean(p));

  const savedPapers = resolveList(Array.from(savedIds));
  const likedPapers = resolveList(Array.from(likedIds));
  const recentPapers = resolveList(readIds);
  const activeCollection = collections.find((c) => c.id === activeCollectionId) || null;
  const canPersist = dataMode === 'local' || Boolean(user);

  const renderPaperRows = (list: Paper[], emptyMsg: string) =>
    list.length === 0 ? (
      <div className="panel-card" style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>
        {emptyMsg}
      </div>
    ) : (
      <div className="catalog-grid">
        {list.map((paper) => {
          const cover = paper.slides[0];
          const hook = cover?.type === 'cover' ? cover.hook : paper.title;
          const pattern = cover?.type === 'cover' ? cover.pattern : 'orbital';
          return (
            <button
              key={paper.docId}
              type="button"
              className="catalog-card"
              style={
                {
                  '--deep': paper.palette.deep,
                  '--haze': paper.palette.haze,
                  '--glow': paper.palette.glow,
                  background: paper.palette.deep,
                } as React.CSSProperties
              }
              onClick={() => onOpenPaperInFeed(paper)}
            >
              <CoverArtwork
                coverUrl={paper.coverUrl}
                storageCoverUrl={paper.storageCoverUrl}
                pattern={pattern}
                palette={paper.palette}
                paperId={paper.paperId}
              />
              <div className="catalog-card-top">
                <span className="catalog-folio-num">#{paper.paperId}</span>
                <span className="catalog-slide-badge">{paper.slideCount} cards</span>
              </div>
              <div className="catalog-card-text">
                <div className="catalog-card-topic">{paper.primaryTopic}</div>
                <p className="catalog-card-hook">{hook}</p>
                <div className="catalog-card-author">{paper.shortAuthor}</div>
              </div>
            </button>
          );
        })}
      </div>
    );

  return (
    <div className="catalog-container">
      <div className="section-intro">
        <div>
          <span className="section-eyebrow">PERSONAL SHELF</span>
          <h1 className="page-heading">Reading Room</h1>
        </div>
        <span className="catalog-count-badge">
          {dataMode === 'local' ? 'Saved in local SQLite' : 'Cloud synced'}
        </span>
      </div>

      {dataMode === 'firebase' && !user && (
        <div
          className="panel-card"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}
        >
          <div>
            <h3>Sign in to sync your Reading Room</h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              Saved papers, reading folders, endorsements, and reading history sync across devices via Cloud Firestore.
            </p>
          </div>
          <button type="button" className="primary-btn" onClick={onOpenAuth}>
            Sign in
          </button>
        </div>
      )}

      <div className="subtabs-bar">
        {([
          ['saved', `Saved (${savedIds.size})`],
          ['collections', `Folders (${collections.length})`],
          ['liked', `Endorsed (${likedIds.size})`],
          ['recent', `Reading log (${readIds.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`subtab-btn ${tab === key ? 'active' : ''}`}
            onClick={() => {
              setTab(key);
              setActiveCollectionId(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'collections' && !activeCollection && (
        <div className="collections-grid">
          <button
            type="button"
            className="collection-card new-card"
            onClick={() => (canPersist ? setCreating(true) : onOpenAuth())}
          >
            <FolderPlus size={22} />
            <span style={{ fontWeight: 600 }}>New reading folder</span>
          </button>

          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              className="collection-card"
              onClick={() => setActiveCollectionId(col.id)}
            >
              <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 20, fontWeight: 600 }}>
                {col.name}
              </strong>
              <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                {col.paperIds.length} {col.paperIds.length === 1 ? 'paper' : 'papers'}
              </span>
            </button>
          ))}
        </div>
      )}

      {tab === 'collections' && creating && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (colName.trim()) {
              onCreateCollection(colName.trim());
              setColName('');
              setCreating(false);
            }
          }}
          className="panel-card"
          style={{ marginTop: 14, display: 'flex', gap: 10 }}
        >
          <input
            type="text"
            className="form-input"
            placeholder="Folder name (e.g. Literature Survey, To Cite)"
            value={colName}
            onChange={(e) => setColName(e.target.value)}
            autoFocus
            maxLength={80}
          />
          <button type="submit" className="primary-btn">
            Create
          </button>
          <button type="button" className="secondary-btn" onClick={() => setCreating(false)}>
            Cancel
          </button>
        </form>
      )}

      {tab === 'collections' && activeCollection && (
        <div>
          <button
            type="button"
            className="secondary-btn"
            style={{ marginBottom: 14 }}
            onClick={() => setActiveCollectionId(null)}
          >
            <ChevronLeft size={15} />
            All folders
          </button>
          <h2 style={{ fontFamily: 'var(--font-serif)', fontWeight: 600, margin: '0 0 14px' }}>
            {activeCollection.name}
          </h2>
          {renderPaperRows(
            resolveList(activeCollection.paperIds),
            'No papers in this folder yet. Click Folder on any paper spread to organize it here.',
          )}
        </div>
      )}

      {tab === 'saved' &&
        renderPaperRows(savedPapers, 'Bookmark any paper in Briefings to add it to your reading shelf.')}
      {tab === 'liked' &&
        renderPaperRows(likedPapers, 'Endorse papers you want to remember and revisit quickly.')}
      {tab === 'recent' &&
        renderPaperRows(recentPapers, 'Step through a paper’s briefing cards to build your reading log.')}
    </div>
  );
};

/* ==================== PIPELINE & PREFERENCES VIEW ==================== */
interface SettingsViewProps {
  user: User | null;
  dataMode: AppDataMode;
  profile: UserProfile;
  stats: CatalogStats | null;
  readCount: number;
  likedCount: number;
  savedCount: number;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  dataMode,
  profile,
  stats,
  readCount,
  likedCount,
  savedCount,
  onUpdateProfile,
  onOpenAuth,
  onSignOut,
}) => {
  const [handleDraft, setHandleDraft] = useState(profile.handle);

  const cycleTopicPref = (topicName: string) => {
    const isFollowed = profile.followedTopics.includes(topicName);
    const isMuted = profile.mutedTopics.includes(topicName);
    if (!isFollowed && !isMuted) {
      onUpdateProfile({ followedTopics: [...profile.followedTopics, topicName] });
    } else if (isFollowed) {
      onUpdateProfile({
        followedTopics: profile.followedTopics.filter((t) => t !== topicName),
        mutedTopics: [...profile.mutedTopics, topicName],
      });
    } else {
      onUpdateProfile({
        mutedTopics: profile.mutedTopics.filter((t) => t !== topicName),
      });
    }
  };

  return (
    <div className="prefs-container">
      <div className="section-intro">
        <div>
          <span className="section-eyebrow">WORKSPACE &amp; PIPELINE</span>
          <h1 className="page-heading">Pipeline &amp; Preferences</h1>
        </div>
      </div>

      {/* Data Source & Pipeline Status Card */}
      <div className="panel-card pipeline-hero-card">
        <div className="pipeline-status-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Database size={20} color="var(--brand)" />
            <div>
              <h3 style={{ margin: 0 }}>
                {dataMode === 'local' ? 'Local SQLite Archive Active' : 'Cloud Archive (Firebase) Active'}
              </h3>
              <p className="hint" style={{ margin: '3px 0 0' }}>
                {stats
                  ? `${stats.totalPapers.toLocaleString()} papers · ${stats.totalEmails.toLocaleString()} Scholar alerts (${stats.dateMin || '—'} to ${stats.dateMax || '—'}) · ${(stats.storagePdfCount ?? stats.localPdfCount ?? 0).toLocaleString()} PDFs archived`
                  : 'Connected to Scholia paper catalog.'}
              </p>
            </div>
          </div>
          <span className="mode-badge">{dataMode === 'local' ? 'LOCAL DB' : 'CLOUD'}</span>
        </div>

        <div className="pipeline-steps-strip">
          <div className="pipeline-step-box">
            <span className="pipeline-step-num">01</span>
            <div>
              <strong>Fetch Alerts</strong>
              <span>Any agent with Gmail connector pulls Scholar emails</span>
            </div>
          </div>
          <div className="pipeline-step-box">
            <span className="pipeline-step-num">02</span>
            <div>
              <strong>Harvest Open PDFs</strong>
              <span>arXiv, direct PDF links, OpenAlex &amp; Unpaywall</span>
            </div>
          </div>
          <div className="pipeline-step-box">
            <span className="pipeline-step-num">03</span>
            <div>
              <strong>Browse Locally</strong>
              <span>Visual 5-card briefings backed by local SQLite</span>
            </div>
          </div>
        </div>

        <div className="cli-snippet">
          <Terminal size={14} />
          <code>
            uv run scholia fetch &amp;&amp; uv run scholia harvest --limit 30 &amp;&amp; uv run scholia serve --open
          </code>
        </div>
      </div>

      {/* Account / Reader Identity */}
      <div className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3>
              {dataMode === 'local'
                ? 'Local Reader Workspace'
                : user
                  ? user.isAnonymous
                    ? 'Guest session'
                    : user.displayName || user.email
                  : 'Not signed in'}
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              {readCount} read · {likedCount} endorsed · {savedCount} saved
            </p>
          </div>
          {dataMode === 'firebase' &&
            (user && !user.isAnonymous ? (
              <button type="button" className="secondary-btn" onClick={onSignOut}>
                <LogOut size={15} />
                Sign out
              </button>
            ) : (
              <button type="button" className="primary-btn" onClick={onOpenAuth}>
                Sign in with Google / Email
              </button>
            ))}
        </div>

        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--rule)' }}>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
            Annotation handle
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="form-input"
              value={handleDraft}
              onChange={(e) => setHandleDraft(e.target.value)}
              maxLength={40}
            />
            <button
              type="button"
              className="secondary-btn"
              onClick={() => onUpdateProfile({ handle: handleDraft.trim() || profile.handle })}
            >
              Save
            </button>
          </div>
        </div>
      </div>

      {/* 3-State Topic Curation */}
      <div className="panel-card">
        <h3>Discipline curation</h3>
        <p className="hint">
          Click once to boost a field in Briefings, twice to mute it, and a third time to reset.
        </p>
        <div className="topic-cloud">
          {(stats?.topics || []).map((t) => {
            const followed = profile.followedTopics.includes(t.name);
            const muted = profile.mutedTopics.includes(t.name);
            return (
              <button
                key={t.name}
                type="button"
                className={`topic-pill ${followed ? 'active' : ''} ${muted ? 'muted' : ''}`}
                onClick={() => cycleTopicPref(t.name)}
              >
                <span className="topic-dot" style={{ background: t.dot }} />
                {t.name}
                {followed ? ' +' : muted ? ' −' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Layout & Defaults */}
      <div className="panel-card">
        <h3>Reading defaults</h3>
        <p className="hint">Choose your preferred briefing layout and opening order.</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>Briefing layout</span>
            <div className="segmented-control">
              {([
                ['spread', 'Editorial Spread'],
                ['compact', 'Compact Deck'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={(profile.cardLayout || 'spread') === val ? 'active' : ''}
                  onClick={() => onUpdateProfile({ cardLayout: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>Default stream</span>
            <div className="segmented-control">
              {([
                ['for-you', 'Curated'],
                ['trending', 'Recurring'],
                ['fresh', 'Latest'],
              ] as [FeedTab, string][]).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={profile.defaultTab === val ? 'active' : ''}
                  onClick={() => onUpdateProfile({ defaultTab: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>Default sort</span>
            <div className="segmented-control">
              {([
                ['default', 'Default'],
                ['newest', 'Newest'],
                ['recommended', 'Most surfaced'],
                ['with-pdf', 'PDF ready'],
              ] as [SortOrder, string][]).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={profile.defaultOrder === val ? 'active' : ''}
                  onClick={() => onUpdateProfile({ defaultOrder: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', fontSize: 14 }}>
            <span>Hide papers I’ve already read</span>
            <input
              type="checkbox"
              checked={profile.hideRead}
              onChange={(e) => onUpdateProfile({ hideRead: e.target.checked })}
              style={{ width: 18, height: 18, accentColor: 'var(--brand)' }}
            />
          </label>
        </div>
      </div>

      {/* Appearance */}
      <div className="panel-card">
        <h3>Paper &amp; ink theme</h3>
        <p className="hint">Switch between warm Archival Parchment (light), Midnight Study (dark), or system preference.</p>
        <div className="segmented-control">
          {([
            ['system', 'Match system'],
            ['light', 'Parchment'],
            ['dark', 'Midnight Study'],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={profile.theme === val ? 'active' : ''}
              onClick={() => onUpdateProfile({ theme: val })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
