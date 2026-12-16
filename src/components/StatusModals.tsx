import React from 'react';
import { Play, RotateCcw, Palette, Home, Video } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface PauseModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onCustomize: () => void;
  onTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  hud,
  onResume,
  onRestart,
  onCustomize,
  onTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/65"
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="w-full max-w-md bg-white text-slate-900 rounded-2xl border-4 border-slate-900 shadow-[0_10px_0_#0f172a] p-6">
        <h2 className="font-display font-extrabold text-3xl text-slate-900 mb-1">
          Course Paused
        </h2>
        <p className="text-sm font-medium text-slate-600 mb-5">
          Distance <span className="font-mono-num font-bold text-slate-900">{hud.distance}m</span> ·{' '}
          Checkpoints <span className="font-mono-num font-bold text-slate-900">{hud.checkpoints}</span>
        </p>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onResume}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-base border-3 border-slate-900 shadow-[0_4px_0_#0f172a] cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" /> Resume Run
          </button>

          <button
            type="button"
            onClick={onCustomize}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-sky-100 hover:bg-sky-200 text-slate-900 font-display font-bold text-base border-2 border-slate-900 cursor-pointer"
          >
            <Palette className="w-4 h-4 text-sky-700" /> Workshop &amp; Friends
          </button>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm border-2 border-slate-900 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Restart
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-display font-bold text-sm border-2 border-slate-900 cursor-pointer"
            >
              <Home className="w-4 h-4" /> Title
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  hud: HudSnapshot;
  onRestart: () => void;
  onWatchReplay: () => void;
  onTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  hud,
  onRestart,
  onWatchReplay,
  onTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/70"
      role="dialog"
      aria-modal="true"
      aria-label="Run Complete"
    >
      <div className="w-full max-w-md bg-white text-slate-900 rounded-2xl border-4 border-slate-900 shadow-[0_10px_0_#0f172a] p-6">
        <h2 className="font-display font-extrabold text-3xl text-rose-600 mb-1">
          Total Wipeout!
        </h2>
        <p className="text-sm font-medium text-slate-600 mb-5">
          Your ragdoll tumbled off the course. Ready for another run?
        </p>

        <div className="grid grid-cols-3 gap-2.5 mb-5">
          <div className="bg-slate-100 rounded-xl p-3 border-2 border-slate-900">
            <div className="text-[11px] font-bold uppercase text-slate-500">Distance</div>
            <div className="font-mono-num text-xl font-bold text-slate-900">{hud.distance}m</div>
          </div>
          <div className="bg-slate-100 rounded-xl p-3 border-2 border-slate-900">
            <div className="text-[11px] font-bold uppercase text-slate-500">Checkpoints</div>
            <div className="font-mono-num text-xl font-bold text-emerald-700">{hud.checkpoints}</div>
          </div>
          <div className="bg-slate-100 rounded-xl p-3 border-2 border-slate-900">
            <div className="text-[11px] font-bold uppercase text-slate-500">Peak Impact</div>
            <div className="font-mono-num text-xl font-bold text-rose-600">
              {Math.round(hud.peakWipeoutImpact)} m/s
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onRestart}
            className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-display font-bold text-lg border-3 border-slate-900 shadow-[0_4px_0_#0f172a] cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" /> Try Again
          </button>

          {hud.hasReplayClip && (
            <button
              type="button"
              onClick={onWatchReplay}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-300 hover:bg-amber-200 text-slate-950 font-display font-bold text-sm border-2 border-slate-900 cursor-pointer"
            >
              <Video className="w-4 h-4" /> Watch Wipeout Replay
            </button>
          )}

          <button
            type="button"
            onClick={onTitle}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-display font-bold text-sm border-2 border-slate-900 cursor-pointer"
          >
            <Home className="w-4 h-4" /> Back to Title
          </button>
        </div>
      </div>
    </div>
  );
};
