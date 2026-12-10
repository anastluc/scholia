import React from 'react';
import { PaperPalette } from '../types';

interface CoverArtworkProps {
  coverUrl?: string;
  storageCoverUrl?: string;
  pattern: string;
  palette: PaperPalette;
  paperId: number;
}

export const CoverArtwork: React.FC<CoverArtworkProps> = ({
  coverUrl,
  storageCoverUrl,
  pattern,
  palette,
  paperId,
}) => {
  const imgSrc = storageCoverUrl || coverUrl;

  if (imgSrc) {
    return (
      <div className="cover-bg-layer" aria-hidden="true">
        <img className="cover-photo" src={imgSrc} alt="" loading="lazy" />
        <div className="cover-photo-scrim" />
      </div>
    );
  }

  const uid = `monograph-${paperId}-${pattern}`;

  return (
    <div className="cover-bg-layer" aria-hidden="true">
      <svg
        viewBox="0 0 400 500"
        preserveAspectRatio="xMidYMid slice"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <defs>
          <linearGradient id={`${uid}-wash`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={palette.haze} stopOpacity="0.88" />
            <stop offset="55%" stopColor={palette.deep} stopOpacity="0.98" />
            <stop offset="100%" stopColor={palette.deep} stopOpacity="1" />
          </linearGradient>
          <linearGradient id={`${uid}-scrim`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.deep} stopOpacity="0.06" />
            <stop offset="48%" stopColor={palette.deep} stopOpacity="0.28" />
            <stop offset="82%" stopColor={palette.deep} stopOpacity="0.92" />
            <stop offset="100%" stopColor={palette.deep} stopOpacity="0.99" />
          </linearGradient>
          <pattern id={`${uid}-dots`} width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.8" fill={palette.glow} fillOpacity="0.14" />
          </pattern>
        </defs>

        {/* Monograph Base & Subtle Archival Dot Grid */}
        <rect width="400" height="500" fill={`url(#${uid}-wash)`} />
        <rect width="400" height="500" fill={`url(#${uid}-dots)`} />

        {/* Architectural inner frame rule */}
        <rect
          x="16"
          y="16"
          width="368"
          height="468"
          fill="none"
          stroke={palette.glow}
          strokeOpacity="0.18"
          strokeWidth="0.9"
        />

        {/* Pattern 1: Astrolabe / Meridian (orbital) */}
        {(pattern === 'orbital' || pattern === 'meridian') && (
          <g fill="none" stroke={palette.glow}>
            <circle cx="268" cy="146" r="108" strokeOpacity="0.22" strokeWidth="1" />
            <circle cx="268" cy="146" r="76" strokeOpacity="0.34" strokeWidth="1.2" strokeDasharray="3 5" />
            <circle cx="268" cy="146" r="44" fill={palette.glow} fillOpacity="0.14" strokeOpacity="0.52" />
            <line x1="120" y1="146" x2="384" y2="146" strokeOpacity="0.24" strokeWidth="0.9" />
            <line x1="268" y1="16" x2="268" y2="275" strokeOpacity="0.24" strokeWidth="0.9" />
            <path d="M 160 220 Q 268 120 375 72" strokeOpacity="0.45" strokeWidth="1.2" />
            <rect x="261" y="139" width="14" height="14" transform="rotate(45 268 146)" fill={palette.glow} fillOpacity="0.82" stroke="none" />
          </g>
        )}

        {/* Pattern 2: Printmaking Ridges (topo) */}
        {(pattern === 'topo' || pattern === 'contour') && (
          <g fill="none" stroke={palette.glow}>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <path
                key={i}
                d={`M 16 ${78 + i * 20} C 110 ${42 + i * 16}, 235 ${155 + i * 12}, 384 ${84 + i * 18}`}
                strokeWidth={i === 3 ? '1.6' : '0.95'}
                strokeOpacity={0.44 - i * 0.036}
              />
            ))}
            <circle cx="294" cy="128" r="24" fill={palette.glow} fillOpacity="0.18" strokeOpacity="0.5" />
            <circle cx="294" cy="128" r="5" fill={palette.glow} stroke="none" opacity="0.88" />
          </g>
        )}

        {/* Pattern 3: Citation Taxonomy Graph (constellation) */}
        {(pattern === 'constellation' || pattern === 'graph') && (
          <g>
            <g stroke={palette.glow} strokeOpacity="0.32" strokeWidth="1">
              <line x1="68" y1="110" x2="182" y2="92" />
              <line x1="182" y1="92" x2="292" y2="132" />
              <line x1="182" y1="92" x2="212" y2="196" />
              <line x1="292" y1="132" x2="346" y2="86" />
              <line x1="292" y1="132" x2="318" y2="218" />
              <line x1="212" y1="196" x2="318" y2="218" />
              <line x1="68" y1="110" x2="112" y2="202" />
              <line x1="112" y1="202" x2="212" y2="196" />
            </g>
            {[
              [68, 110, 5],
              [182, 92, 8],
              [292, 132, 10],
              [212, 196, 6],
              [346, 86, 4.5],
              [318, 218, 5.5],
              [112, 202, 4.5],
            ].map(([cx, cy, r], i) => (
              <g key={i}>
                <rect
                  x={cx - r}
                  y={cy - r}
                  width={r * 2}
                  height={r * 2}
                  fill={i === 2 ? palette.glow : palette.deep}
                  stroke={palette.glow}
                  strokeWidth="1.2"
                  opacity={i === 2 ? 0.92 : 0.85}
                />
              </g>
            ))}
          </g>
        )}

        {/* Pattern 4: Swiss Monograph Arch (bauhaus) */}
        {(pattern === 'bauhaus' || pattern === 'arch') && (
          <g>
            <path
              d="M 196 244 L 196 132 A 84 84 0 0 1 364 132 L 364 244 Z"
              fill={palette.glow}
              fillOpacity="0.14"
              stroke={palette.glow}
              strokeOpacity="0.42"
              strokeWidth="1.1"
            />
            <path
              d="M 228 244 L 228 148 A 52 52 0 0 1 332 148 L 332 244 Z"
              fill="none"
              stroke={palette.glow}
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            <rect x="44" y="84" width="124" height="160" fill="none" stroke={palette.glow} strokeOpacity="0.22" />
            <line x1="44" y1="164" x2="364" y2="164" stroke={palette.glow} strokeOpacity="0.3" strokeDasharray="4 4" />
            <circle cx="280" cy="132" r="18" fill={palette.glow} fillOpacity="0.72" />
          </g>
        )}

        {/* Pattern 5: Harmonic Ruling (waves) */}
        {(pattern === 'waves' || pattern === 'folio') && (
          <g fill="none" stroke={palette.glow}>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
              <path
                key={i}
                d={`M 16 ${64 + i * 18} L 146 ${64 + i * 18} Q 212 ${64 + i * 18}, 256 ${116 + i * 12} T 384 ${92 + i * 16}`}
                strokeWidth="1.05"
                strokeOpacity={0.42 - i * 0.032}
              />
            ))}
          </g>
        )}

        {/* Pattern 6: Archival Matrix (lattice) */}
        {(pattern === 'lattice' || pattern === 'grid') && (
          <g>
            {Array.from({ length: 6 }).map((_, row) =>
              Array.from({ length: 8 }).map((__, col) => {
                const x = 44 + col * 42;
                const y = 52 + row * 32;
                const active = (row + col + paperId) % 5 === 0;
                return (
                  <rect
                    key={`${row}-${col}`}
                    x={x}
                    y={y}
                    width={active ? 18 : 10}
                    height={active ? 18 : 10}
                    fill={active ? palette.glow : 'none'}
                    fillOpacity={active ? 0.34 : 0}
                    stroke={palette.glow}
                    strokeOpacity={active ? 0.65 : 0.24}
                    strokeWidth="0.9"
                  />
                );
              }),
            )}
          </g>
        )}

        <rect width="400" height="500" fill={`url(#${uid}-scrim)`} />
      </svg>
    </div>
  );
};
