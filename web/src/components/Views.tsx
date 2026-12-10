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
  Heart,
  LogOut,
  MessageCircle,
  Search,
  Share2,
  Terminal,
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

/* ==================== DISCOVER VIEW (GRID) ==================== */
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

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return papers.filter((p) => {
      if (topicFilter !== 'All' && !p.topics.includes(topicFilter)) return false;
      if (onlyPdf && !(p.localPdfUrl || p.hasLocalPdf || p.hasStoragePdf || p.pdfUrl)) return false;
      if (!q) return true;
      const hay = `${p.title} ${p.authors} ${p.venue} ${p.arxivId} ${p.doi} ${p.primaryTopic} ${p.snippet}`.toLowerCase();
      return hay.includes(q);
    });
  }, [papers, queryText, topicFilter, onlyPdf]);

  return (
    <div className="subpage-stream">
      <div className="subpage-header">
        <h1>Discover</h1>
        <span className="subpage-badge">{filtered.length.toLocaleString()} papers</span>
      </div>

      <div className="discover-search">
        <Search size={17} color="var(--ink-muted)" />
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
          <button type="button" className="search-clear" onClick={() => setQueryText('')}>
            Clear
          </button>
        )}
      </div>

      <div className="topic-chip-strip">
        <button
          type="button"
          className={`topic-chip ${topicFilter === 'All' ? 'active' : ''}`}
          onClick={() => setTopicFilter('All')}
        >
          All
        </button>
        <button
          type="button"
          className={`topic-chip ${onlyPdf ? 'active' : ''}`}
          onClick={() => setOnlyPdf((v) => !v)}
        >
          <FileText size={12} />
          PDF ready
        </button>
        {(stats?.topics || []).map((t) => (
          <button
            key={t.name}
            type="button"
            className={`topic-chip ${topicFilter === t.name ? 'active' : ''}`}
            onClick={() => setTopicFilter(t.name)}
          >
            <span className="topic-dot" style={{ background: t.dot }} />
            {t.name}
          </button>
        ))}
      </div>

      <div className="discover-grid">
        {filtered.slice(0, 60).map((paper) => {
          const cover = paper.slides[0];
          const hook = cover?.type === 'cover' ? cover.hook : paper.title;
          const pattern = cover?.type === 'cover' ? cover.pattern : 'orbital';
          return (
            <button
              key={paper.docId}
              type="button"
              className="discover-tile"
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
              <span className="tile-badge">{paper.slideCount} slides</span>
              <div className="tile-text">
                <p className="tile-hook">{hook}</p>
                <div className="tile-author">{paper.shortAuthor}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ==================== REELS / FLOW FULL-SCREEN READER ==================== */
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
      <div className="reels-stage">
        <p>Loading paper reels…</p>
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
    <main className="reels-stage">
      <div className="reels-topbar">
        <div className="reels-topbar-left">
          <button type="button" className="reels-icon-btn" onClick={onBack} aria-label="Back to Feed">
            <ChevronLeft size={19} />
          </button>
          <div>
            <div className="reels-author">{paper.shortAuthor}</div>
            <div className="reels-topic">{paper.primaryTopic}</div>
          </div>
        </div>
        <span className="reels-counter">
          {idx + 1} / {papers.length}
        </span>
      </div>

      <div className="reels-center-row">
        <div className="reels-deck-box" key={paper.docId}>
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

        <div className="reels-rail">
          <button type="button" className="reels-icon-btn" onClick={() => stepPaper(-1)} aria-label="Previous paper">
            <ChevronUp size={20} />
          </button>

          <div className="reels-rail-item">
            <button
              type="button"
              className={`reels-icon-btn ${likedIds.has(paper.docId) ? 'liked' : ''}`}
              onClick={() => onToggleLike(paper)}
              aria-label="Like"
            >
              <Heart size={20} fill={likedIds.has(paper.docId) ? 'currentColor' : 'none'} />
            </button>
            <span>{paper.likeCount}</span>
          </div>

          <div className="reels-rail-item">
            <button
              type="button"
              className="reels-icon-btn"
              onClick={() => onOpenComments(paper, slideIdx)}
              aria-label="Notes"
            >
              <MessageCircle size={20} />
            </button>
            <span>{paper.commentCount}</span>
          </div>

          <button
            type="button"
            className={`reels-icon-btn ${savedIds.has(paper.docId) ? 'saved' : ''}`}
            onClick={() => onToggleSave(paper)}
            aria-label="Bookmark"
          >
            <Bookmark size={20} fill={savedIds.has(paper.docId) ? 'currentColor' : 'none'} />
          </button>

          {bestPdfHref && (
            <a href={bestPdfHref} target="_blank" rel="noreferrer" className="reels-icon-btn" aria-label="Open PDF">
              <FileText size={19} />
            </a>
          )}

          <button type="button" className="reels-icon-btn" onClick={() => onShare(paper)} aria-label="Share">
            <Share2 size={18} />
          </button>

          <button type="button" className="reels-icon-btn" onClick={() => stepPaper(1)} aria-label="Next paper">
            <ChevronDown size={20} />
          </button>
        </div>
      </div>

      <div className="reels-caption">
        <h3>{paper.title}</h3>
        <p>{paper.caption}</p>
      </div>
    </main>
  );
};

/* ==================== BOOKMARKS / LIBRARY VIEW ==================== */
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

  const renderGrid = (list: Paper[], emptyMsg: string) =>
    list.length === 0 ? (
      <div className="empty-card">
        <p>{emptyMsg}</p>
      </div>
    ) : (
      <div className="discover-grid">
        {list.map((paper) => {
          const cover = paper.slides[0];
          const hook = cover?.type === 'cover' ? cover.hook : paper.title;
          const pattern = cover?.type === 'cover' ? cover.pattern : 'orbital';
          return (
            <button
              key={paper.docId}
              type="button"
              className="discover-tile"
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
              <span className="tile-badge">{paper.slideCount} slides</span>
              <div className="tile-text">
                <p className="tile-hook">{hook}</p>
                <div className="tile-author">{paper.shortAuthor}</div>
              </div>
            </button>
          );
        })}
      </div>
    );

  return (
    <div className="subpage-stream">
      <div className="subpage-header">
        <h1>Bookmarks</h1>
        <span className="subpage-badge">{dataMode === 'local' ? 'Local SQLite' : 'Cloud sync'}</span>
      </div>

      {dataMode === 'firebase' && !user && (
        <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div>
            <h3>Sign in to sync Bookmarks</h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              Save papers, collections, likes, and history across devices.
            </p>
          </div>
          <button type="button" className="primary-btn" onClick={onOpenAuth}>
            Sign in
          </button>
        </div>
      )}

      <div className="feed-header-bar" style={{ position: 'static', marginBottom: 16 }}>
        <div className="feed-tab-pills">
          {([
            ['saved', `Saved (${savedIds.size})`],
            ['collections', `Collections (${collections.length})`],
            ['liked', `Liked (${likedIds.size})`],
            ['recent', `History (${readIds.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`feed-tab-pill ${tab === key ? 'active' : ''}`}
              onClick={() => {
                setTab(key);
                setActiveCollectionId(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'collections' && !activeCollection && (
        <div className="collections-grid">
          <button
            type="button"
            className="collection-card new-card"
            onClick={() => (canPersist ? setCreating(true) : onOpenAuth())}
          >
            <FolderPlus size={22} />
            <span style={{ fontWeight: 600 }}>New collection</span>
          </button>

          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              className="collection-card"
              onClick={() => setActiveCollectionId(col.id)}
            >
              <strong style={{ fontFamily: 'var(--font-display)', fontSize: 18 }}>{col.name}</strong>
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
            placeholder="Collection name…"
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
            All collections
          </button>
          <h2 style={{ fontFamily: 'var(--font-display)', margin: '0 0 12px' }}>{activeCollection.name}</h2>
          {renderGrid(resolveList(activeCollection.paperIds), 'No papers in this collection yet.')}
        </div>
      )}

      {tab === 'saved' && renderGrid(savedPapers, 'Bookmark any paper in your feed to save it here.')}
      {tab === 'liked' && renderGrid(likedPapers, 'Like papers in your feed to revisit them here.')}
      {tab === 'recent' && renderGrid(recentPapers, 'Swipe through a paper’s slides to track your reading history.')}
    </div>
  );
};

/* ==================== PIPELINE & SETTINGS VIEW ==================== */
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
    <div className="subpage-stream">
      <div className="subpage-header">
        <h1>Pipeline &amp; Settings</h1>
      </div>

      {/* Pipeline Status Card */}
      <div className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Database size={19} color="var(--brand)" />
            <div>
              <h3 style={{ margin: 0 }}>{dataMode === 'local' ? 'Local SQLite Database' : 'Cloud Firebase Archive'}</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>
                {stats
                  ? `${stats.totalPapers.toLocaleString()} papers · ${stats.totalEmails.toLocaleString()} alerts · ${(stats.storagePdfCount ?? stats.localPdfCount ?? 0).toLocaleString()} PDFs`
                  : 'Connected'}
              </p>
            </div>
          </div>
          <span className="status-chip">
            <span className="status-dot" />
            {dataMode === 'local' ? 'LOCAL' : 'CLOUD'}
          </span>
        </div>

        <div className="cli-snippet">
          <Terminal size={14} />
          <code>uv run scholia fetch &amp;&amp; uv run scholia harvest --limit 30 &amp;&amp; uv run scholia serve --open</code>
        </div>
      </div>

      {/* Account */}
      <div className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3>
              {dataMode === 'local'
                ? 'Local Session'
                : user
                  ? user.isAnonymous
                    ? 'Guest session'
                    : user.displayName || user.email
                  : 'Not signed in'}
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              {readCount} read · {likedCount} liked · {savedCount} saved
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
                Sign in
              </button>
            ))}
        </div>

        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
            Notes handle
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

      {/* Topic Curation */}
      <div className="panel-card">
        <h3>Feed topics</h3>
        <p className="hint">Tap once to boost in For you, twice to mute, third time to reset.</p>
        <div className="topic-cloud">
          {(stats?.topics || []).map((t) => {
            const followed = profile.followedTopics.includes(t.name);
            const muted = profile.mutedTopics.includes(t.name);
            return (
              <button
                key={t.name}
                type="button"
                className={`topic-chip ${followed ? 'active' : ''} ${muted ? 'muted' : ''}`}
                onClick={() => cycleTopicPref(t.name)}
              >
                <span className="topic-dot" style={{ background: t.dot }} />
                {t.name}
                {followed ? ' ✓' : muted ? ' ✕' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feed Preferences */}
      <div className="panel-card">
        <h3>Appearance &amp; feed defaults</h3>
        <p className="hint">Switch between crisp Light, Dark, or system theme.</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>Theme</span>
            <div className="segmented-control">
              {([
                ['system', 'System'],
                ['light', 'Light'],
                ['dark', 'Dark'],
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

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>Default tab</span>
            <div className="segmented-control">
              {([
                ['for-you', 'For you'],
                ['trending', 'Top surfaced'],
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
                ['recommended', 'Most rec’d'],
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
    </div>
  );
};
