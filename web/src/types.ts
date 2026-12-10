export interface PaperPalette {
  id: string;
  deep: string;
  haze: string;
  paper: string;
  ink: string;
  glow: string;
  mark: string;
  dot: string;
}

export interface CoverMetric {
  value: string;
  label: string;
}

export interface CoverSlide {
  type: 'cover';
  subtopic: string;
  hook: string;
  metric?: CoverMetric | null;
  pattern: string;
}

export interface BeforeAfterSlide {
  type: 'before_after';
  kicker: string;
  heading: string;
  beforeLabel: string;
  beforeText: string;
  afterLabel: string;
  afterText: string;
  accentNote?: string;
}

export interface ResultsRow {
  cells: string[];
  highlight?: boolean;
}

export interface ResultsSlide {
  type: 'results';
  kicker: string;
  heading: string;
  columns: string[];
  rows: ResultsRow[];
  footnote?: string;
}

export interface StepItem {
  title: string;
  body: string;
}

export interface StepsSlide {
  type: 'steps';
  kicker: string;
  heading: string;
  steps: StepItem[];
}

export interface CaveatPoint {
  title: string;
  body: string;
}

export interface CaveatSlide {
  type: 'caveat';
  kicker: string;
  heading: string;
  points: CaveatPoint[];
}

export interface TakeawaysSlide {
  type: 'takeaways';
  kicker: string;
  heading: string;
  bullets: string[];
}

export type PaperSlide =
  | CoverSlide
  | BeforeAfterSlide
  | ResultsSlide
  | StepsSlide
  | CaveatSlide
  | TakeawaysSlide;

export interface Paper {
  paperId: number;
  docId: string;
  title: string;
  authors: string;
  shortAuthor: string;
  monogram: string;
  venue: string;
  publicationYear: number | null;
  snippet: string;
  caption: string;
  articleUrl: string;
  pdfUrl: string;
  localPdfPath: string;
  localPdfUrl?: string;
  oaSource?: string;
  scholarUrl: string;
  arxivId: string;
  doi: string;
  firstRecommendedDate: string;
  lastRecommendedDate: string;
  timesRecommended: number;
  primaryTopic: string;
  topics: string[];
  palette: PaperPalette;
  hasCustomCover: boolean;
  coverUrl: string;
  storageCoverUrl?: string;
  storagePdfPath: string;
  storagePdfUrl: string;
  hasStoragePdf: boolean;
  hasLocalPdf: boolean;
  slideCount: number;
  readMinutes: number;
  slides: PaperSlide[];
  bibtex: string;
  likeCount: number;
  commentCount: number;
  featuredRank: number;
  searchTokens?: string[];
}

export interface TopicStat {
  name: string;
  count: number;
  dot: string;
}

export interface CatalogStats {
  totalPapers: number;
  totalEmails: number;
  totalRecommendations: number;
  dateMin: string;
  dateMax: string;
  localPdfCount: number;
  storagePdfCount?: number;
  customCoverCount: number;
  featuredCount: number;
  topics: TopicStat[];
}

export interface CommentItem {
  id: string;
  authorUid: string;
  authorHandle: string;
  text: string;
  slideIndex: number;
  likeCount: number;
  createdAt: string;
}

export interface UserCollection {
  id: string;
  name: string;
  description?: string;
  paperIds: string[];
  createdAt: string;
}

export interface UserProfile {
  handle: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
  followedTopics: string[];
  mutedTopics: string[];
  theme: 'light' | 'dark' | 'system';
  defaultTab: FeedTab;
  defaultOrder: SortOrder;
  hideRead: boolean;
  cardLayout?: 'spread' | 'compact';
}

export type AppDataMode = 'local' | 'firebase';
export type RouteId = 'feed' | 'explore' | 'flow' | 'library' | 'settings';
export type FeedTab = 'for-you' | 'trending' | 'fresh' | 'topics';
export type SortOrder = 'default' | 'newest' | 'recommended' | 'with-pdf';

declare global {
  interface Window {
    __SCHOLIA_MODE__?: AppDataMode;
  }
}
