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
  BookOpen,
  Columns2,
  Database,
  Keyboard,
  LayoutGrid,
  Loader2,
  Maximize2,
  Moon,
  Search,
  SlidersHorizontal,
  Square,
  Sun,
  User as UserIcon,
  Wrench,
  BookMarked,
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
  cardLayout: 'spread',
};

const PAGE_SIZE = 20;

export function App() {
  const [route, setRoute] = useState<RouteId>('feed');
  const [feedTab, setFeedTab] = useState<FeedTab>('for-you');
  const [sortOrder, setSortOrder] = useState<SortOrder>('default');
  const [selectedTopic, setSelectedTopic] = useState<string>('');
  const [showSortPanel, setShowSortPanel] = useState(false);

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

  // Theme application (Light Parchment / Dark Midnight Study / System)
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
          name: String(d.data().name || 'Folder'),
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

  // Load global archive stats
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

  // Remote / SQLite FTS search for Catalog view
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

  // Client-side personalization
  const visibleFeed = useMemo(() => {
    const readSet = new Set(readIds);
    const list = papers.filter((p) => {
      if (profile.hideRead && readSet.has(p.docId)) return false;
      if (profile.mutedTopics.length > 0 && profile.mutedTopics.includes(p.primaryTopic)) return false;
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
  }, [papers, profile.hideRead, profile.mutedTopics, profile.followedTopics, readIds, feedTab]);

  const papersById = useMemo(() => {
    const m = new Map<string, Paper>();
    papers.forEach((p) => m.set(p.docId, p));
    return m;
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
          showToast('Could not save endorsement');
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
        showToast('Could not update endorsement right now');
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
          showToast(res.saved ? 'Saved to Reading Room' : 'Removed from Reading Room');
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
        showToast('Removed from Reading Room');
      } else {
        await setDoc(saveRef, { paperId: paper.docId, savedAt: new Date().toISOString() });
        showToast('Saved to Reading Room');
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
        showToast(`Created folder "${name}"`);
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
      showToast(`Created folder "${name}"`);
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
      showToast('BibTeX copied to clipboard');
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
        showToast('Briefing link copied');
      }
    },
    [showToast],
  );

  const handleOpenPaperInFeed = useCallback((paper: Paper) => {
    setRoute('feed');
    setSelectedTopic('');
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
    { id: 'feed', label: 'Briefings', icon: <BookOpen size={17} /> },
    { id: 'explore', label: 'Catalog', icon: <LayoutGrid size={17} /> },
    { id: 'flow', label: 'Focus', icon: <Maximize2 size={17} /> },
    { id: 'library', label: 'Reading Room', icon: <BookMarked size={17} /> },
    { id: 'settings', label: 'Pipeline', icon: <Wrench size={17} /> },
  ];

  const isCompactLayout = profile.cardLayout === 'compact';

  return (
    <div className="scholia-root">
      {/* Top Architectural Masthead (Distinct from Instagram side rail) */}
      {route !== 'flow' && (
        <header className="masthead">
          <div className="masthead-inner">
            <button type="button" className="brand-crest" onClick={() => setRoute('feed')}>
              <span className="brand-emblem" aria-hidden="true">
                <span className="emblem-corner" />
                S
              </span>
              <span className="brand-text-stack">
                <span className="brand-title">Scholia</span>
                <span className="brand-subtitle">SCHOLAR BRIEFINGS</span>
              </span>
            </button>

            <nav className="masthead-nav" aria-label="Primary navigation">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`masthead-nav-btn ${route === item.id ? 'active' : ''}`}
                  onClick={() => setRoute(item.id)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="masthead-tools">
              <button
                type="button"
                className="mode-pill"
                onClick={() => setRoute('settings')}
                title="View archive & pipeline status"
              >
                <span className="mode-dot" />
                <span>{DATA_MODE === 'local' ? 'Local Archive' : 'Cloud Archive'}</span>
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setRoute('explore')}
                aria-label="Search catalog"
                title="Search catalog"
              >
                <Search size={18} />
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
              >
                <Keyboard size={18} />
              </button>

              <button
                type="button"
                className="icon-btn"
                onClick={toggleThemeQuick}
                aria-label="Toggle theme"
                title="Switch Parchment / Midnight Study"
              >
                {profile.theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>

              {DATA_MODE === 'firebase' && (
                <button
                  type="button"
                  className="account-pill"
                  onClick={() => (user && !user.isAnonymous ? setRoute('settings') : setAuthModalOpen(true))}
                >
                  {user?.photoURL ? (
                    <img src={user.photoURL} alt="" className="account-avatar" />
                  ) : (
                    <UserIcon size={15} />
                  )}
                  <span className="account-pill-label">
                    {user && !user.isAnonymous ? user.displayName?.split(' ')[0] || 'Account' : 'Sign in'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main Content */}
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
        <main className="page-main">
          {route === 'feed' && (
            <div className={`briefings-shell ${isCompactLayout ? 'compact-shell' : ''}`}>
              {/* Editorial Masthead Telemetry Strip */}
              <section className="archive-banner">
                <div className="archive-banner-left">
                  <span className="section-eyebrow">LITERATURE DISPATCH</span>
                  <h1 className="archive-headline">Visual Briefings from Your Scholar Alerts</h1>
                  <p className="archive-subcopy">
                    {stats
                      ? `${stats.totalEmails.toLocaleString()} Google Scholar dispatches (${stats.dateMin || '—'} – ${stats.dateMax || '—'}) distilled into structured 5-card monographs.`
                      : 'Distilled 5-card research monographs with open-access PDFs and slide-anchored marginalia.'}
                  </p>
                </div>

                <div className="archive-kpi-row">
                  <div className="kpi-box">
                    <span className="kpi-num">{(stats?.totalPapers || papers.length).toLocaleString()}</span>
                    <span className="kpi-label">Briefings</span>
                  </div>
                  <div className="kpi-box">
                    <span className="kpi-num">
                      {(stats?.storagePdfCount ?? stats?.localPdfCount ?? 0).toLocaleString()}
                    </span>
                    <span className="kpi-label">PDFs Ready</span>
                  </div>
                  <div className="kpi-box">
                    <span className="kpi-num">{(stats?.topics?.length || 0).toLocaleString()}</span>
                    <span className="kpi-label">Disciplines</span>
                  </div>
                </div>
              </section>

              {/* Stream Controls + Layout Switch */}
              <div className="stream-toolbar">
                <div className="stream-tabs">
                  {([
                    ['for-you', 'Curated'],
                    ['trending', 'Recurring'],
                    ['fresh', 'Latest'],
                    ['topics', 'Disciplines'],
                  ] as [FeedTab, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`stream-tab ${feedTab === id ? 'active' : ''}`}
                      onClick={() => {
                        setFeedTab(id);
                        if (id !== 'topics') setSelectedTopic('');
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="stream-controls-right">
                  <div className="layout-toggle" role="group" aria-label="Card layout">
                    <button
                      type="button"
                      className={!isCompactLayout ? 'active' : ''}
                      onClick={() => updateProfile({ cardLayout: 'spread' })}
                      title="Editorial Spread layout"
                    >
                      <Columns2 size={15} />
                      <span>Spread</span>
                    </button>
                    <button
                      type="button"
                      className={isCompactLayout ? 'active' : ''}
                      onClick={() => updateProfile({ cardLayout: 'compact' })}
                      title="Compact single-column deck"
                    >
                      <Square size={14} />
                      <span>Deck</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className={`filter-toggle-btn ${showSortPanel ? 'active' : ''}`}
                    onClick={() => setShowSortPanel((v) => !v)}
                  >
                    <SlidersHorizontal size={15} />
                    <span>Sort</span>
                  </button>
                </div>
              </div>

              {/* Discipline Ribbon */}
              <div className="topic-ribbon">
                <button
                  type="button"
                  className={`topic-pill ${!selectedTopic ? 'active' : ''}`}
                  onClick={() => setSelectedTopic('')}
                >
                  All fields
                </button>
                {(stats?.topics || []).map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className={`topic-pill ${selectedTopic === t.name ? 'active' : ''}`}
                    onClick={() => setSelectedTopic(selectedTopic === t.name ? '' : t.name)}
                  >
                    <span className="topic-dot" style={{ background: t.dot }} />
                    {t.name}
                    <span className="topic-count">{t.count}</span>
                  </button>
                ))}
              </div>

              {/* Sort Panel */}
              {showSortPanel && (
                <div className="sort-drawer">
                  <span className="sort-drawer-label">Order by</span>
                  {([
                    ['default', 'Editorial default'],
                    ['newest', 'Most recent alert'],
                    ['recommended', 'Most surfaced'],
                    ['with-pdf', 'PDF archived first'],
                  ] as [SortOrder, string][]).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`topic-pill ${sortOrder === val ? 'active' : ''}`}
                      onClick={() => setSortOrder(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {/* Feed List */}
              {loadingPapers ? (
                <div className="loading-state">
                  <Loader2 size={24} className="spin" />
                  <span>Assembling your paper briefings…</span>
                </div>
              ) : visibleFeed.length === 0 ? (
                <div className="panel-card" style={{ textAlign: 'center' }}>
                  <Database size={26} color="var(--brand)" style={{ marginBottom: 10 }} />
                  <h3 style={{ marginBottom: 6 }}>No briefings match this view</h3>
                  <p className="hint">
                    {papers.length === 0 && DATA_MODE === 'local'
                      ? 'Your local SQLite archive is empty. Run `uv run scholia fetch` or `uv run scholia demo` to populate briefings.'
                      : 'Try clearing the active discipline or sort filters.'}
                  </p>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      setSelectedTopic('');
                      setSortOrder('default');
                      setFeedTab('for-you');
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="spreads-list">
                  {visibleFeed.map((paper, idx) => (
                    <DeckSpread
                      key={paper.docId}
                      paper={paper}
                      dataMode={DATA_MODE}
                      compactMode={isCompactLayout}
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

                  {hasMore && (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 0 36px' }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={loadingMore}
                        onClick={() => loadPapers(false)}
                      >
                        {loadingMore ? 'Loading more briefings…' : 'Load more briefings'}
                      </button>
                    </div>
                  )}
                </div>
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
      )}

      {/* Mobile Bottom Dock */}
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
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={showToast}
        />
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
