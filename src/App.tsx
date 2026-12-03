import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { BattleCanvas } from './components/BattleCanvas';
import { BattleReportModal } from './components/BattleReportModal';
import { CommandCenter } from './components/CommandCenter';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TitleScreen } from './components/TitleScreen';
import { BOT_FORTRESSES, calculateDefensePower } from './data/gameData';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  ensureUserProfile,
  recordBattleCompletion,
  subscribeUserProfile,
} from './lib/firestoreService';
import { wsClient } from './lib/wsClient';
import {
  ActiveBattleConfig,
  BattleResultSummary,
  MatchRecord,
  ReplayEvent,
  UserProfile,
} from './types/game';

interface ActiveReplayState {
  config: ActiveBattleConfig;
  events: ReplayEvent[];
  durationSec: number;
}

function AppContent() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [activeBattle, setActiveBattle] = useState<ActiveBattleConfig | null>(null);
  const [battleReport, setBattleReport] = useState<BattleResultSummary | null>(null);
  const [activeReplay, setActiveReplay] = useState<ActiveReplayState | null>(null);
  const [persistError, setPersistError] = useState<string | null>(null);

  useEffect(() => {
    testConnection();
    getRedirectResult(auth).catch(() => {
      // Ignore empty redirect state
    });
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      if (user) {
        try {
          const initial = await ensureUserProfile({
            uid: user.uid,
            displayName: user.displayName,
            email: user.email,
            photoURL: user.photoURL,
          });
          setProfile(initial);
          unsubProfile = subscribeUserProfile(user.uid, (updated) => {
            setProfile(updated);
          });
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to load profile.');
        }
      } else {
        setProfile(null);
        setActiveBattle(null);
        setBattleReport(null);
        setActiveReplay(null);
      }
      setAuthReady(true);
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      if (Capacitor.isNativePlatform()) {
        await signInWithRedirect(auth, googleProvider);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(redirectErr instanceof Error ? redirectErr.message : 'Google sign-in failed.');
        }
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in cancelled.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleBattleComplete = async (summary: BattleResultSummary) => {
    if (!profile) return;
    setPersistError(null);
    const resolvedSummary: BattleResultSummary = {
      ...summary,
      attackerUid: summary.playerRole === 'attacker' ? profile.uid : summary.attackerUid,
      attackerName: summary.playerRole === 'attacker' ? profile.displayName : summary.attackerName,
      defenderUid: summary.playerRole === 'defender' ? profile.uid : summary.defenderUid,
      defenderName: summary.playerRole === 'defender' ? profile.displayName : summary.defenderName,
    };
    setBattleReport(resolvedSummary);
    try {
      await recordBattleCompletion(profile, resolvedSummary);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to save match history.';
      let msg = raw;
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.error) msg = parsed.error;
      } catch {
        // non-JSON error
      }
      setPersistError(`Could not save battle result: ${msg}`);
    }
  };

  const handleLaunchReplayFromRecord = (record: MatchRecord) => {
    const botMatch = BOT_FORTRESSES.find((b) => b.id === record.defenderUid);
    const mainBaseHp = botMatch
      ? botMatch.mainBaseHp
      : record.mode === 'bot'
        ? 2400
        : 2400 + Math.round(calculateDefensePower(record.defenderLayout) * 0.45);
    const isMutual =
      typeof record.isMutualAttack === 'boolean'
        ? record.isMutualAttack
        : record.mode === 'pvp_private' || (record.attackerLayout?.length || 0) > 0;
    const config: ActiveBattleConfig = {
      mode: record.mode,
      playerRole:
        profile && record.defenderUid === profile.uid ? 'defender' : 'attacker',
      opponentUid: record.defenderUid,
      opponentName: record.defenderName,
      defenderLayout: record.defenderLayout,
      attackerLayout: record.attackerLayout,
      mainBaseHp,
      attackerMainBaseHp: 2400 + Math.round(calculateDefensePower(record.attackerLayout || []) * 0.45),
      botPreset: botMatch,
      isMutualAttack: isMutual,
      replaySeed: record.replaySeed,
      rewardGold: record.goldEarned,
      rewardResources: record.resourcesEarned,
      attackerUnitLevels: profile?.unitLevels || { vanguard: 1 },
      defenderUnitLevels: { vanguard: 1, aegis: 1, spectre: 1, valkyrie: 1 },
    };
    setActiveReplay({
      config,
      events: record.events,
      durationSec: Math.max(10, record.timeElapsedSec),
    });
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#090D12] text-slate-300 flex items-center justify-center text-sm font-mono">
        Loading Command Link...
      </div>
    );
  }

  if (!authUser || !profile) {
    return (
      <TitleScreen
        onSignIn={handleSignIn}
        authLoading={authLoading}
        authError={authError}
      />
    );
  }

  if (activeReplay) {
    return (
      <BattleCanvas
        config={activeReplay.config}
        unlockedUnits={profile.unlockedUnits}
        isReplay
        replayEvents={activeReplay.events}
        replayDurationSec={activeReplay.durationSec}
        onExit={() => setActiveReplay(null)}
      />
    );
  }

  if (activeBattle) {
    return (
      <>
        <BattleCanvas
          config={activeBattle}
          unlockedUnits={profile.unlockedUnits}
          onComplete={handleBattleComplete}
          onExit={() => {
            setBattleReport(null);
            setActiveBattle(null);
          }}
        />
        {battleReport && (
          <BattleReportModal
            result={battleReport}
            onWatchReplay={() => {
              const savedBattle = activeBattle;
              const savedReport = battleReport;
              setBattleReport(null);
              setActiveBattle(null);
              setActiveReplay({
                config: savedBattle,
                events: savedReport.events,
                durationSec: Math.max(10, savedReport.timeElapsedSec),
              });
            }}
            onReturnToBase={() => {
              if (activeBattle.roomCode) {
                wsClient.send({ type: 'battle:leave', roomCode: activeBattle.roomCode });
              }
              setBattleReport(null);
              setActiveBattle(null);
            }}
          />
        )}
      </>
    );
  }

  return (
    <>
      {persistError && (
        <div className="bg-rose-950/90 border-b border-rose-500/40 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-rose-100">
          <span>{persistError}</span>
          <button
            onClick={() => setPersistError(null)}
            className="px-2 py-1 rounded bg-rose-900/70 hover:bg-rose-800 text-rose-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <CommandCenter
        profile={profile}
        onStartBattle={(cfg) => setActiveBattle(cfg)}
        onWatchReplay={handleLaunchReplayFromRecord}
        onSignOut={handleSignOut}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
