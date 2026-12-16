import React, { useState } from 'react';
import { X, Check, Lock, Bot, Shield, Zap, Heart, Flame, Sparkles } from 'lucide-react';
import { FRIENDS, SKINS, TRAILS } from '../game/progression';
import type { FriendId, PersistentSave, SkinId, TrailId } from '../game/types';

type WorkshopTab = 'skins' | 'trails' | 'friends';

interface CustomizeModalProps {
  save: PersistentSave;
  initialTab?: WorkshopTab;
  onSelectSkin: (id: SkinId) => void;
  onSelectTrail: (id: TrailId) => void;
  onSelectFriend: (id: FriendId) => void;
  onClose: () => void;
}

const FRIEND_ICONS: Record<FriendId, React.ComponentType<{ className?: string }>> = {
  buddy_bot: Bot,
  shield_bear: Shield,
  turbo_fox: Zap,
  heal_drone: Heart,
  bomber_pup: Flame,
  gravity_owl: Sparkles,
};

export const CustomizeModal: React.FC<CustomizeModalProps> = ({
  save,
  initialTab = 'skins',
  onSelectSkin,
  onSelectTrail,
  onSelectFriend,
  onClose,
}) => {
  const [tab, setTab] = useState<WorkshopTab>(initialTab);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-label="Toy-Box Workshop"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white text-slate-900 rounded-2xl border-4 border-slate-900 shadow-[0_10px_0_#0f172a] p-6">
        <div className="shrink-0 flex items-center justify-between gap-4 pb-4 border-b-2 border-slate-200">
          <div>
            <h2 className="font-display font-extrabold text-2xl text-slate-900">
              Toy-Box Workshop
            </h2>
            <p className="text-sm font-medium text-slate-600">
              Skins, trails &amp; defender friends ·{' '}
              <span data-testid="workshop-coins" className="font-mono-num font-bold text-amber-600">
                {save.coins} Coins
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Workshop"
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 border-2 border-slate-900 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented Category Tabs */}
        <div className="shrink-0 mt-4">
          <div
            role="tablist"
            aria-label="Workshop Categories"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border-2 border-slate-900"
          >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'skins'}
            onClick={() => setTab('skins')}
            className={`px-4 py-1.5 rounded-lg text-xs font-display font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'skins'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            Skins ({SKINS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'trails'}
            onClick={() => setTab('trails')}
            className={`px-4 py-1.5 rounded-lg text-xs font-display font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'trails'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            Trails ({TRAILS.length})
          </button>
          <button
            type="button"
            role="tab"
            data-testid="tab-friends"
            aria-selected={tab === 'friends'}
            onClick={() => setTab('friends')}
            className={`px-4 py-1.5 rounded-lg text-xs font-display font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'friends'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            Friends ({FRIENDS.length})
          </button>
          </div>
        </div>

        <div className="mt-4 flex-1 min-h-0 overflow-y-auto pr-1">
          {/* Character Skins */}
          {tab === 'skins' && (
            <section>
              <h3 className="font-display font-bold text-base text-slate-900 mb-3">
                Character Skins
              </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SKINS.map((skin) => {
                const unlocked = save.unlockedSkins.includes(skin.id);
                const selected = save.selectedSkin === skin.id;
                const canAfford = save.coins >= skin.cost;

                return (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => {
                      if (unlocked || canAfford) {
                        onSelectSkin(skin.id);
                      }
                    }}
                    disabled={!unlocked && !canAfford}
                    aria-disabled={!unlocked && !canAfford}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border-2 text-left transition-colors ${
                      !unlocked && !canAfford
                        ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                        : selected
                          ? 'bg-sky-50 border-slate-900 shadow-[0_3px_0_#0f172a] cursor-pointer'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-lg border-2 border-slate-900 shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: skin.swatchHex }}
                      >
                        <span
                          className="w-4 h-4 rounded-sm border border-slate-900"
                          style={{ backgroundColor: skin.accentHex }}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-slate-900 truncate">
                          {skin.name}
                        </div>
                        <div className="text-xs text-slate-600 truncate">{skin.subtitle}</div>
                      </div>
                    </div>

                    <div className="shrink-0 font-mono-num text-xs font-bold">
                      {selected ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="w-4 h-4" /> Equipped
                        </span>
                      ) : unlocked ? (
                        <span className="text-slate-700">Equip</span>
                      ) : canAfford ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-300 text-slate-950 border border-slate-900">
                          Buy · {skin.cost}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Lock className="w-3.5 h-3.5" /> {skin.cost} Coins
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Trail Effects */}
        {tab === 'trails' && (
          <section className="mt-5">
            <h3 className="font-display font-bold text-base text-slate-900 mb-3">
              Stunt Trail Effects
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {TRAILS.map((trail) => {
                const unlocked = save.unlockedTrails.includes(trail.id);
                const selected = save.selectedTrail === trail.id;
                const canAfford = save.coins >= trail.cost;

                return (
                  <button
                    key={trail.id}
                    type="button"
                    onClick={() => {
                      if (unlocked || canAfford) {
                        onSelectTrail(trail.id);
                      }
                    }}
                    disabled={!unlocked && !canAfford}
                    aria-disabled={!unlocked && !canAfford}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border-2 text-left transition-colors ${
                      !unlocked && !canAfford
                        ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                        : selected
                          ? 'bg-sky-50 border-slate-900 shadow-[0_3px_0_#0f172a] cursor-pointer'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-lg border-2 border-slate-900 shrink-0"
                        style={{ backgroundColor: trail.swatchHex }}
                      />
                      <div className="min-w-0">
                        <div className="font-display font-bold text-sm text-slate-900 truncate">
                          {trail.name}
                        </div>
                        <div className="text-xs text-slate-600 truncate">{trail.subtitle}</div>
                      </div>
                    </div>

                    <div className="shrink-0 font-mono-num text-xs font-bold">
                      {selected ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="w-4 h-4" /> Equipped
                        </span>
                      ) : unlocked ? (
                        <span className="text-slate-700">Equip</span>
                      ) : canAfford ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-300 text-slate-950 border border-slate-900">
                          Buy · {trail.cost}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Lock className="w-3.5 h-3.5" /> {trail.cost} Coins
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Friends List & Powers */}
        {tab === 'friends' && (
          <section className="mt-5" aria-label="Defender Friends List">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h3 className="font-display font-bold text-base text-slate-900">
                Defender Friends &amp; Powers
              </h3>
              <span className="text-xs font-medium text-slate-500">
                One active friend flies beside you in every run
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3">
              {FRIENDS.map((friend) => {
                const unlocked = save.unlockedFriends.includes(friend.id);
                const selected = save.selectedFriend === friend.id;
                const canAfford = save.coins >= friend.cost;
                const Icon = FRIEND_ICONS[friend.id];

                return (
                  <button
                    key={friend.id}
                    type="button"
                    data-testid={`friend-card-${friend.id}`}
                    onClick={() => {
                      if (unlocked || canAfford) {
                        onSelectFriend(friend.id);
                      }
                    }}
                    disabled={!unlocked && !canAfford}
                    aria-disabled={!unlocked && !canAfford}
                    className={`flex items-center justify-between gap-4 p-3.5 rounded-xl border-2 text-left transition-colors ${
                      !unlocked && !canAfford
                        ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                        : selected
                          ? 'bg-cyan-50 border-slate-900 shadow-[0_3px_0_#0f172a] cursor-pointer'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl border-2 border-slate-900 shrink-0 flex items-center justify-center text-white shadow-[0_2px_0_#0f172a]"
                        style={{ backgroundColor: friend.swatchHex }}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="font-display font-bold text-sm text-slate-900">
                            {friend.name}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-xs font-bold text-sky-700">
                            {friend.powerTitle}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                          {friend.powerDescription}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 font-mono-num text-xs font-bold">
                      {selected ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Check className="w-4 h-4" /> Equipped
                        </span>
                      ) : unlocked ? (
                        <span className="text-slate-700">Equip</span>
                      ) : canAfford ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-300 text-slate-950 border border-slate-900">
                          Buy · {friend.cost}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Lock className="w-3.5 h-3.5" /> {friend.cost} Coins
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
        </div>

        <div className="shrink-0 mt-4 pt-4 border-t-2 border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-display font-bold text-sm cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
