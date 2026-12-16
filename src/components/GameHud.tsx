import React from 'react';
import { Volume2, VolumeX, Pause, Video, Zap, Accessibility, Eye, Shield } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onToggleLimp: () => void;
  onToggleSlowMo: () => void;
  onToggleFirstPerson: () => void;
  onToggleReplay: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  onToggleMute,
  onPause,
  onToggleLimp,
  onToggleSlowMo,
  onToggleFirstPerson,
  onToggleReplay,
}) => {
  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4">
      {/* Subtle peripheral Slow-Mo border tint (no blur, zero center obstruction) */}
      {hud.isSlowMo && (
        <div
          className="fixed inset-0 pointer-events-none border-8 border-sky-400/55"
          aria-hidden="true"
        />
      )}

      {/* Top Perimeter Bar: Left Telemetry + Top-Edge Center Boss/Banner + Right Controls */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2 sm:gap-3">
          {/* Top-Left Cluster */}
          <div className="flex flex-col gap-1.5 min-w-0 shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-4 bg-slate-900/90 text-white px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl border-2 border-slate-950 shadow-[0_3px_0_rgba(15,23,42,0.65)]">
              <div>
                <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-sky-300">
                  Dist
                </div>
                <div
                  data-testid="hud-distance"
                  className="font-mono-num text-base sm:text-xl font-bold leading-none text-white"
                >
                  {hud.distance}m
                </div>
              </div>

              <div className="h-5 sm:h-6 w-px bg-slate-700" aria-hidden="true" />

              <div>
                <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  CP
                </div>
                <div
                  data-testid="hud-checkpoints"
                  className="font-mono-num text-base sm:text-xl font-bold leading-none text-emerald-400"
                >
                  {hud.checkpoints}
                </div>
              </div>

              <div className="h-5 sm:h-6 w-px bg-slate-700" aria-hidden="true" />

              <div>
                <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Coins
                </div>
                <div
                  data-testid="hud-coins"
                  className="font-mono-num text-base sm:text-xl font-bold leading-none text-amber-400"
                >
                  {hud.totalCoins}
                </div>
              </div>
            </div>

            {/* Hearts, Active Power-up & Buddy-Bot Row */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* 3 Discrete SVG Heart Sockets */}
              <div
                className="flex items-center gap-1 bg-slate-900/85 px-2 py-1 rounded-lg border-2 border-slate-950"
                aria-label={`Lives: ${hud.hearts} of ${hud.maxHearts}`}
              >
                {Array.from({ length: hud.maxHearts }).map((_, idx) => {
                  const full = idx < hud.hearts;
                  return (
                    <svg
                      key={idx}
                      viewBox="0 0 24 24"
                      className="w-3.5 h-3.5 sm:w-4 sm:h-4"
                      aria-hidden="true"
                    >
                      <path
                        d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
                        fill={full ? '#F43F5E' : '#1E293B'}
                        stroke="#0F172A"
                        strokeWidth="2"
                      />
                    </svg>
                  );
                })}
              </div>

              {hud.activePowerUp && (
                <div className="flex items-center gap-1.5 bg-slate-900/90 text-white px-2 py-1 rounded-lg border-2 border-slate-950">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: hud.activePowerUp.colorHex }}
                  />
                  <span className="text-[11px] font-bold whitespace-nowrap">
                    {hud.activePowerUp.label}
                  </span>
                  <span className="font-mono-num text-[11px] text-slate-300">
                    {hud.activePowerUp.remaining.toFixed(1)}s
                  </span>
                </div>
              )}

              {hud.buddyStatus && (
                <div
                  data-testid="hud-buddy-status"
                  className="flex items-center gap-1 bg-cyan-400/95 text-slate-950 px-2 py-1 rounded-lg border-2 border-slate-950"
                >
                  <Shield className="w-3 h-3 shrink-0" />
                  <span className="text-[10px] font-extrabold whitespace-nowrap">
                    {hud.buddyStatus}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Desktop Top-Edge Center: Compact Boss HP Bar & Compact Equip/Milestone Toast */}
          <div className="hidden md:flex flex-col items-center gap-1 min-w-0 max-w-xs">
            {hud.boss && (
              <div
                data-testid="boss-health-bar"
                className="w-60 bg-slate-900/92 text-white px-2.5 py-1.5 rounded-lg border-2 border-slate-950 shadow-[0_2px_0_#0f172a]"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-display font-extrabold text-[11px] tracking-wide text-rose-400 truncate">
                    {hud.boss.name}
                  </span>
                  <span className="font-mono-num text-[10px] font-bold text-amber-300 shrink-0">
                    {hud.boss.ragdolling
                      ? 'RAGDOLL!'
                      : hud.boss.stunned
                        ? 'DIZZY!'
                        : `${hud.boss.hp}/${hud.boss.maxHp}`}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden border border-slate-950">
                  <div
                    className={`h-full transition-all duration-150 ${
                      hud.boss.stunned ? 'bg-amber-400' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {hud.bannerText && (
              <div
                data-testid="hud-banner-toast"
                className="bg-amber-400 text-slate-950 font-display font-extrabold text-xs px-3 py-1 rounded-lg border-2 border-slate-950 shadow-[0_2px_0_#0f172a] whitespace-nowrap"
              >
                {hud.bannerText}
              </div>
            )}
          </div>

          {/* Top-Right Utility & Ability Cluster */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
              {/* First-Person / Third-Person View Toggle [R] */}
              <button
                type="button"
                tabIndex={-1}
                data-testid="btn-first-person"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleFirstPerson();
                }}
                aria-label={hud.isFirstPerson ? 'Switch to Third-Person View' : 'Switch to First-Person View'}
                className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border-2 border-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  hud.isFirstPerson
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-900/90 text-white hover:bg-slate-800'
                }`}
              >
                <Eye className="w-4 h-4" />
                <span className="hidden sm:inline">{hud.isFirstPerson ? '1P [R]' : '3P [R]'}</span>
              </button>

              {/* Ragdoll Mode Toggle [F] */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleLimp();
                }}
                aria-label="Toggle Full Limp Ragdoll"
                className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border-2 border-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  hud.isLimp
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-900/90 text-white hover:bg-slate-800'
                }`}
              >
                <Accessibility className="w-4 h-4" />
                <span className="hidden sm:inline">{hud.isLimp ? 'LIMP [F]' : 'ACTIVE [F]'}</span>
              </button>

              {/* Slow-Mo Button [Q] */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleSlowMo();
                }}
                aria-label="Toggle Slow Motion"
                className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border-2 border-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  hud.isSlowMo
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-900/90 text-white hover:bg-slate-800'
                }`}
              >
                <Zap className="w-4 h-4" />
                <span className="hidden sm:inline">SLOW-MO [Q]</span>
              </button>

              {/* Replay Cam Button [C] */}
              {hud.hasReplayClip && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleReplay();
                  }}
                  aria-label={hud.isReplayActive ? 'Exit Wipeout Replay' : 'Watch Wipeout Replay'}
                  className={`h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl border-2 border-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    hud.isReplayActive
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-900/90 text-amber-300 hover:bg-slate-800'
                  }`}
                >
                  <Video className="w-4 h-4" />
                  <span className="hidden sm:inline">
                    {hud.isReplayActive ? 'EXIT REPLAY [C]' : 'REPLAY [C]'}
                  </span>
                </button>
              )}

              {/* Mute [M] */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-white border-2 border-slate-950 flex items-center justify-center cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {/* Pause [P] */}
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                aria-label="Pause game"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-white border-2 border-slate-950 flex items-center justify-center cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>

            {/* Slow-Mo Energy Gauge */}
            <div className="flex items-center gap-2 bg-slate-900/85 px-2.5 py-1 rounded-lg border border-slate-950">
              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                Bullet-Time
              </span>
              <div className="w-16 sm:w-20 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-transform duration-75 origin-left"
                  style={{ transform: `scaleX(${hud.slowMoEnergy / 100})` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Top-Edge Center Boss HP Bar & Toast (kept high in top edge) */}
        {(hud.boss || hud.bannerText) && (
          <div className="flex md:hidden flex-col items-center gap-1">
            {hud.boss && (
              <div className="w-52 bg-slate-900/92 text-white px-2.5 py-1 rounded-lg border-2 border-slate-950">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="font-display font-extrabold text-[10px] text-rose-400 truncate">
                    {hud.boss.name}
                  </span>
                  <span className="font-mono-num text-[10px] font-bold text-amber-300 shrink-0">
                    {hud.boss.ragdolling
                      ? 'RAGDOLL!'
                      : hud.boss.stunned
                        ? 'DIZZY!'
                        : `${hud.boss.hp}/${hud.boss.maxHp}`}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      hud.boss.stunned ? 'bg-amber-400' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100))}%` }}
                  />
                </div>
              </div>
            )}
            {hud.bannerText && (
              <div className="bg-amber-400 text-slate-950 font-display font-extrabold text-[11px] px-2.5 py-0.5 rounded-md border-2 border-slate-950 whitespace-nowrap">
                {hud.bannerText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Safe Margin: Contextual Prompt / Replay Notice */}
      <div className="flex justify-center">
        {hud.isReplayActive ? (
          <div className="bg-rose-600 text-white font-display font-bold text-sm px-4 py-2 rounded-xl border-2 border-slate-950">
            WIPEOUT REPLAY CAM · Peak Impact {hud.peakWipeoutImpact} m/s · Press [C] to Resume
          </div>
        ) : hud.grabPrompt ? (
          <div
            data-testid="hud-context-prompt"
            className={`font-bold text-sm px-4 py-1.5 rounded-xl border-2 border-slate-950 ${
              hud.isClinging
                ? 'bg-sky-400 text-slate-950'
                : hud.drivingVehicle
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-slate-900/90 text-amber-300'
            }`}
          >
            {hud.grabPrompt}
          </div>
        ) : (
          <div className="hidden sm:block text-xs font-semibold text-slate-900 bg-white/80 px-3 py-1 rounded-lg border border-slate-900/30">
            WASD Move · Space Jump · F Limp · E Grab/Drive · Click Punch · Q Slow-Mo · R 1P/3P
          </div>
        )}
      </div>
    </div>
  );
};
