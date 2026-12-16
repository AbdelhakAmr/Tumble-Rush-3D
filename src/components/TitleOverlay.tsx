import React from 'react';
import { Volume2, VolumeX, Palette, Play } from 'lucide-react';

interface TitleOverlayProps {
  bestDistance: number;
  bestCheckpoints: number;
  totalCoins: number;
  muted: boolean;
  onStart: () => void;
  onOpenCustomize: () => void;
  onToggleMute: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  bestDistance,
  bestCheckpoints,
  totalCoins,
  muted,
  onStart,
  onOpenCustomize,
  onToggleMute,
}) => {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-6 md:p-10">
      {/* Top Row: Brand Emblem Lockup in calm upper-left sky space + Mute button */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto max-w-md">
          {/* Custom inline SVG Toy-Box Crest Lockup */}
          <div className="mb-3">
            <svg
              viewBox="0 0 420 112"
              className="w-80 md:w-96 h-auto drop-shadow-[0_6px_0_rgba(15,23,42,0.85)]"
              role="img"
              aria-label="Tumble Rush 3D"
            >
              {/* Backing toy-block plaque */}
              <rect
                x="6"
                y="10"
                width="408"
                height="92"
                rx="18"
                fill="#0F172A"
              />
              <rect
                x="6"
                y="4"
                width="408"
                height="92"
                rx="18"
                fill="#FACC15"
                stroke="#0F172A"
                strokeWidth="5"
              />
              {/* Checkered corner accent */}
              <rect x="20" y="18" width="16" height="16" rx="3" fill="#EF4444" />
              <rect x="38" y="18" width="16" height="16" rx="3" fill="#0F172A" />
              <rect x="20" y="36" width="16" height="16" rx="3" fill="#0F172A" />
              <rect x="38" y="36" width="16" height="16" rx="3" fill="#EF4444" />
              {/* Title Typography */}
              <text
                x="68"
                y="50"
                fill="#0F172A"
                fontFamily="'Bricolage Grotesque', sans-serif"
                fontWeight="800"
                fontSize="33"
                letterSpacing="-0.5"
              >
                TUMBLE RUSH
              </text>
              <text
                x="68"
                y="78"
                fill="#1E293B"
                fontFamily="'Plus Jakarta Sans', sans-serif"
                fontWeight="700"
                fontSize="14"
                letterSpacing="1.4"
              >
                ACTIVE RAGDOLL GAUNTLET
              </text>
              {/* 3D badge */}
              <rect x="348" y="18" width="48" height="30" rx="8" fill="#EF4444" stroke="#0F172A" strokeWidth="3" />
              <text
                x="372"
                y="39"
                textAnchor="middle"
                fill="#FFFFFF"
                fontFamily="'JetBrains Mono', monospace"
                fontWeight="700"
                fontSize="17"
              >
                3D
              </text>
            </svg>
          </div>

          {/* Unboxed clean best-run metadata */}
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-900 mb-5 pl-1">
            <span className="font-mono-num">Best {bestDistance}m</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{bestCheckpoints} Checkpoints</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">{totalCoins} Coins</span>
          </div>

          {/* Primary & Secondary Actions (<= 3 menu actions) */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-rose-500 hover:bg-rose-400 active:translate-y-0.5 text-white font-display font-bold text-lg border-3 border-slate-900 shadow-[0_5px_0_#0f172a] transition-transform cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
            >
              <Play className="w-5 h-5 fill-current" />
              Play Course
            </button>

            <button
              type="button"
              onClick={onOpenCustomize}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-white hover:bg-slate-50 active:translate-y-0.5 text-slate-900 font-display font-bold text-base border-3 border-slate-900 shadow-[0_5px_0_#0f172a] transition-transform cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
            >
              <Palette className="w-5 h-5 text-sky-600" />
              Workshop &amp; Friends
            </button>
          </div>
        </div>

        {/* Top-Right Mute Button */}
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="pointer-events-auto w-11 h-11 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] flex items-center justify-center cursor-pointer transition-transform active:translate-y-0.5"
        >
          {muted ? <VolumeX className="w-5 h-5 text-rose-500" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Bottom Safe Margin: Flat Single-Line Control Hint */}
      <div className="flex justify-center">
        <p className="text-xs md:text-sm font-bold text-slate-900 bg-white/90 px-4 py-1.5 rounded-lg border-2 border-slate-900 whitespace-nowrap overflow-hidden text-ellipsis max-w-full">
          WASD Move · Space Jump · F Limp Ragdoll · E Grab/Throw · Click Punch · Q Slow-Mo · Drag Orbit
        </p>
      </div>
    </div>
  );
};
