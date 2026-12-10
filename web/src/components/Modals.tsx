import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { Check, FolderPlus, Loader2, ThumbsUp, Trash2, Upload, X } from 'lucide-react';
import { auth, db, googleProvider, storage } from '../firebase';
import { localApi } from '../data/localApi';
import { AppDataMode, CommentItem, Paper, UserCollection } from '../types';

/* ==================== AUTH MODAL (FIREBASE MODE) ==================== */
interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open || !auth) return null;

  const handleGoogle = async () => {
    if (!auth || !googleProvider) return;
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onSuccess('Signed in with Google');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) return;
    setError('');
    setLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        onSuccess('Signed in to Scholia');
      } else {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
        onSuccess('Account created — welcome to Scholia');
      }
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    if (!auth) return;
    setError('');
    setLoading(true);
    try {
      await signInAnonymously(auth);
      onSuccess('Guest session started');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Guest sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{mode === 'signin' ? 'Sign in to Scholia' : 'Create an account'}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
          Sync your reading folders, annotations, discipline filters, and archived PDFs across devices.
        </p>

        <button
          type="button"
          className="primary-btn"
          style={{ width: '100%', marginBottom: 12 }}
          onClick={handleGoogle}
          disabled={loading}
        >
          {loading ? <Loader2 size={16} className="spin" /> : null}
          Continue with Google
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            margin: '14px 0',
            fontSize: 12,
            color: 'var(--ink-muted)',
          }}
        >
          <span style={{ flex: 1, height: 1, background: 'var(--rule)' }} />
          <span>or with email</span>
          <span style={{ flex: 1, height: 1, background: 'var(--rule)' }} />
        </div>

        <form onSubmit={handleEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input
            type="email"
            required
            placeholder="Email address"
            className="form-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Password (min. 6 characters)"
            className="form-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <div style={{ fontSize: 12.5, color: 'var(--accent)', padding: '4px 2px' }}>{error}</div>}
          <button type="submit" className="secondary-btn" disabled={loading}>
            {mode === 'signin' ? 'Sign in with Email' : 'Create Email Account'}
          </button>
        </form>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid var(--rule)',
            fontSize: 13,
          }}
        >
          <button
            type="button"
            style={{ color: 'var(--ink-soft)', textDecoration: 'underline' }}
            onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
          >
            {mode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
          </button>

          <button
            type="button"
            style={{ color: 'var(--ink-muted)' }}
            onClick={handleGuest}
            disabled={loading}
          >
            Continue as guest
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== SLIDE-ANCHORED ANNOTATIONS MODAL ==================== */
interface CommentsModalProps {
  paper: Paper | null;
  dataMode: AppDataMode;
  initialSlide: number;
  user: User | null;
  handle: string;
  onClose: () => void;
  onRequireAuth: () => void;
  onCommentCountDelta: (paperId: string, delta: number) => void;
}

export const CommentsModal: React.FC<CommentsModalProps> = ({
  paper,
  dataMode,
  initialSlide,
  user,
  handle,
  onClose,
  onRequireAuth,
  onCommentCountDelta,
}) => {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [selectedSlide, setSelectedSlide] = useState(initialSlide);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSelectedSlide(initialSlide);
  }, [initialSlide, paper?.docId]);

  useEffect(() => {
    if (!paper) return;
    if (dataMode === 'local') {
      localApi
        .getComments(paper.docId)
        .then((res) => setComments(res.comments || []))
        .catch(() => setComments([]));
      return;
    }

    if (!db) return;
    const q = query(
      collection(db, 'papers', paper.docId, 'comments'),
      orderBy('createdAt', 'desc'),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CommentItem, 'id'>),
          })),
        );
      },
      () => setComments([]),
    );
    return unsub;
  }, [paper, dataMode]);

  if (!paper) return null;

  const canPost = dataMode === 'local' || Boolean(user);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPost) {
      onRequireAuth();
      return;
    }
    const clean = draft.trim();
    if (!clean) return;
    setSubmitting(true);
    try {
      if (dataMode === 'local') {
        const created = await localApi.addComment(
          paper.docId,
          selectedSlide,
          clean,
          handle || 'local-scholar',
        );
        setComments((prev) => [created, ...prev]);
        onCommentCountDelta(paper.docId, 1);
        setDraft('');
      } else if (db && user) {
        await addDoc(collection(db, 'papers', paper.docId, 'comments'), {
          authorUid: user.uid,
          authorHandle: handle || 'scholar-reader',
          text: clean,
          slideIndex: selectedSlide,
          likeCount: 0,
          createdAt: new Date().toISOString(),
        });
        await updateDoc(doc(db, 'papers', paper.docId), {
          commentCount: increment(1),
        });
        onCommentCountDelta(paper.docId, 1);
        setDraft('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (c: CommentItem) => {
    if (dataMode === 'local') {
      await localApi.deleteComment(paper.docId, c.id);
      setComments((prev) => prev.filter((item) => item.id !== c.id));
      onCommentCountDelta(paper.docId, -1);
      return;
    }
    if (!db || !user || c.authorUid !== user.uid) return;
    await deleteDoc(doc(db, 'papers', paper.docId, 'comments', c.id));
    await updateDoc(doc(db, 'papers', paper.docId), {
      commentCount: increment(-1),
    });
    onCommentCountDelta(paper.docId, -1);
  };

  const handleLikeComment = async (c: CommentItem) => {
    if (dataMode === 'local') {
      const res = await localApi.likeComment(paper.docId, c.id);
      setComments((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, likeCount: res.likeCount } : item)),
      );
      return;
    }
    if (!db || !user) {
      onRequireAuth();
      return;
    }
    await updateDoc(doc(db, 'papers', paper.docId, 'comments', c.id), {
      likeCount: increment(1),
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Marginalia &amp; Card Notes</h3>
            <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
              {paper.shortAuthor} · {paper.title.slice(0, 62)}
              {paper.title.length > 62 ? '…' : ''}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18, maxHeight: 320, overflowY: 'auto' }}>
          {comments.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13.5 }}>
              No marginalia yet. Anchor a note to any card below to record a methodological insight or citation hook.
            </div>
          ) : (
            comments.map((c) => (
              <div
                key={c.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: 'var(--surface-tint)',
                  border: '1px solid var(--rule)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{c.authorHandle}</strong>
                    <span className="folio-code">Card 0{c.slideIndex + 1}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => handleLikeComment(c)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--ink-muted)' }}
                    >
                      <ThumbsUp size={12} />
                      {c.likeCount || 0}
                    </button>
                    {(dataMode === 'local' || user?.uid === c.authorUid) && (
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        style={{ color: 'var(--ink-muted)' }}
                        aria-label="Delete note"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.48 }}>{c.text}</p>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)', marginRight: 2 }}>Anchor to:</span>
            {paper.slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`topic-chip ${selectedSlide === idx ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 11.5 }}
                onClick={() => setSelectedSlide(idx)}
              >
                0{idx + 1}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="form-input"
              placeholder={canPost ? `Add marginalia for card 0${selectedSlide + 1}…` : 'Sign in to add marginalia…'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={1200}
            />
            <button type="submit" className="primary-btn" disabled={submitting}>
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ==================== UPLOAD PDF TO CLOUD STORAGE MODAL ==================== */
interface UploadPdfModalProps {
  paper: Paper | null;
  user: User | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onUploaded: (paperId: string, storagePath: string, storageUrl: string) => void;
}

export const UploadPdfModal: React.FC<UploadPdfModalProps> = ({
  paper,
  user,
  onClose,
  onRequireAuth,
  onUploaded,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  if (!paper || !storage || !db) return null;

  const isPermanentUser = Boolean(user && !user.isAnonymous);

  const handleUpload = async () => {
    if (!isPermanentUser) {
      onRequireAuth();
      return;
    }
    if (!file || !storage || !db) return;
    setError('');
    setUploading(true);
    setProgress(0);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const storagePath = `pdfs/${paper.paperId}_${safeName}`;
    const storageRef = ref(storage, storagePath);

    try {
      const task = uploadBytesResumable(storageRef, file, { contentType: 'application/pdf' });
      await new Promise<void>((resolve, reject) => {
        task.on(
          'state_changed',
          (snap) => {
            setProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          },
          reject,
          () => resolve(),
        );
      });
      const url = await getDownloadURL(storageRef);
      await updateDoc(doc(db, 'papers', paper.docId), {
        storagePdfPath: storagePath,
        storagePdfUrl: url,
        hasStoragePdf: true,
      });
      onUploaded(paper.docId, storagePath, url);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Archive PDF to Cloud Storage</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--ink-soft)', lineHeight: 1.48 }}>
          Attach the PDF for <strong>{paper.title}</strong> to store it alongside this briefing.
        </p>

        {!isPermanentUser ? (
          <div style={{ padding: 14, borderRadius: 10, background: 'var(--surface-tint)', marginBottom: 14, fontSize: 13.5 }}>
            Sign in with Google or Email to upload PDFs to Cloud Storage.
            <div style={{ marginTop: 10 }}>
              <button type="button" className="primary-btn" onClick={onRequireAuth}>
                Sign in to upload
              </button>
            </div>
          </div>
        ) : (
          <>
            <label
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                padding: '24px 16px',
                borderRadius: 10,
                border: '1.5px dashed var(--rule-strong)',
                cursor: 'pointer',
                marginBottom: 14,
              }}
            >
              <Upload size={22} />
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                {file ? file.name : 'Choose a PDF file (up to 50 MB)'}
              </span>
              <input
                type="file"
                accept="application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>

            {uploading && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 5 }}>
                  Uploading… {progress}%
                </div>
                <div style={{ height: 6, borderRadius: 99, background: 'var(--surface-tint)', overflow: 'hidden' }}>
                  <div style={{ width: `${progress}%`, height: '100%', background: 'var(--brand)', transition: 'width 0.15s' }} />
                </div>
              </div>
            )}

            {error && <div style={{ fontSize: 12.5, color: 'var(--accent)', marginBottom: 12 }}>{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="secondary-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="primary-btn" disabled={!file || uploading} onClick={handleUpload}>
                Upload PDF
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ==================== ADD TO READING FOLDER MODAL ==================== */
interface CollectionModalProps {
  paper: Paper | null;
  collections: UserCollection[];
  onClose: () => void;
  onTogglePaperInCollection: (collectionId: string, paperId: string) => void;
  onCreateCollection: (name: string, initialPaperId?: string) => void;
}

export const CollectionModal: React.FC<CollectionModalProps> = ({
  paper,
  collections,
  onClose,
  onTogglePaperInCollection,
  onCreateCollection,
}) => {
  const [newName, setNewName] = useState('');
  if (!paper) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateCollection(newName.trim(), paper.docId);
    setNewName('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Organize into Reading Folder</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {collections.map((col) => {
            const has = col.paperIds.includes(paper.docId);
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => onTogglePaperInCollection(col.id, paper.docId)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '11px 14px',
                  borderRadius: 9,
                  background: 'var(--surface-tint)',
                  border: `1px solid ${has ? 'var(--brand)' : 'var(--rule)'}`,
                }}
              >
                <span>
                  <strong style={{ fontSize: 14 }}>{col.name}</strong>
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)', marginLeft: 8 }}>
                    {col.paperIds.length} papers
                  </span>
                </span>
                {has && <Check size={16} color="var(--brand)" />}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCreate} style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            className="form-input"
            placeholder="New folder name…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={80}
          />
          <button type="submit" className="primary-btn">
            <FolderPlus size={15} />
            Create
          </button>
        </form>
      </div>
    </div>
  );
};

/* ==================== KEYBOARD SHORTCUTS MODAL ==================== */
export const ShortcutsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null;
  const rows: [string[], string][] = [
    [['J', 'K'], 'Next / previous briefing spread'],
    [['L', 'H'], 'Next / previous briefing card'],
    [['S'], 'Bookmark or remove current paper'],
    [['O'], 'Open PDF for current paper'],
    [['?'], 'Toggle keyboard shortcuts'],
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Keyboard Shortcuts</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {rows.map(([keys, desc], i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 14 }}>
              <span style={{ color: 'var(--ink-soft)' }}>{desc}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {keys.map((k) => (
                  <span key={k} className="kbd">
                    {k}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
