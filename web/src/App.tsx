import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bookmark,
  Compass,
  Database,
  Flame,
  Home,
  Keyboard,
  Loader2,
  Moon,
  PlaySquare,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { auth, DATA_MODE, db } from './firebase';
import { localApi } from './data/localApi';
import {
  CatalogStats,
  FeedTab,
  Paper,
  RouteId,
  SortOrder,
  UserCollection,
  UserProfile,
} from './types';
import { DeckSpread } from './components/DeckSpread';
import {
  AuthModal,
  CollectionModal,
  CommentsModal,
  ShortcutsModal,
  UploadPdfModal,
} from './components/Modals';
import { ExploreView, FlowView, LibraryView, SettingsView } from './components/Views';

const DEFAULT_PROFILE: UserProfile = {
  handle: `scholar-${Math.floor(100 + Math.random() * 899)}`,
  followedTopics: [],
  mutedTopics: [],
  theme: 'light',
  defaultTab: 'for-you',
  defaultOrder: 'default',
  hideRead: false,
};

const PAGE_SIZE = 20;

export function App() {
  const [route, setRoute] = useState<RouteId>('feed');
  const [feedTab, setFeedTab] = useState<FeedTab>('for-you');
  const [sortOrder, setSortOrder] = useState<SortOrder>('default');
  const [selectedTopic, setSelectedTopic] = useState<string>('');
  const [showSortPanel, setShowSortPanel] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() => {
    try {
      const cached = localStorage.getItem('scholia_profile');
      if (cached) return { ...DEFAULT_PROFILE, ...JSON.parse(cached) };
    } catch {
      // ignore
    }
    return DEFAULT_PROFILE;
  });

  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [loadingPapers, setLoadingPapers] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const localOffsetRef = useRef<number>(0);

  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [readIds, setReadIds] = useState<string[]>([]);
  const [collections, setCollections] = useState<UserCollection[]>([]);

  // Modals & UI feedback
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commentsState, setCommentsState] = useState<{ paper: Paper; slideIndex: number } | null>(null);
  const [uploadPdfPaper, setUploadPdfPaper] = useState<Paper | null>(null);
  const [collectionPaper, setCollectionPaper] = useState<Paper | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Keyboard navigation state
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [slideOverrides, setSlideOverrides] = useState<Record<string, number>>({});

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2400);
  }, []);

  // Theme application (Light / Dark / System)
  useEffect(() => {
    const apply = () => {
      const dark =
        profile.theme === 'dark' ||
        (profile.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [profile.theme]);

  // Initial user state & auth listener
  useEffect(() => {
    if (DATA_MODE === 'local') {
      localApi
        .getUserState()
        .then((state) => {
          if (state.profile) {
            setProfile((prev) => {
              const merged = { ...prev, ...state.profile };
              localStorage.setItem('scholia_profile', JSON.stringify(merged));
              return merged;
            });
          }
          setLikedIds(new Set(state.likedIds || []));
          setSavedIds(new Set(state.savedIds || []));
          setReadIds(state.readIds || []);
          setCollections(state.collections || []);
        })
        .catch(() => {});
      return;
    }

    if (!auth || !db) return;
    const firestoreDb = db;
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (!u) {
        setLikedIds(new Set());
        setSavedIds(new Set());
        setReadIds([]);
        setCollections([]);
        return;
      }

      const userRef = doc(firestoreDb, 'users', u.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as Partial<UserProfile>;
        setProfile((prev) => {
          const merged = { ...prev, ...data };
          localStorage.setItem('scholia_profile', JSON.stringify(merged));
          return merged;
        });
      } else {
        const initial: UserProfile = {
          ...profile,
          handle:
            u.displayName?.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) ||
            profile.handle,
          displayName: u.displayName || '',
          email: u.email || '',
          photoURL: u.photoURL || '',
        };
        setProfile(initial);
        await setDoc(userRef, {
          ...initial,
          isAnonymous: u.isAnonymous,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time Firebase user subcollections
  useEffect(() => {
    if (DATA_MODE !== 'firebase' || !user || !db) return;
    const u1 = onSnapshot(collection(db, 'users', user.uid, 'likes'), (snap) => {
      setLikedIds(new Set(snap.docs.map((d) => d.id)));
    });
    const u2 = onSnapshot(collection(db, 'users', user.uid, 'saved'), (snap) => {
      setSavedIds(new Set(snap.docs.map((d) => d.id)));
    });
    const u3 = onSnapshot(
      query(collection(db, 'users', user.uid, 'read'), orderBy('readAt', 'desc'), limit(60)),
      (snap) => {
        setReadIds(snap.docs.map((d) => d.id));
      },
    );
    const u4 = onSnapshot(collection(db, 'users', user.uid, 'collections'), (snap) => {
      setCollections(
        snap.docs.map((d) => ({
          id: d.id,
          name: String(d.data().name || 'Collection'),
          description: d.data().description || '',
          paperIds: Array.isArray(d.data().paperIds) ? d.data().paperIds : [],
          createdAt: String(d.data().createdAt || ''),
        })),
      );
    });
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [user]);

  // Load global stats
  useEffect(() => {
    if (DATA_MODE === 'local') {
      localApi
        .getStats()
        .then(setStats)
        .catch(() => {});
      return;
    }
    if (!db) return;
    getDoc(doc(db, 'meta', 'stats'))
      .then((snap) => {
        if (snap.exists()) setStats(snap.data() as CatalogStats);
      })
      .catch(() => {});
  }, []);

  // Load papers (Local SQLite API OR Cloud Firestore)
  const loadPapers = useCallback(
    async (reset: boolean) => {
      if (reset) {
        setLoadingPapers(true);
        lastDocRef.current = null;
        localOffsetRef.current = 0;
      } else {
        setLoadingMore(true);
      }

      try {
        if (DATA_MODE === 'local') {
          const offset = reset ? 0 : localOffsetRef.current;
          const res = await localApi.getPapers({
            tab: feedTab,
            sort: sortOrder,
            topic: selectedTopic,
            offset,
            limit: PAGE_SIZE,
          });
          localOffsetRef.current = offset + res.papers.length;
          setHasMore(res.hasMore);
          setPapers((prev) => {
            if (reset) return res.papers;
            const seen = new Set(prev.map((p) => p.docId));
            return [...prev, ...res.papers.filter((p) => !seen.has(p.docId))];
          });
          return;
        }

        if (!db) {
          setPapers([]);
          setHasMore(false);
          return;
        }

        const colRef = collection(db, 'papers');
        let q;

        if (selectedTopic) {
          q =
            lastDocRef.current && !reset
              ? query(
                  colRef,
                  where('primaryTopic', '==', selectedTopic),
                  orderBy('lastRecommendedDate', 'desc'),
                  startAfter(lastDocRef.current),
                  limit(PAGE_SIZE),
                )
              : query(
                  colRef,
                  where('primaryTopic', '==', selectedTopic),
                  orderBy('lastRecommendedDate', 'desc'),
                  limit(PAGE_SIZE),
                );
        } else if (feedTab === 'trending' || sortOrder === 'recommended') {
          q =
            lastDocRef.current && !reset
              ? query(
                  colRef,
                  orderBy('timesRecommended', 'desc'),
                  orderBy('lastRecommendedDate', 'desc'),
                  startAfter(lastDocRef.current),
                  limit(PAGE_SIZE),
                )
              : query(
                  colRef,
                  orderBy('timesRecommended', 'desc'),
                  orderBy('lastRecommendedDate', 'desc'),
                  limit(PAGE_SIZE),
                );
        } else if (sortOrder === 'with-pdf') {
          q =
            lastDocRef.current && !reset
              ? query(
                  colRef,
                  orderBy('hasStoragePdf', 'desc'),
                  orderBy('lastRecommendedDate', 'desc'),
                  startAfter(lastDocRef.current),
                  limit(PAGE_SIZE),
                )
              : query(
                  colRef,
                  orderBy('hasStoragePdf', 'desc'),
                  orderBy('lastRecommendedDate', 'desc'),
                  limit(PAGE_SIZE),
                );
        } else {
          q =
            lastDocRef.current && !reset
              ? query(colRef, orderBy('lastRecommendedDate', 'desc'), startAfter(lastDocRef.current), limit(PAGE_SIZE))
              : query(colRef, orderBy('lastRecommendedDate', 'desc'), limit(PAGE_SIZE));
        }

        const snap = await getDocs(q);
        const batch = snap.docs.map((d) => ({ ...(d.data() as Paper), docId: d.id }));
        lastDocRef.current = snap.docs[snap.docs.length - 1] || null;
        setHasMore(snap.docs.length === PAGE_SIZE);

        setPapers((prev) => {
          if (reset) return batch;
          const seen = new Set(prev.map((p) => p.docId));
          return [...prev, ...batch.filter((p) => !seen.has(p.docId))];
        });
      } catch (err) {
        console.error('Failed to load papers:', err);
      } finally {
        setLoadingPapers(false);
        setLoadingMore(false);
      }
    },
    [feedTab, sortOrder, selectedTopic],
  );

  useEffect(() => {
    loadPapers(true);
  }, [loadPapers]);

  // Remote / SQLite FTS search
  const handleSearchRemote = useCallback(async (queryText: string) => {
    if (DATA_MODE === 'local') {
      try {
        const res = await localApi.searchPapers(queryText, 40);
        if (res.papers.length) {
          setPapers((prev) => {
            const seen = new Set(prev.map((p) => p.docId));
            return [...prev, ...res.papers.filter((p) => !seen.has(p.docId))];
          });
        }
      } catch {
        // ignore
      }
      return;
    }

    if (!db) return;
    const token = queryText.toLowerCase().split(/\s+/).find((w) => w.length >= 3);
    if (!token) return;
    try {
      const q = query(collection(db, 'papers'), where('searchTokens', 'array-contains', token), limit(30));
      const snap = await getDocs(q);
      const found = snap.docs.map((d) => ({ ...(d.data() as Paper), docId: d.id }));
      if (found.length) {
        setPapers((prev) => {
          const seen = new Set(prev.map((p) => p.docId));
          return [...prev, ...found.filter((p) => !seen.has(p.docId))];
        });
      }
    } catch {
      // ignore
    }
  }, []);

  // Client-side personalization + inline search filter
  const visibleFeed = useMemo(() => {
    const readSet = new Set(readIds);
    const q = quickSearch.trim().toLowerCase();
    const list = papers.filter((p) => {
      if (profile.hideRead && readSet.has(p.docId)) return false;
      if (profile.mutedTopics.length > 0 && profile.mutedTopics.includes(p.primaryTopic)) return false;
      if (q) {
        const hay = `${p.title} ${p.authors} ${p.venue} ${p.primaryTopic} ${p.caption}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (feedTab === 'for-you' && profile.followedTopics.length > 0) {
      return [...list].sort((a, b) => {
        const aBoost = a.topics.some((t) => profile.followedTopics.includes(t)) ? 1 : 0;
        const bBoost = b.topics.some((t) => profile.followedTopics.includes(t)) ? 1 : 0;
        if (aBoost !== bBoost) return bBoost - aBoost;
        return 0;
      });
    }
    return list;
  }, [papers, profile.hideRead, profile.mutedTopics, profile.followedTopics, readIds, feedTab, quickSearch]);

  const papersById = useMemo(() => {
    const m = new Map<string, Paper>();
    papers.forEach((p) => m.set(p.docId, p));
    return m;
  }, [papers]);

  const trendingPapers = useMemo(() => {
    return [...papers]
      .sort((a, b) => b.timesRecommended - a.timesRecommended || (b.hasCustomCover ? 1 : 0) - (a.hasCustomCover ? 1 : 0))
      .slice(0, 5);
  }, [papers]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      setProfile((prev) => {
        const next = { ...prev, ...patch };
        localStorage.setItem('scholia_profile', JSON.stringify(next));
        return next;
      });
      if (DATA_MODE === 'local') {
        await localApi.updateProfile(patch).catch(() => {});
      } else if (user && db) {
        await setDoc(
          doc(db, 'users', user.uid),
          { ...patch, updatedAt: new Date().toISOString() },
          { merge: true },
        ).catch(() => {});
      }
    },
    [user],
  );

  const handleToggleLike = useCallback(
    async (paper: Paper) => {
      if (DATA_MODE === 'local') {
        try {
          const res = await localApi.toggleLike(paper.docId);
          setLikedIds((prev) => {
            const next = new Set(prev);
            if (res.liked) next.add(paper.docId);
            else next.delete(paper.docId);
            return next;
          });
          setPapers((prev) =>
            prev.map((p) => (p.docId === paper.docId ? { ...p, likeCount: res.likeCount } : p)),
          );
        } catch {
          showToast('Could not save like');
        }
        return;
      }

      if (!user || !db) {
        setAuthModalOpen(true);
        return;
      }
      const already = likedIds.has(paper.docId);
      const delta = already ? -1 : 1;

      setPapers((prev) =>
        prev.map((p) => (p.docId === paper.docId ? { ...p, likeCount: Math.max(0, p.likeCount + delta) } : p)),
      );

      const likeRef = doc(db, 'users', user.uid, 'likes', paper.docId);
      try {
        if (already) {
          await deleteDoc(likeRef);
        } else {
          await setDoc(likeRef, { paperId: paper.docId, likedAt: new Date().toISOString() });
        }
        await updateDoc(doc(db, 'papers', paper.docId), { likeCount: increment(delta) });
      } catch {
        showToast('Could not update like right now');
      }
    },
    [user, likedIds, showToast],
  );

  const handleToggleSave = useCallback(
    async (paper: Paper) => {
      if (DATA_MODE === 'local') {
        try {
          const res = await localApi.toggleSave(paper.docId);
          setSavedIds((prev) => {
            const next = new Set(prev);
            if (res.saved) next.add(paper.docId);
            else next.delete(paper.docId);
            return next;
          });
          showToast(res.saved ? 'Saved to Bookmarks' : 'Removed from Bookmarks');
        } catch {
          showToast('Could not update bookmark');
        }
        return;
      }

      if (!user || !db) {
        setAuthModalOpen(true);
        return;
      }
      const already = savedIds.has(paper.docId);
      const saveRef = doc(db, 'users', user.uid, 'saved', paper.docId);
      if (already) {
        await deleteDoc(saveRef);
        showToast('Removed from Bookmarks');
      } else {
        await setDoc(saveRef, { paperId: paper.docId, savedAt: new Date().toISOString() });
        showToast('Saved to Bookmarks');
      }
    },
    [user, savedIds, showToast],
  );

  const handleMarkRead = useCallback(
    async (paperId: string, slideIdx: number) => {
      if (slideIdx < 1) return;
      if (DATA_MODE === 'local') {
        setReadIds((prev) => [paperId, ...prev.filter((id) => id !== paperId)].slice(0, 60));
        await localApi.markRead(paperId, slideIdx).catch(() => {});
        return;
      }
      if (!user || !db) return;
      await setDoc(
        doc(db, 'users', user.uid, 'read', paperId),
        { paperId, lastSlide: slideIdx, readAt: new Date().toISOString() },
        { merge: true },
      ).catch(() => {});
    },
    [user],
  );

  const handleCreateCollection = useCallback(
    async (name: string, initialPaperId?: string) => {
      if (DATA_MODE === 'local') {
        const created = await localApi.createCollection(name, initialPaperId);
        setCollections((prev) => [created, ...prev]);
        showToast(`Created collection "${name}"`);
        return;
      }
      if (!user || !db) {
        setAuthModalOpen(true);
        return;
      }
      await addDoc(collection(db, 'users', user.uid, 'collections'), {
        name,
        paperIds: initialPaperId ? [initialPaperId] : [],
        createdAt: new Date().toISOString(),
      });
      showToast(`Created collection "${name}"`);
    },
    [user, showToast],
  );

  const handleTogglePaperInCollection = useCallback(
    async (collectionId: string, paperId: string) => {
      if (DATA_MODE === 'local') {
        const updated = await localApi.togglePaperInCollection(collectionId, paperId);
        setCollections((prev) => prev.map((c) => (c.id === collectionId ? updated : c)));
        showToast(`Updated "${updated.name}"`);
        return;
      }
      if (!user || !db) return;
      const col = collections.find((c) => c.id === collectionId);
      if (!col) return;
      const has = col.paperIds.includes(paperId);
      const nextIds = has ? col.paperIds.filter((id) => id !== paperId) : [...col.paperIds, paperId];
      await updateDoc(doc(db, 'users', user.uid, 'collections', collectionId), {
        paperIds: nextIds,
      });
      showToast(has ? `Removed from ${col.name}` : `Added to ${col.name}`);
    },
    [user, collections, showToast],
  );

  const handleCopyBibtex = useCallback(
    (paper: Paper) => {
      navigator.clipboard?.writeText(paper.bibtex);
      showToast('BibTeX copied');
    },
    [showToast],
  );

  const handleShare = useCallback(
    (paper: Paper) => {
      const url = `${window.location.origin}/?paper=${paper.docId}`;
      if (navigator.share) {
        navigator.share({ title: paper.title, text: paper.caption, url }).catch(() => {});
      } else {
        navigator.clipboard?.writeText(url);
        showToast('Link copied');
      }
    },
    [showToast],
  );

  const handleOpenPaperInFeed = useCallback((paper: Paper) => {
    setRoute('feed');
    setSelectedTopic('');
    setQuickSearch('');
    setPapers((prev) => {
      const rest = prev.filter((p) => p.docId !== paper.docId);
      return [paper, ...rest];
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (route !== 'feed' || visibleFeed.length === 0) return;

      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = Math.min(visibleFeed.length - 1, prev + 1);
          document.getElementById(`post-${visibleFeed[next].docId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return next;
        });
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = Math.max(0, prev - 1);
          document.getElementById(`post-${visibleFeed[next].docId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return next;
        });
      } else if (e.key === 'l' || e.key === 'L' || e.key === 'h' || e.key === 'H') {
        const paper = visibleFeed[focusedIndex];
        if (!paper) return;
        const delta = e.key === 'l' || e.key === 'L' ? 1 : -1;
        setSlideOverrides((prev) => {
          const curr = prev[paper.docId] || 0;
          return { ...prev, [paper.docId]: Math.max(0, Math.min(paper.slideCount - 1, curr + delta)) };
        });
      } else if (e.key === 's' || e.key === 'S') {
        const paper = visibleFeed[focusedIndex];
        if (paper) handleToggleSave(paper);
      } else if (e.key === 'o' || e.key === 'O') {
        const paper = visibleFeed[focusedIndex];
        const href = paper?.localPdfUrl || paper?.storagePdfUrl || paper?.pdfUrl || paper?.articleUrl;
        if (href) window.open(href, '_blank', 'noopener,noreferrer');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [route, visibleFeed, focusedIndex, handleToggleSave]);

  const toggleThemeQuick = () => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    updateProfile({ theme: isDark ? 'light' : 'dark' });
  };

  const navItems: { id: RouteId; label: string; icon: React.ReactNode }[] = [
    { id: 'feed', label: 'Feed', icon: <Home size={20} /> },
    { id: 'explore', label: 'Discover', icon: <Compass size={20} /> },
    { id: 'flow', label: 'Reels', icon: <PlaySquare size={20} /> },
    { id: 'library', label: 'Bookmarks', icon: <Bookmark size={20} /> },
    { id: 'settings', label: 'Pipeline', icon: <Settings size={20} /> },
  ];

  return (
    <div className="app-root">
      {/* Top Global Social Header (Bluesky / X hybrid with inline search) */}
      {route !== 'flow' && (
        <header className="topbar">
          <div className="topbar-inner">
            <button type="button" className="brand-lockup" onClick={() => setRoute('feed')}>
              <span className="brand-badge" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                  <path d="M5 7h14M5 12h10M5 17h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                  <circle cx="19" cy="12" r="2.2" fill="#38BDF8" />
                </svg>
              </span>
              <span className="brand-name">Scholia</span>
            </button>

            <div className="topbar-search">
              <Search size={16} className="topbar-search-icon" />
              <input
                type="text"
                placeholder="Search papers, authors, venues, topics…"
                value={quickSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuickSearch(val);
                  if (val.trim().length >= 3) {
                    handleSearchRemote(val.trim());
                  }
                }}
              />
              {quickSearch && (
                <button type="button" className="search-clear" onClick={() => setQuickSearch('')}>
                  Clear
                </button>
              )}
            </div>

            <div className="topbar-actions">
              <button
                type="button"
                className="status-chip"
                onClick={() => setRoute('settings')}
                title="Archive mode & pipeline status"
              >
                <span className="status-dot" />
                <span>{DATA_MODE === 'local' ? 'Local DB' : 'Cloud'}</span>
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Shortcuts (?)"
              >
                <Keyboard size={18} />
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={toggleThemeQuick}
                aria-label="Toggle light or dark mode"
                title="Toggle theme"
              >
                {profile.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>

              {DATA_MODE === 'firebase' && (
                <button
                  type="button"
                  className="auth-pill"
                  onClick={() => (user && !user.isAnonymous ? setRoute('settings') : setAuthModalOpen(true))}
                >
                  {user?.photoURL ? (
                    <img src={user.photoURL} alt="" className="auth-avatar" />
                  ) : (
                    <UserIcon size={15} />
                  )}
                  <span className="auth-label">
                    {user && !user.isAnonymous ? user.displayName?.split(' ')[0] || 'Account' : 'Sign in'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main Layout */}
      {route === 'flow' ? (
        <FlowView
          papers={visibleFeed}
          dataMode={DATA_MODE}
          likedIds={likedIds}
          savedIds={savedIds}
          onBack={() => setRoute('feed')}
          onToggleLike={handleToggleLike}
          onToggleSave={handleToggleSave}
          onOpenComments={(p, sIdx) => setCommentsState({ paper: p, slideIndex: sIdx })}
          onCopyBibtex={handleCopyBibtex}
          onShare={handleShare}
          onSelectTopic={(t) => {
            setSelectedTopic(t);
            setFeedTab('topics');
            setRoute('feed');
          }}
          onOpenUploadPdf={setUploadPdfPaper}
          onOpenCollections={(p) =>
            DATA_MODE === 'local' || user ? setCollectionPaper(p) : setAuthModalOpen(true)
          }
          onMarkRead={handleMarkRead}
        />
      ) : (
        <div className="social-grid">
          {/* Left Navigation Column */}
          <aside className="left-sidebar">
            <nav className="side-nav" aria-label="Primary navigation">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`side-nav-btn ${route === item.id ? 'active' : ''}`}
                  onClick={() => setRoute(item.id)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="sidebar-summary-card">
              <div className="summary-card-head">
                <Database size={15} />
                <span>{DATA_MODE === 'local' ? 'Local Archive' : 'Cloud Feed'}</span>
              </div>
              <div className="summary-stats-row">
                <div>
                  <strong>{(stats?.totalPapers || papers.length).toLocaleString()}</strong>
                  <span>Papers</span>
                </div>
                <div>
                  <strong>{(stats?.storagePdfCount ?? stats?.localPdfCount ?? 0).toLocaleString()}</strong>
                  <span>PDFs</span>
                </div>
              </div>
              {stats?.dateMax && (
                <div className="summary-dates">
                  {stats.dateMin} – {stats.dateMax}
                </div>
              )}
            </div>
          </aside>

          {/* Center Social Scroll Feed */}
          <main className="feed-main">
            {route === 'feed' && (
              <div className="feed-stream">
                {/* Sticky Stream Switcher */}
                <div className="feed-header-bar">
                  <div className="feed-tab-pills">
                    {([
                      ['for-you', 'For you'],
                      ['trending', 'Top surfaced'],
                      ['fresh', 'Latest'],
                      ['topics', 'Topics'],
                    ] as [FeedTab, string][]).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={`feed-tab-pill ${feedTab === id ? 'active' : ''}`}
                        onClick={() => {
                          setFeedTab(id);
                          if (id !== 'topics') setSelectedTopic('');
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className={`icon-btn ${showSortPanel ? 'active-tint' : ''}`}
                    onClick={() => setShowSortPanel((v) => !v)}
                    aria-label="Sort feed"
                    title="Sort & filter"
                  >
                    <SlidersHorizontal size={17} />
                  </button>
                </div>

                {/* Horizontal Topic Filter Chips */}
                <div className="topic-chip-strip">
                  <button
                    type="button"
                    className={`topic-chip ${!selectedTopic ? 'active' : ''}`}
                    onClick={() => setSelectedTopic('')}
                  >
                    All
                  </button>
                  {(stats?.topics || []).map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      className={`topic-chip ${selectedTopic === t.name ? 'active' : ''}`}
                      onClick={() => setSelectedTopic(selectedTopic === t.name ? '' : t.name)}
                    >
                      <span className="topic-dot" style={{ background: t.dot }} />
                      {t.name}
                    </button>
                  ))}
                </div>

                {showSortPanel && (
                  <div className="sort-panel">
                    <span className="sort-label">Sort</span>
                    {([
                      ['default', 'Default'],
                      ['newest', 'Newest'],
                      ['recommended', 'Most recommended'],
                      ['with-pdf', 'PDF ready'],
                    ] as [SortOrder, string][]).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className={`topic-chip ${sortOrder === val ? 'active' : ''}`}
                        onClick={() => setSortOrder(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {loadingPapers ? (
                  <div className="loading-state">
                    <Loader2 size={24} className="spin" />
                    <span>Loading your paper stream…</span>
                  </div>
                ) : visibleFeed.length === 0 ? (
                  <div className="empty-card">
                    <h3>No papers match this filter</h3>
                    <p>
                      {papers.length === 0 && DATA_MODE === 'local'
                        ? 'Your local database is empty. Run `uv run scholia fetch` or `uv run scholia demo` to populate papers.'
                        : 'Try clearing your search or topic filter.'}
                    </p>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => {
                        setSelectedTopic('');
                        setSortOrder('default');
                        setFeedTab('for-you');
                        setQuickSearch('');
                      }}
                    >
                      Reset feed
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="posts-stack">
                      {visibleFeed.map((paper, idx) => (
                        <DeckSpread
                          key={paper.docId}
                          paper={paper}
                          dataMode={DATA_MODE}
                          isLiked={likedIds.has(paper.docId)}
                          isSaved={savedIds.has(paper.docId)}
                          isFocused={idx === focusedIndex}
                          activeSlideOverride={slideOverrides[paper.docId]}
                          onSlideChange={(pid, sIdx) => {
                            setSlideOverrides((prev) => ({ ...prev, [pid]: sIdx }));
                            handleMarkRead(pid, sIdx);
                          }}
                          onToggleLike={handleToggleLike}
                          onToggleSave={handleToggleSave}
                          onOpenComments={(p, sIdx) => setCommentsState({ paper: p, slideIndex: sIdx })}
                          onCopyBibtex={handleCopyBibtex}
                          onShare={handleShare}
                          onSelectTopic={(t) => {
                            setSelectedTopic(t);
                            setFeedTab('topics');
                          }}
                          onOpenUploadPdf={setUploadPdfPaper}
                          onOpenCollections={(p) =>
                            DATA_MODE === 'local' || user ? setCollectionPaper(p) : setAuthModalOpen(true)
                          }
                        />
                      ))}
                    </div>

                    {hasMore && (
                      <div className="load-more-wrap">
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={loadingMore}
                          onClick={() => loadPapers(false)}
                        >
                          {loadingMore ? 'Loading more papers…' : 'Load more papers'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {route === 'explore' && (
              <ExploreView
                papers={papers}
                stats={stats}
                onOpenPaperInFeed={handleOpenPaperInFeed}
                onSearchRemote={handleSearchRemote}
              />
            )}

            {route === 'library' && (
              <LibraryView
                papersById={papersById}
                dataMode={DATA_MODE}
                savedIds={savedIds}
                likedIds={likedIds}
                readIds={readIds}
                collections={collections}
                user={user}
                onOpenAuth={() => setAuthModalOpen(true)}
                onOpenPaperInFeed={handleOpenPaperInFeed}
                onCreateCollection={(name) => handleCreateCollection(name)}
              />
            )}

            {route === 'settings' && (
              <SettingsView
                user={user}
                dataMode={DATA_MODE}
                profile={profile}
                stats={stats}
                readCount={readIds.length}
                likedCount={likedIds.size}
                savedCount={savedIds.size}
                onUpdateProfile={updateProfile}
                onOpenAuth={() => setAuthModalOpen(true)}
                onSignOut={async () => {
                  if (auth) await signOut(auth);
                  showToast('Signed out');
                }}
              />
            )}
          </main>

          {/* Right Discovery Sidebar (X / Bluesky Trending Style) */}
          <aside className="right-sidebar">
            <div className="widget-card">
              <div className="widget-title">
                <Flame size={16} color="var(--brand)" />
                <span>Trending in your alerts</span>
              </div>
              <div className="trending-list">
                {trendingPapers.map((p, i) => (
                  <button
                    key={p.docId}
                    type="button"
                    className="trending-row"
                    onClick={() => handleOpenPaperInFeed(p)}
                  >
                    <span className="trending-rank">{i + 1}</span>
                    <div className="trending-text">
                      <div className="trending-topic">
                        {p.primaryTopic}
                        {p.timesRecommended > 1 ? ` · ${p.timesRecommended}× alerts` : ''}
                      </div>
                      <div className="trending-title">{p.title}</div>
                      <div className="trending-author">{p.shortAuthor}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="widget-card">
              <div className="widget-title">
                <span>Topics</span>
              </div>
              <div className="widget-topic-list">
                {(stats?.topics || []).slice(0, 8).map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={`widget-topic-row ${selectedTopic === t.name ? 'active' : ''}`}
                    onClick={() => {
                      setRoute('feed');
                      setSelectedTopic(selectedTopic === t.name ? '' : t.name);
                    }}
                  >
                    <span className="widget-topic-name">
                      <span className="topic-dot" style={{ background: t.dot }} />
                      {t.name}
                    </span>
                    <span className="widget-topic-count">{t.count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="sidebar-footnote">
              Scholia · Open-source local &amp; cloud visual feed for Google Scholar alerts.
            </div>
          </aside>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      {route !== 'flow' && (
        <nav className="mobile-dock" aria-label="Mobile navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mobile-dock-btn ${route === item.id ? 'active' : ''}`}
              onClick={() => setRoute(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      {/* Modals */}
      {DATA_MODE === 'firebase' && (
        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} onSuccess={showToast} />
      )}

      <CommentsModal
        paper={commentsState?.paper || null}
        dataMode={DATA_MODE}
        initialSlide={commentsState?.slideIndex || 0}
        user={user}
        handle={profile.handle}
        onClose={() => setCommentsState(null)}
        onRequireAuth={() => setAuthModalOpen(true)}
        onCommentCountDelta={(pid, delta) => {
          setPapers((prev) =>
            prev.map((p) => (p.docId === pid ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p)),
          );
        }}
      />

      {DATA_MODE === 'firebase' && (
        <UploadPdfModal
          paper={uploadPdfPaper}
          user={user}
          onClose={() => setUploadPdfPaper(null)}
          onRequireAuth={() => setAuthModalOpen(true)}
          onUploaded={(pid, storagePath, storageUrl) => {
            setPapers((prev) =>
              prev.map((p) =>
                p.docId === pid
                  ? { ...p, storagePdfPath: storagePath, storagePdfUrl: storageUrl, hasStoragePdf: true }
                  : p,
              ),
            );
            showToast('PDF archived to Cloud Storage');
          }}
        />
      )}

      <CollectionModal
        paper={collectionPaper}
        collections={collections}
        onClose={() => setCollectionPaper(null)}
        onTogglePaperInCollection={handleTogglePaperInCollection}
        onCreateCollection={handleCreateCollection}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
}

export default App;
