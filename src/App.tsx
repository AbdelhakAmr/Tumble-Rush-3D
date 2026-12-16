import { useEffect, useRef, useState } from 'react';
import { CustomizeModal } from './components/CustomizeModal';
import { GameHud } from './components/GameHud';
import { GameOverModal, PauseModal } from './components/StatusModals';
import { TitleOverlay } from './components/TitleOverlay';
import { SoundEngine } from './game/audio';
import {
  loadSave,
  persistSave,
  purchaseOrSelectFriend,
  purchaseOrSelectSkin,
  purchaseOrSelectTrail,
} from './game/progression';
import type { FriendId, HudSnapshot, PersistentSave, SkinId, TrailId } from './game/types';
import { GameWorld } from './game/world';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  distance: 0,
  checkpoints: 0,
  runCoins: 0,
  totalCoins: 0,
  hearts: 3,
  maxHearts: 3,
  isLimp: false,
  isClinging: false,
  isSlowMo: false,
  isFirstPerson: false,
  slowMoEnergy: 100,
  isGrabbing: false,
  drivingVehicle: null,
  grabPrompt: null,
  isReplayActive: false,
  hasReplayClip: false,
  replayProgress: 0,
  peakWipeoutImpact: 0,
  activePowerUp: null,
  boss: null,
  buddyStatus: null,
  bannerText: null,
  bestDistance: 0,
  bestCheckpoints: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<GameWorld | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);

  const [save, setSave] = useState<PersistentSave>(() => loadSave());
  const saveRef = useRef<PersistentSave>(save);
  saveRef.current = save;

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    ...INITIAL_HUD,
    totalCoins: save.coins,
    bestDistance: save.bestDistance,
    bestCheckpoints: save.bestCheckpoints,
  }));
  const hudRef = useRef<HudSnapshot>(hud);
  hudRef.current = hud;

  const [customizeOpen, setCustomizeOpen] = useState(false);

  useEffect(() => {
    document.body.dataset.state = hud.phase;
  }, [hud.phase]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initialSave = saveRef.current;
    const sound = new SoundEngine(initialSave.muted);
    soundRef.current = sound;

    const world = new GameWorld({
      container,
      sound,
      skinId: initialSave.selectedSkin,
      trailId: initialSave.selectedTrail,
      friendId: initialSave.selectedFriend,
      totalCoins: initialSave.coins,
      bestDistance: initialSave.bestDistance,
      bestCheckpoints: initialSave.bestCheckpoints,
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
        if (snapshot.totalCoins !== saveRef.current.coins) {
          const next = { ...saveRef.current, coins: snapshot.totalCoins };
          saveRef.current = next;
          setSave(next);
          persistSave(next);
        }
      },
      onRunEnd: (summary) => {
        const cur = saveRef.current;
        const next: PersistentSave = {
          ...cur,
          bestDistance: Math.max(cur.bestDistance, summary.distance),
          bestCheckpoints: Math.max(cur.bestCheckpoints, summary.checkpoints),
          bestWipeoutImpact: Math.max(cur.bestWipeoutImpact, summary.peakWipeoutImpact),
        };
        saveRef.current = next;
        setSave(next);
        persistSave(next);
      },
    });
    worldRef.current = world;

    // Support ?autostart=1 to skip directly into playing
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      world.startNewRun();
    }

    return () => {
      world.dispose();
      sound.dispose();
      worldRef.current = null;
      soundRef.current = null;
    };
  }, []);

  // Global keyboard shortcuts (Enter/Space on Title, Escape/P Pause, M Mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (customizeOpen) {
        if (e.code === 'Escape') {
          setCustomizeOpen(false);
        }
        return;
      }

      const phase = hudRef.current.phase;
      if (phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
        worldRef.current?.startNewRun();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (phase === 'playing') {
          worldRef.current?.pauseGame();
        } else if (phase === 'paused') {
          worldRef.current?.resumeGame();
        }
        return;
      }

      if (e.code === 'KeyM') {
        handleToggleMute();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [customizeOpen]);

  const handleStart = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    setCustomizeOpen(false);
    worldRef.current?.startNewRun();
  };

  const handleToggleMute = () => {
    const cur = saveRef.current;
    const nextMuted = !cur.muted;
    const next = { ...cur, muted: nextMuted };
    saveRef.current = next;
    setSave(next);
    persistSave(next);
    soundRef.current?.setMuted(nextMuted);
  };

  const handleSelectSkin = (id: SkinId) => {
    const next = purchaseOrSelectSkin(saveRef.current, id);
    saveRef.current = next;
    setSave(next);
    persistSave(next);
    setHud((prev) => ({ ...prev, totalCoins: next.coins }));
    worldRef.current?.syncSaveTotals(next.coins, next.bestDistance, next.bestCheckpoints);
    worldRef.current?.setSkin(next.selectedSkin);
  };

  const handleSelectTrail = (id: TrailId) => {
    const next = purchaseOrSelectTrail(saveRef.current, id);
    saveRef.current = next;
    setSave(next);
    persistSave(next);
    setHud((prev) => ({ ...prev, totalCoins: next.coins }));
    worldRef.current?.syncSaveTotals(next.coins, next.bestDistance, next.bestCheckpoints);
    worldRef.current?.setTrail(next.selectedTrail);
  };

  const handleSelectFriend = (id: FriendId) => {
    const next = purchaseOrSelectFriend(saveRef.current, id);
    saveRef.current = next;
    setSave(next);
    persistSave(next);
    setHud((prev) => ({ ...prev, totalCoins: next.coins }));
    worldRef.current?.syncSaveTotals(next.coins, next.bestDistance, next.bestCheckpoints);
    worldRef.current?.setFriend(next.selectedFriend);
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        data-testid="game-canvas-container"
        className="fixed inset-0 w-full h-full"
      />

      {hud.phase === 'title' && (
        <TitleOverlay
          bestDistance={save.bestDistance}
          bestCheckpoints={save.bestCheckpoints}
          totalCoins={save.coins}
          muted={save.muted}
          onStart={handleStart}
          onOpenCustomize={() => setCustomizeOpen(true)}
          onToggleMute={handleToggleMute}
        />
      )}

      {hud.phase === 'playing' && (
        <GameHud
          hud={hud}
          muted={save.muted}
          onToggleMute={handleToggleMute}
          onPause={() => worldRef.current?.pauseGame()}
          onToggleLimp={() => worldRef.current?.toggleRagdollAction()}
          onToggleSlowMo={() => worldRef.current?.toggleSlowMoAction()}
          onToggleFirstPerson={() => worldRef.current?.toggleFirstPersonAction()}
          onToggleReplay={() => worldRef.current?.toggleReplayAction()}
        />
      )}

      {hud.phase === 'paused' && !customizeOpen && (
        <PauseModal
          hud={hud}
          onResume={() => worldRef.current?.resumeGame()}
          onRestart={handleStart}
          onCustomize={() => setCustomizeOpen(true)}
          onTitle={() => worldRef.current?.returnToTitle()}
        />
      )}

      {hud.phase === 'gameover' && !hud.isReplayActive && (
        <GameOverModal
          hud={hud}
          onRestart={handleStart}
          onWatchReplay={() => worldRef.current?.toggleReplayAction()}
          onTitle={() => worldRef.current?.returnToTitle()}
        />
      )}

      {hud.phase === 'gameover' && hud.isReplayActive && (
        <div className="fixed inset-x-0 bottom-6 z-20 flex justify-center pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-3 bg-rose-600 text-white px-5 py-2.5 rounded-xl border-2 border-slate-950 shadow-[0_4px_0_#0f172a]">
            <span className="font-display font-bold text-sm">
              WIPEOUT REPLAY CAM · {Math.round(hud.peakWipeoutImpact)} m/s
            </span>
            <button
              type="button"
              onClick={() => worldRef.current?.toggleReplayAction()}
              className="px-3 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {customizeOpen && (
        <CustomizeModal
          save={save}
          onSelectSkin={handleSelectSkin}
          onSelectTrail={handleSelectTrail}
          onSelectFriend={handleSelectFriend}
          onClose={() => setCustomizeOpen(false)}
        />
      )}
    </div>
  );
}
