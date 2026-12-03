import React, { useEffect, useRef, useState } from 'react';
import {
  BOT_FORTRESSES,
  calculateDefensePower,
  DEFENSE_CATALOG,
  DEFENSE_SLOTS,
  getDefenseStatsAtLevel,
  getUnitStatsAtLevel,
  UNIT_CATALOG,
  UNIT_ORDER,
} from '../data/gameData';
import {
  buildDefenseStructure,
  claimDailyMission,
  createPrivateLobbyDoc,
  fetchLeaderboard,
  fetchMatchHistory,
  findCommanderByTagOrName,
  joinPrivateLobbyDoc,
  leavePrivateLobbyDoc,
  removeFriendship,
  repairDefenseStructure,
  respondFriendRequest,
  sendFriendRequest,
  subscribeFriendRequests,
  subscribeLobby,
  subscribeMatchHistory,
  unlockUnit,
  updateLobbyState,
  upgradeDefenseStructure,
  upgradeUnit,
} from '../lib/firestoreService';
import { wsClient } from '../lib/wsClient';
import {
  ActiveBattleConfig,
  BotFortressPreset,
  DefenseStructureType,
  FriendRequest,
  LeaderboardEntry,
  LobbyMember,
  MatchRecord,
  PrivateLobby,
  UnitTypeId,
  UserProfile,
} from '../types/game';
import { Capacitor } from '@capacitor/core';
import { AndroidExportModal } from './AndroidExportModal';
import { DefenseSchematicIcon, UnitPortrait } from './UnitVisual';
import { Check, Copy, Play, Shield, Smartphone, Swords, Trophy, UserPlus, Users, Wrench } from 'lucide-react';

type CommandTab = 'battle' | 'armory' | 'defense' | 'social';
type SocialSubTab = 'leaderboard' | 'friends' | 'history';

interface CommandCenterProps {
  profile: UserProfile;
  onStartBattle: (config: ActiveBattleConfig) => void;
  onWatchReplay: (record: MatchRecord) => void;
  onSignOut: () => void;
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CommandCenter: React.FC<CommandCenterProps> = ({
  profile,
  onStartBattle,
  onWatchReplay,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<CommandTab>('battle');
  const [socialTab, setSocialTab] = useState<SocialSubTab>('leaderboard');

  // Attack modal / mode selection state
  const [attackModalOpen, setAttackModalOpen] = useState(false);
  const [selectedBotId, setSelectedBotId] = useState<string>(BOT_FORTRESSES[0].id);
  const [isQueuingPvp, setIsQueuingPvp] = useState(false);

  // Defense Builder state
  const [selectedSlotId, setSelectedSlotId] = useState<string>(DEFENSE_SLOTS[0].slotId);

  // Social / Leaderboard / History / Lobby state
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LeaderboardEntry[]>([]);
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [searchingCommanders, setSearchingCommanders] = useState(false);
  const [activeLobbyCode, setActiveLobbyCode] = useState<string | null>(null);
  const [activeLobby, setActiveLobby] = useState<PrivateLobby | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [lobbyMembers, setLobbyMembers] = useState<LobbyMember[]>([]);
  const [lobbyPresenceCount, setLobbyPresenceCount] = useState(1);
  const [lobbyInvite, setLobbyInvite] = useState<{
    roomCode: string;
    hostUid: string;
    hostName: string;
  } | null>(null);
  const [copiedTag, setCopiedTag] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [androidModalOpen, setAndroidModalOpen] = useState(false);
  const isNativeAndroid = Capacitor.isNativePlatform();

  const onStartBattleRef = useRef(onStartBattle);
  useEffect(() => {
    onStartBattleRef.current = onStartBattle;
  }, [onStartBattle]);

  const activeLobbyCodeRef = useRef<string | null>(null);
  useEffect(() => {
    activeLobbyCodeRef.current = activeLobbyCode;
  }, [activeLobbyCode]);

  const showToast = (rawMsg: string) => {
    let msg = rawMsg;
    try {
      const parsed = JSON.parse(rawMsg);
      if (parsed?.error) {
        msg = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
      }
    } catch {
      // Plain text message
    }
    setFeedbackMsg(msg);
    setTimeout(() => {
      setFeedbackMsg((curr) => (curr === msg ? null : curr));
    }, 4500);
  };

  // Connect WebSocket for PvP & Lobbies
  useEffect(() => {
    wsClient.connect({
      uid: profile.uid,
      displayName: profile.displayName,
      defenses: profile.defenses,
      unitLevels: profile.unitLevels,
    });

    const unsub = wsClient.subscribe((msg) => {
      if (msg.type === 'pvp:matched') {
        setIsQueuingPvp(false);
        setAttackModalOpen(false);
        const defenses = Array.isArray(msg.defenderLayout)
          ? (msg.defenderLayout as UserProfile['defenses'])
          : [];
        const attackerDefenses = Array.isArray(msg.attackerLayout)
          ? (msg.attackerLayout as UserProfile['defenses'])
          : [];
        onStartBattleRef.current({
          mode: 'pvp_online',
          selfUid: profile.uid,
          playerRole: msg.playerRole === 'defender' ? 'defender' : 'attacker',
          opponentUid: String(msg.opponentUid || 'pvp_opponent'),
          opponentName: String(msg.opponentName || 'Online Commander'),
          defenderLayout: defenses,
          attackerLayout: attackerDefenses,
          mainBaseHp: 2500 + Math.round(calculateDefensePower(defenses) * 0.4),
          attackerMainBaseHp: 2500 + Math.round(calculateDefensePower(attackerDefenses) * 0.4),
          isMutualAttack: true,
          roomCode: String(msg.roomCode || ''),
          replaySeed: Number(msg.replaySeed || 424242),
          rewardGold: 260,
          rewardResources: 180,
          attackerUnitLevels: (msg.attackerUnitLevels as Record<string, number>) || { vanguard: 1 },
          defenderUnitLevels: (msg.defenderUnitLevels as Record<string, number>) || { vanguard: 1 },
        });
      }

      if (msg.type === 'lobby:state') {
        const msgCode = String(msg.roomCode || '').toUpperCase();
        if (!activeLobbyCodeRef.current || msgCode === activeLobbyCodeRef.current) {
          const members = Array.isArray(msg.members) ? (msg.members as LobbyMember[]) : [];
          setLobbyMembers(members);
          setLobbyPresenceCount(members.length);
        }
      }

      if (msg.type === 'lobby:presence') {
        const msgCode = String(msg.roomCode || '').toUpperCase();
        if (!activeLobbyCodeRef.current || msgCode === activeLobbyCodeRef.current) {
          setLobbyPresenceCount(Number(msg.count || 1));
        }
      }

      if (msg.type === 'lobby:invited') {
        const roomCode = String(msg.roomCode || '').toUpperCase();
        const hostName = String(msg.hostName || 'Commander');
        const hostUid = String(msg.hostUid || '');
        if (roomCode && hostUid !== profile.uid) {
          setLobbyInvite({ roomCode, hostUid, hostName });
          showToast(`${hostName} invited you to Private Lobby ${roomCode}.`);
        }
      }

      if (msg.type === 'lobby:invite_ack') {
        showToast(
          msg.delivered
            ? 'Private lobby invite delivered to friend!'
            : 'Friend is offline right now — share the lobby code with them.'
        );
      }

      if (msg.type === 'lobby:error') {
        showToast(String(msg.message || 'Lobby error occurred.'));
      }

      if (msg.type === 'lobby:started') {
        const defenses = Array.isArray(msg.defenderLayout)
          ? (msg.defenderLayout as UserProfile['defenses'])
          : [];
        const attackerDefenses = Array.isArray(msg.attackerLayout)
          ? (msg.attackerLayout as UserProfile['defenses'])
          : [];
        setAttackModalOpen(false);
        onStartBattleRef.current({
          mode: 'pvp_private',
          selfUid: profile.uid,
          playerRole: msg.playerRole === 'defender' ? 'defender' : 'attacker',
          opponentUid: String(msg.opponentUid || 'friend'),
          opponentName: String(msg.opponentName || 'Friend Commander'),
          defenderLayout: defenses,
          attackerLayout: attackerDefenses,
          mainBaseHp: 2500 + Math.round(calculateDefensePower(defenses) * 0.4),
          attackerMainBaseHp: 2500 + Math.round(calculateDefensePower(attackerDefenses) * 0.4),
          isMutualAttack: true,
          roomCode: String(msg.roomCode || ''),
          replaySeed: Number(msg.replaySeed || 424242),
          rewardGold: 200,
          rewardResources: 140,
          attackerUnitLevels: (msg.attackerUnitLevels as Record<string, number>) || { vanguard: 1 },
          defenderUnitLevels: (msg.defenderUnitLevels as Record<string, number>) || { vanguard: 1 },
        });
      }
    });

    return () => unsub();
  }, [profile.uid, profile.displayName, profile.defenses, profile.unitLevels]);

  // Subscribe to Friend Requests
  useEffect(() => {
    return subscribeFriendRequests(profile.uid, setFriendRequests);
  }, [profile.uid]);

  // Subscribe to Live Match History
  useEffect(() => {
    return subscribeMatchHistory(profile.uid, setMatches, (err) => {
      showToast(err.message || 'Failed to sync match history.');
    });
  }, [profile.uid]);

  // Subscribe to Active Private Lobby
  useEffect(() => {
    if (!activeLobbyCode) {
      setActiveLobby(null);
      return;
    }
    return subscribeLobby(activeLobbyCode, setActiveLobby);
  }, [activeLobbyCode]);

  // Load Leaderboard & Match History when opening Social or Battle tab
  const refreshSocialData = async () => {
    const [lbRes, mhRes] = await Promise.allSettled([
      fetchLeaderboard(),
      fetchMatchHistory(profile.uid),
    ]);
    if (lbRes.status === 'fulfilled') {
      setLeaderboard(lbRes.value);
    }
    if (mhRes.status === 'fulfilled') {
      setMatches(mhRes.value);
    }
    if (lbRes.status === 'rejected' || mhRes.status === 'rejected') {
      const reason =
        lbRes.status === 'rejected'
          ? lbRes.reason
          : mhRes.status === 'rejected'
            ? mhRes.reason
            : null;
      const raw = reason instanceof Error ? reason.message : 'Failed to load social data.';
      let msg = raw;
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.error) msg = parsed.error;
      } catch {
        // non-JSON message
      }
      showToast(msg);
    }
  };

  useEffect(() => {
    refreshSocialData();
  }, [profile.uid, profile.wins, profile.losses]);

  const launchBotBattle = (preset: BotFortressPreset) => {
    setAttackModalOpen(false);
    onStartBattle({
      mode: 'bot',
      playerRole: 'attacker',
      opponentUid: preset.id,
      opponentName: preset.name,
      defenderLayout: preset.defenses,
      mainBaseHp: preset.mainBaseHp,
      botPreset: preset,
      replaySeed: Math.floor(Math.random() * 900000) + 100000,
      rewardGold: preset.rewardGold,
      rewardResources: preset.rewardResources,
      attackerUnitLevels: profile.unitLevels,
      defenderUnitLevels: { vanguard: 1, aegis: 1, spectre: 1, valkyrie: 1 },
    });
  };

  const launchAsyncPlayerRaid = (target: LeaderboardEntry) => {
    if (target.uid === profile.uid) {
      showToast('Select another commander fortress to raid.');
      return;
    }
    setAttackModalOpen(false);
    setIsQueuingPvp(false);
    wsClient.send({ type: 'pvp:cancel' });
    const defenses = target.defenses && target.defenses.length > 0
      ? target.defenses
      : BOT_FORTRESSES[0].defenses;
    onStartBattle({
      mode: 'pvp_online',
      playerRole: 'attacker',
      opponentUid: target.uid,
      opponentName: target.displayName,
      defenderLayout: defenses,
      mainBaseHp: 2400 + Math.round(target.defensePower * 0.45),
      replaySeed: Math.floor(Math.random() * 900000) + 100000,
      rewardGold: 260,
      rewardResources: 180,
      attackerUnitLevels: profile.unitLevels,
      defenderUnitLevels: { vanguard: 2, aegis: 2, spectre: 2, valkyrie: 1 },
      isAsyncRaid: true,
    });
  };

  const handleToggleQueuePvp = () => {
    if (isQueuingPvp) {
      wsClient.send({ type: 'pvp:cancel' });
      setIsQueuingPvp(false);
    } else {
      wsClient.send({
        type: 'pvp:queue',
        defenses: profile.defenses,
        unitLevels: profile.unitLevels,
      });
      setIsQueuingPvp(true);
    }
  };

  const handleCreatePrivateLobby = async (inviteFriend?: { uid: string; name: string }) => {
    try {
      setBusyAction(true);
      if (activeLobbyCode && inviteFriend) {
        wsClient.send({
          type: 'lobby:invite',
          roomCode: activeLobbyCode,
          toUid: inviteFriend.uid,
          fromName: profile.displayName,
        });
        setActiveTab('social');
        setSocialTab('friends');
        return;
      }

      const code = await createPrivateLobbyDoc(profile, 'attacker');
      setActiveLobbyCode(code);
      setLobbyMembers([{ uid: profile.uid, displayName: profile.displayName, side: 'attacker' }]);
      setLobbyPresenceCount(1);
      wsClient.send({
        type: 'lobby:join',
        roomCode: code,
        uid: profile.uid,
        displayName: profile.displayName,
        preferredSide: 'attacker',
        defenses: profile.defenses,
        unitLevels: profile.unitLevels,
      });
      if (inviteFriend) {
        wsClient.send({
          type: 'lobby:invite',
          roomCode: code,
          toUid: inviteFriend.uid,
          fromName: profile.displayName,
        });
      }
      setActiveTab('social');
      setSocialTab('friends');
      setAttackModalOpen(false);
      showToast(
        inviteFriend
          ? `Lobby ${code} ready — inviting ${inviteFriend.name}.`
          : `Private Lobby ${code} created (up to 8 commanders).`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create lobby.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinPrivateLobby = async (codeToJoin?: string) => {
    const code = (codeToJoin || joinCodeInput).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    try {
      setBusyAction(true);
      await joinPrivateLobbyDoc(code, profile);
      setActiveLobbyCode(code);
      setLobbyInvite((curr) => (curr?.roomCode === code ? null : curr));
      wsClient.send({
        type: 'lobby:join',
        roomCode: code,
        uid: profile.uid,
        displayName: profile.displayName,
        defenses: profile.defenses,
        unitLevels: profile.unitLevels,
      });
      setJoinCodeInput('');
      setActiveTab('social');
      setSocialTab('friends');
      showToast(`Joined Lobby ${code}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not join lobby.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSwitchLobbyTeam = async (side: 'attacker' | 'defender') => {
    if (!activeLobby) return;
    setLobbyMembers((prev) =>
      prev.map((m) => (m.uid === profile.uid ? { ...m, side } : m))
    );
    wsClient.send({
      type: 'lobby:team',
      roomCode: activeLobby.code,
      uid: profile.uid,
      side,
    });
    if (activeLobby.hostUid === profile.uid && activeLobby.hostRole !== side) {
      try {
        await updateLobbyState(activeLobby.code, { hostRole: side });
      } catch {
        // WS room state stays authoritative
      }
    }
  };

  const handleLeavePrivateLobby = async () => {
    if (!activeLobbyCode) return;
    const code = activeLobbyCode;
    wsClient.send({ type: 'lobby:leave', roomCode: code });
    setActiveLobbyCode(null);
    setLobbyMembers([]);
    setLobbyPresenceCount(1);
    await leavePrivateLobbyDoc(code, profile.uid);
  };

  const handleStartPrivateLobbyMatch = async () => {
    if (!activeLobby) return;
    const blueCount = lobbyMembers.filter((m) => m.side === 'attacker').length;
    const redCount = lobbyMembers.filter((m) => m.side === 'defender').length;
    if (blueCount === 0 || redCount === 0) {
      showToast('Need at least 1 commander on Blue Team and 1 on Red Team to start.');
      return;
    }
    try {
      await updateLobbyState(activeLobby.code, { status: 'in_progress' });
      wsClient.send({
        type: 'lobby:start',
        roomCode: activeLobby.code,
        hostRole: activeLobby.hostRole,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to start lobby match.');
    }
  };

  const handleSearchCommanders = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchPerformed(false);
      setSearchResults([]);
      return;
    }
    try {
      setSearchingCommanders(true);
      const results = await findCommanderByTagOrName(trimmed);
      setSearchResults(results.filter((r) => r.uid !== profile.uid));
      setSearchPerformed(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearchingCommanders(false);
    }
  };

  const handleAddFriend = async (target: LeaderboardEntry) => {
    try {
      const outcome = await sendFriendRequest(profile, target);
      if (outcome === 'accepted') {
        showToast(`You are now friends with ${target.displayName}!`);
      } else {
        showToast(`Friend request sent to ${target.displayName}.`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send friend request.');
    }
  };

  const acceptedFriends = friendRequests.filter((r) => r.status === 'accepted');
  const incomingRequests = friendRequests.filter(
    (r) => r.status === 'pending' && r.toUid === profile.uid
  );
  const outgoingRequests = friendRequests.filter(
    (r) => r.status === 'pending' && r.fromUid === profile.uid
  );

  const getRelationStatus = (
    targetUid: string
  ): { status: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none'; request?: FriendRequest } => {
    if (targetUid === profile.uid) return { status: 'self' };
    const accepted = acceptedFriends.find(
      (r) => r.fromUid === targetUid || r.toUid === targetUid
    );
    if (accepted) return { status: 'friends', request: accepted };
    const outgoing = outgoingRequests.find((r) => r.toUid === targetUid);
    if (outgoing) return { status: 'outgoing', request: outgoing };
    const incoming = incomingRequests.find((r) => r.fromUid === targetUid);
    if (incoming) return { status: 'incoming', request: incoming };
    return { status: 'none' };
  };

  const discoverableCommanders = leaderboard.filter((entry) => {
    if (entry.uid === profile.uid) return false;
    return !acceptedFriends.some((fr) => fr.fromUid === entry.uid || fr.toUid === entry.uid);
  });

  const selectedSlot =
    DEFENSE_SLOTS.find((s) => s.slotId === selectedSlotId) || DEFENSE_SLOTS[0];
  const existingDefense = profile.defenses.find((d) => d.slotId === selectedSlot.slotId);
  const defensePower = calculateDefensePower(profile.defenses);

  return (
    <div className="min-h-screen bg-[#090D12] text-slate-100 flex flex-col">
      {/* Top Bar Contract: Zone 1 (Wordmark) — Zone 2 (4 Single-line Links) — Zone 3 (Primary Sign Out) */}
      <header className="border-b border-slate-800/80 bg-[#0C1118] px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
        <span className="font-display text-2xl font-bold tracking-wide text-slate-100 whitespace-nowrap shrink-0">
          AEGIS SIEGE
        </span>

        <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
          {(
            [
              { id: 'battle', label: 'Battle' },
              { id: 'armory', label: 'Armory' },
              { id: 'defense', label: 'Base Defense' },
              { id: 'social', label: 'Ranks & Friends' },
            ] as { id: CommandTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'border-amber-400 text-slate-50'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="shrink-0 flex items-center gap-2.5">
          {!isNativeAndroid && (
            <button
              onClick={() => setAndroidModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Android APK</span>
            </button>
          )}
          <button
            onClick={onSignOut}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Commander Economy Sub-Bar (Clean unboxed metadata, zero pills) */}
      <div className="border-b border-slate-800/60 bg-[#0A0F16] px-6 lg:px-10 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-300">
          <span className="font-semibold text-slate-100">{profile.displayName}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(profile.commanderTag);
              setCopiedTag(true);
              setTimeout(() => setCopiedTag(false), 1800);
            }}
            className="inline-flex items-center gap-1.5 font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
            title="Copy Commander Tag"
          >
            <span>{profile.commanderTag}</span>
            {copiedTag ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="font-mono tabular-nums text-slate-400">
            Rating {profile.rating} ({profile.wins}W / {profile.losses}L)
          </span>
        </div>

        <div className="flex items-center gap-6 text-sm font-mono tabular-nums">
          <div>
            <span className="text-slate-400 mr-2">Gold</span>
            <strong className="text-amber-400">{profile.gold}</strong>
          </div>
          <div>
            <span className="text-slate-400 mr-2">Resources</span>
            <strong className="text-sky-400">{profile.resources}</strong>
          </div>
          <div>
            <span className="text-slate-400 mr-2">Base Power</span>
            <strong className="text-emerald-400">{defensePower}</strong>
          </div>
        </div>
      </div>

      {feedbackMsg && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-6 lg:px-10 py-2.5 text-sm text-amber-200">
          {feedbackMsg}
        </div>
      )}

      {lobbyInvite && lobbyInvite.roomCode !== activeLobbyCode && (
        <div className="bg-sky-950/90 border-b border-sky-500/40 px-6 lg:px-10 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="text-sky-100">
            <strong className="text-sky-300">{lobbyInvite.hostName}</strong> invited you to Private
            Lobby <span className="font-mono font-bold text-amber-300">{lobbyInvite.roomCode}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleJoinPrivateLobby(lobbyInvite.roomCode)}
              className="px-3.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Join Lobby
            </button>
            <button
              onClick={() => setLobbyInvite(null)}
              className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 lg:px-10 py-8">
        {activeTab === 'battle' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Primary Attack Launch Zone */}
            <section className="lg:col-span-7 bg-[#111720] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 max-w-lg">
                  <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-50">
                    Deploy Siege Operation
                  </h1>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Launch an assault across fixed river bridges, mountain chokepoints, and destructible barricades. Destroy the enemy Command Citadel within 10:00 to win Gold and Resources.
                  </p>
                </div>
                <button
                  onClick={() => setAttackModalOpen(true)}
                  className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-base transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Swords className="w-5 h-5" />
                  <span>Attack</span>
                </button>
              </div>

              <div className="border-t border-slate-800 pt-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
                {BOT_FORTRESSES.map((preset) => (
                  <div
                    key={preset.id}
                    className="bg-[#0B1017] border border-slate-800/90 rounded-lg p-4 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="text-xs font-mono text-slate-400">
                        {preset.difficulty} Bot Base
                      </div>
                      <h3 className="mt-1 font-display text-xl font-bold text-slate-100">
                        {preset.name}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                        {preset.description}
                      </p>
                    </div>
                    <div className="space-y-3">
                      <div className="text-xs font-mono tabular-nums text-slate-300">
                        <span className="text-amber-400">+{preset.rewardGold} Gold</span>
                        <span className="mx-1.5 text-slate-600">·</span>
                        <span className="text-sky-400">+{preset.rewardResources} Res</span>
                      </div>
                      <button
                        onClick={() => launchBotBattle(preset)}
                        className="w-full py-2 px-3 rounded-md bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Assault {preset.name}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Daily Missions Panel */}
            <section className="lg:col-span-5 bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-100">
                  Daily Missions
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Complete objectives to earn extra Gold and Base Resources.
                </p>
              </div>

              <div className="divide-y divide-slate-800/80">
                {profile.dailyMissions.map((mission) => {
                  const pct = Math.min(100, Math.round((mission.progress / mission.target) * 100));
                  const complete = mission.progress >= mission.target;
                  return (
                    <div key={mission.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-medium text-slate-100">
                          {mission.title}
                        </span>
                        <span className="text-xs font-mono text-slate-400 tabular-nums">
                          {mission.progress} / {mission.target}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500 transition-[width] duration-200"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono tabular-nums text-slate-400">
                          Reward: {mission.rewardGold} Gold · {mission.rewardResources} Res
                        </span>
                        {mission.claimed ? (
                          <span className="text-emerald-400 font-medium">Claimed</span>
                        ) : (
                          <button
                            disabled={!complete}
                            onClick={() => claimDailyMission(profile, mission.id)}
                            className={`px-3 py-1 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                              complete
                                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            Claim
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'armory' && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-bold text-slate-50">
                  Squad Armory
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Unlock and upgrade sci-fi assault units using Gold earned from battles and daily missions.
                </p>
              </div>
              <div className="text-sm font-mono text-amber-400 tabular-nums">
                Available Gold: {profile.gold}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {UNIT_ORDER.map((unitId) => {
                const cfg = UNIT_CATALOG[unitId];
                const unlocked = profile.unlockedUnits.includes(unitId);
                const level = profile.unitLevels[unitId] || 1;
                const stats = getUnitStatsAtLevel(unitId, level);
                const canUnlock = profile.gold >= cfg.unlockGold;
                const canUpgrade = unlocked && level < 10 && profile.gold >= stats.upgradeCostGold;

                return (
                  <div
                    key={unitId}
                    className="bg-[#111720] border border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex gap-4 p-5">
                        <div className="w-24 h-24 rounded-lg overflow-hidden border border-slate-700/80 shrink-0 bg-[#0B1017]">
                          <UnitPortrait unitId={unitId} className="w-full h-full" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-mono text-slate-400">
                            {cfg.role} · {cfg.energyCost} Energy
                          </div>
                          <h3 className="mt-0.5 font-display text-2xl font-bold text-slate-100 truncate">
                            {cfg.name}
                          </h3>
                          <div className="mt-1 text-xs font-mono text-amber-400 tabular-nums">
                            {unlocked ? `Level ${level} / 10` : `Locked (${cfg.unlockGold} Gold)`}
                          </div>
                        </div>
                      </div>

                      <div className="px-5 pb-4 space-y-3 text-xs">
                        <div className="grid grid-cols-4 gap-2 bg-[#0B1017] border border-slate-800/80 rounded-lg p-2.5 font-mono tabular-nums text-center">
                          <div>
                            <div className="text-slate-500">HP</div>
                            <div className="text-slate-100 font-semibold">{stats.hp}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">DMG</div>
                            <div className="text-slate-100 font-semibold">{stats.damage}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">SPD</div>
                            <div className="text-slate-100 font-semibold">{cfg.speed}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">RNG</div>
                            <div className="text-slate-100 font-semibold">{cfg.range}</div>
                          </div>
                        </div>
                        <div className="space-y-1 text-slate-300 leading-relaxed">
                          <div>
                            <span className="text-sky-400 font-medium">
                              Ability — {cfg.ability.name} ({cfg.ability.cooldownSec}s):
                            </span>{' '}
                            {cfg.ability.summary}
                          </div>
                          <div>
                            <span className="text-emerald-400 font-medium">Strength:</span>{' '}
                            {cfg.strengths}
                          </div>
                          <div>
                            <span className="text-rose-400 font-medium">Weakness:</span>{' '}
                            {cfg.weaknesses}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-slate-800/80 bg-[#0D121A]">
                      {!unlocked ? (
                        <button
                          disabled={!canUnlock}
                          onClick={async () => {
                            try {
                              await unlockUnit(profile, unitId);
                              showToast(`${cfg.name} unlocked!`);
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : 'Unlock failed');
                            }
                          }}
                          className={`w-full py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            canUnlock
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          Unlock for {cfg.unlockGold} Gold
                        </button>
                      ) : level >= 10 ? (
                        <div className="text-center text-xs font-mono text-emerald-400 py-1.5">
                          Maximum Level Reached
                        </div>
                      ) : (
                        <button
                          disabled={!canUpgrade}
                          onClick={async () => {
                            try {
                              await upgradeUnit(profile, unitId);
                              showToast(`${cfg.name} upgraded to Level ${level + 1}`);
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : 'Upgrade failed');
                            }
                          }}
                          className={`w-full py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            canUpgrade
                              ? 'bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-100 cursor-pointer'
                              : 'bg-slate-900 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          Upgrade to Lv.{level + 1} ({stats.upgradeCostGold} Gold)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === 'defense' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Tactical Defense Grid Schematic */}
            <div className="lg:col-span-7 bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-3xl font-bold text-slate-50">
                    Citadel Defense Grid
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Select any hardpoint to build, upgrade, or repair defensive turrets and barricades.
                  </p>
                </div>
                <div className="text-sm font-mono text-sky-400 tabular-nums">
                  {profile.resources} Resources
                </div>
              </div>

              {/* Interactive Fixed-Terrain Defense Half Map */}
              <div className="relative w-full aspect-[16/10] bg-[#0B1017] border border-slate-800 rounded-lg overflow-hidden p-4">
                {/* River indicator on left edge */}
                <div className="absolute left-0 top-0 bottom-0 w-10 bg-[#0A2740] border-r border-sky-900/60 flex items-center justify-center">
                  <span className="text-[10px] font-mono text-sky-300/70 -rotate-90 whitespace-nowrap">
                    RIVER BRIDGES
                  </span>
                </div>

                {/* Main Citadel Indicator on right */}
                <div className="absolute right-4 top-1/2 -translate-y-1/2 w-16 h-16 rounded-lg bg-[#26141B] border-2 border-rose-500/80 flex flex-col items-center justify-center text-center">
                  <Shield className="w-5 h-5 text-rose-400" />
                  <span className="text-[10px] font-mono text-rose-200 mt-0.5">CITADEL</span>
                </div>

                {/* 6 Interactive Defense Hardpoints */}
                {DEFENSE_SLOTS.map((slot) => {
                  const placed = profile.defenses.find((d) => d.slotId === slot.slotId);
                  const isSelected = slot.slotId === selectedSlotId;
                  // Normalize coordinates from defender half (620..1150) to % inside container
                  const leftPct = ((slot.x - 600) / 560) * 78 + 10;
                  const topPct = (slot.y / 680) * 84 + 8;
                  const hpPct = placed ? Math.round((placed.hp / placed.maxHp) * 100) : 0;

                  return (
                    <button
                      key={slot.slotId}
                      onClick={() => setSelectedSlotId(slot.slotId)}
                      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 p-2 rounded-lg border transition-colors cursor-pointer flex flex-col items-center gap-1 min-w-[76px] ${
                        isSelected
                          ? 'bg-slate-800 border-amber-400 z-10'
                          : 'bg-[#121A24] border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {placed ? (
                        <>
                          <DefenseSchematicIcon type={placed.type} className="w-7 h-7" />
                          <span className="text-[10px] font-mono text-slate-200 whitespace-nowrap">
                            Lv.{placed.level} · {hpPct}%
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="w-7 h-7 rounded border border-dashed border-slate-600 flex items-center justify-center text-slate-500 text-sm">
                            +
                          </div>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap">
                            Empty Slot
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Hardpoint Inspector */}
            <div className="lg:col-span-5 bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-5">
              <div>
                <div className="text-xs font-mono text-slate-400 capitalize">
                  {selectedSlot.lane} Lane Hardpoint
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-100 mt-0.5">
                  {selectedSlot.label}
                </h2>
              </div>

              {existingDefense ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-4 bg-[#0B1017] border border-slate-800 rounded-lg p-4">
                    <DefenseSchematicIcon type={existingDefense.type} className="w-12 h-12 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-100">
                        {DEFENSE_CATALOG[existingDefense.type].name}
                      </div>
                      <div className="text-xs font-mono text-amber-400 tabular-nums mt-0.5">
                        Level {existingDefense.level} / 5 · HP {existingDefense.hp} /{' '}
                        {existingDefense.maxHp}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {DEFENSE_CATALOG[existingDefense.type].description}
                  </p>

                  {(() => {
                    const stats = getDefenseStatsAtLevel(
                      existingDefense.type,
                      existingDefense.level
                    );
                    const needsRepair = existingDefense.hp < existingDefense.maxHp;
                    const repairCost = Math.max(
                      15,
                      Math.round(
                        ((existingDefense.maxHp - existingDefense.hp) / existingDefense.maxHp) *
                          DEFENSE_CATALOG[existingDefense.type].buildCostResources *
                          0.6
                      )
                    );

                    return (
                      <div className="space-y-3 pt-2">
                        <div className="grid grid-cols-2 gap-3 bg-[#0B1017] border border-slate-800 rounded-lg p-3 text-xs font-mono tabular-nums">
                          <div>
                            <div className="text-slate-500">Damage</div>
                            <div className="text-slate-100 font-semibold">{stats.damage}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Max Armor</div>
                            <div className="text-slate-100 font-semibold">{stats.maxHp}</div>
                          </div>
                        </div>

                        {needsRepair && (
                          <button
                            disabled={profile.resources < repairCost}
                            onClick={async () => {
                              try {
                                await repairDefenseStructure(profile, selectedSlot.slotId);
                                showToast('Structure repaired to 100% integrity.');
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Repair failed');
                              }
                            }}
                            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Wrench className="w-4 h-4" />
                            <span>Repair Structure ({repairCost} Resources)</span>
                          </button>
                        )}

                        {existingDefense.level < 5 ? (
                          <button
                            disabled={profile.resources < stats.upgradeCostResources}
                            onClick={async () => {
                              try {
                                await upgradeDefenseStructure(profile, selectedSlot.slotId);
                                showToast('Defensive structure upgraded.');
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Upgrade failed');
                              }
                            }}
                            className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Upgrade to Lv.{existingDefense.level + 1} ({stats.upgradeCostResources}{' '}
                            Resources)
                          </button>
                        ) : (
                          <div className="text-center text-xs font-mono text-emerald-400 py-2">
                            Maximum Defense Level
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400">
                    Choose a defensive structure to construct on this hardpoint:
                  </p>
                  {selectedSlot.allowedTypes.map((type: DefenseStructureType) => {
                    const cfg = DEFENSE_CATALOG[type];
                    const canAfford = profile.resources >= cfg.buildCostResources;
                    return (
                      <div
                        key={type}
                        className="bg-[#0B1017] border border-slate-800 rounded-lg p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <DefenseSchematicIcon type={type} className="w-9 h-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-100">{cfg.name}</div>
                            <div className="text-xs text-slate-400 line-clamp-2">
                              {cfg.description}
                            </div>
                          </div>
                        </div>
                        <button
                          disabled={!canAfford}
                          onClick={async () => {
                            try {
                              await buildDefenseStructure(profile, selectedSlot.slotId, type);
                              showToast(`${cfg.name} constructed.`);
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : 'Build failed');
                            }
                          }}
                          className="px-3 py-2 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Build ({cfg.buildCostResources})
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'social' && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-1 p-1 bg-[#111720] border border-slate-800 rounded-lg">
                {(
                  [
                    { id: 'leaderboard', label: 'Leaderboard' },
                    { id: 'friends', label: 'Friends & Private Lobbies' },
                    { id: 'history', label: 'Match History & Replays' },
                  ] as { id: SocialSubTab; label: string }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    onClick={() => {
                      setSocialTab(sub.id);
                      refreshSocialData();
                    }}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      socialTab === sub.id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              <button
                onClick={refreshSocialData}
                className="px-3 py-1.5 rounded-lg border border-slate-800 hover:border-slate-700 text-xs text-slate-300 cursor-pointer whitespace-nowrap"
              >
                Refresh Data
              </button>
            </div>

            {socialTab === 'leaderboard' && (
              <div className="bg-[#111720] border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-800 flex items-center gap-2.5">
                  <Trophy className="w-5 h-5 text-amber-400" />
                  <h2 className="font-display text-2xl font-bold text-slate-100">
                    Global Siege Rankings
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#0B1017] text-xs font-mono text-slate-400">
                      <tr>
                        <th className="py-3 px-5">Rank</th>
                        <th className="py-3 px-5">Commander</th>
                        <th className="py-3 px-5">Rating</th>
                        <th className="py-3 px-5">Record</th>
                        <th className="py-3 px-5">Base Power</th>
                        <th className="py-3 px-5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {leaderboard.map((entry, idx) => (
                        <tr key={entry.uid} className="hover:bg-slate-900/40">
                          <td className="py-3 px-5 font-mono tabular-nums text-slate-300">
                            #{idx + 1}
                          </td>
                          <td className="py-3 px-5">
                            <div className="font-medium text-slate-100">{entry.displayName}</div>
                            <div className="text-xs font-mono text-slate-500">
                              {entry.commanderTag}
                            </div>
                          </td>
                          <td className="py-3 px-5 font-mono tabular-nums text-amber-400 font-semibold">
                            {entry.rating}
                          </td>
                          <td className="py-3 px-5 font-mono tabular-nums text-slate-300">
                            {entry.wins}W / {entry.losses}L
                          </td>
                          <td className="py-3 px-5 font-mono tabular-nums text-sky-400">
                            {entry.defensePower}
                          </td>
                          <td className="py-3 px-5 text-right">
                            {entry.uid !== profile.uid ? (
                              <div className="inline-flex items-center gap-2">
                                {(() => {
                                  const rel = getRelationStatus(entry.uid);
                                  if (rel.status === 'friends') {
                                    return (
                                      <span className="text-xs font-mono text-emerald-400 px-2">
                                        Friends
                                      </span>
                                    );
                                  }
                                  if (rel.status === 'outgoing') {
                                    return (
                                      <span className="text-xs font-mono text-amber-300 px-2">
                                        Pending
                                      </span>
                                    );
                                  }
                                  if (rel.status === 'incoming' && rel.request) {
                                    return (
                                      <button
                                        onClick={async () => {
                                          try {
                                            await respondFriendRequest(rel.request!.id, 'accepted');
                                            showToast(`Accepted friend request from ${entry.displayName}.`);
                                          } catch (err) {
                                            showToast(err instanceof Error ? err.message : 'Accept failed');
                                          }
                                        }}
                                        className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                                      >
                                        Accept
                                      </button>
                                    );
                                  }
                                  return (
                                    <button
                                      onClick={() => handleAddFriend(entry)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-600/80 hover:bg-sky-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" />
                                      <span>Add Friend</span>
                                    </button>
                                  );
                                })()}
                                <button
                                  onClick={() => launchAsyncPlayerRaid(entry)}
                                  className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Raid Base
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500">You</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {leaderboard.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                            No ranked commanders recorded yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {socialTab === 'friends' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Friends Search & List */}
                <div className="lg:col-span-7 bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-5">
                  <div className="flex items-center gap-2.5">
                    <Users className="w-5 h-5 text-sky-400" />
                    <h2 className="font-display text-2xl font-bold text-slate-100">
                      Friends & Command Roster
                    </h2>
                  </div>

                  <form onSubmit={handleSearchCommanders} className="flex gap-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (!e.target.value.trim()) {
                          setSearchPerformed(false);
                          setSearchResults([]);
                        }
                      }}
                      placeholder="Search by Commander Tag (e.g. ALEX#1A2B) or Name..."
                      className="flex-1 bg-[#0B1017] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      disabled={searchingCommanders}
                      className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-xs font-semibold text-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      {searchingCommanders ? 'Searching...' : 'Search'}
                    </button>
                  </form>

                  {searchPerformed && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <div className="text-xs font-mono text-slate-400">
                        Search Results ({searchResults.length})
                      </div>
                      {searchResults.length > 0 ? (
                        searchResults.map((res) => {
                          const rel = getRelationStatus(res.uid);
                          return (
                            <div
                              key={res.uid}
                              className="flex items-center justify-between bg-[#0B1017] border border-slate-800 rounded-lg px-3.5 py-2.5"
                            >
                              <div>
                                <div className="text-sm font-medium text-slate-100">
                                  {res.displayName}
                                </div>
                                <div className="text-xs font-mono text-slate-500">
                                  {res.commanderTag} · Rating {res.rating}
                                </div>
                              </div>
                              {rel.status === 'friends' ? (
                                <span className="text-xs font-mono text-emerald-400 px-2">
                                  Already Friends
                                </span>
                              ) : rel.status === 'outgoing' ? (
                                <span className="text-xs font-mono text-amber-300 px-2">
                                  Request Pending
                                </span>
                              ) : rel.status === 'incoming' && rel.request ? (
                                <button
                                  onClick={async () => {
                                    try {
                                      await respondFriendRequest(rel.request!.id, 'accepted');
                                      showToast(`Accepted friend request from ${res.displayName}.`);
                                    } catch (err) {
                                      showToast(err instanceof Error ? err.message : 'Accept failed');
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Accept Request
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleAddFriend(res)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  <span>Add Friend</span>
                                </button>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-400 bg-[#0B1017] border border-slate-800 rounded-lg px-3.5 py-3">
                          No commanders found matching &ldquo;{searchQuery.trim()}&rdquo;. Make sure
                          your friend has signed in with Google at least once, or pick them from
                          Discover Commanders below.
                        </p>
                      )}
                    </div>
                  )}

                  {incomingRequests.length > 0 && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <div className="text-xs font-mono text-amber-400">
                        Incoming Friend Requests ({incomingRequests.length})
                      </div>
                      {incomingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between bg-[#0B1017] border border-slate-800 rounded-lg px-3.5 py-2.5"
                        >
                          <div>
                            <div className="text-sm font-medium text-slate-100">{req.fromName}</div>
                            <div className="text-xs font-mono text-slate-500">{req.fromTag}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={async () => {
                                try {
                                  await respondFriendRequest(req.id, 'accepted');
                                  showToast(`You and ${req.fromName} are now friends!`);
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Accept failed');
                                }
                              }}
                              className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              Accept
                            </button>
                            <button
                              onClick={async () => {
                                try {
                                  await respondFriendRequest(req.id, 'declined');
                                  showToast('Friend request declined.');
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Decline failed');
                                }
                              }}
                              className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {outgoingRequests.length > 0 && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <div className="text-xs font-mono text-sky-400">
                        Sent Requests Pending ({outgoingRequests.length})
                      </div>
                      {outgoingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between bg-[#0B1017] border border-slate-800 rounded-lg px-3.5 py-2"
                        >
                          <div>
                            <div className="text-sm font-medium text-slate-100">{req.toName}</div>
                            <div className="text-xs font-mono text-slate-500">{req.toTag}</div>
                          </div>
                          <button
                            onClick={async () => {
                              try {
                                await removeFriendship(req.id);
                                showToast(`Cancelled request to ${req.toName}.`);
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Cancel failed');
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2 border-t border-slate-800 pt-3">
                    <div className="text-xs font-mono text-slate-400">
                      Friends ({acceptedFriends.length})
                    </div>
                    {acceptedFriends.map((fr) => {
                      const friendUid = fr.fromUid === profile.uid ? fr.toUid : fr.fromUid;
                      const friendName = fr.fromUid === profile.uid ? fr.toName : fr.fromName;
                      const friendTag = fr.fromUid === profile.uid ? fr.toTag : fr.fromTag;
                      return (
                        <div
                          key={fr.id}
                          className="flex items-center justify-between bg-[#0B1017] border border-slate-800 rounded-lg px-3.5 py-2.5"
                        >
                          <div>
                            <div className="text-sm font-medium text-slate-100">{friendName}</div>
                            <div className="text-xs font-mono text-slate-500">{friendTag}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() =>
                                handleCreatePrivateLobby({ uid: friendUid, name: friendName })
                              }
                              className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              {activeLobbyCode ? 'Invite to Lobby' : 'Host & Invite'}
                            </button>
                            <button
                              onClick={async () => {
                                try {
                                  await removeFriendship(fr.id);
                                  showToast(`Removed ${friendName} from friends.`);
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Remove failed');
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-rose-900/70 text-slate-300 text-xs cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {acceptedFriends.length === 0 && (
                      <p className="text-xs text-slate-500 py-2">
                        Search a commander tag above or add commanders below to build your squad.
                      </p>
                    )}
                  </div>

                  {discoverableCommanders.length > 0 && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <div className="text-xs font-mono text-slate-400">
                        Discover Commanders ({discoverableCommanders.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                        {discoverableCommanders.slice(0, 12).map((entry) => {
                          const rel = getRelationStatus(entry.uid);
                          return (
                            <div
                              key={entry.uid}
                              className="flex items-center justify-between bg-[#0B1017] border border-slate-800/80 rounded-lg px-3 py-2"
                            >
                              <div>
                                <div className="text-xs font-medium text-slate-100">
                                  {entry.displayName}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {entry.commanderTag} · Rating {entry.rating}
                                </div>
                              </div>
                              {rel.status === 'outgoing' ? (
                                <span className="text-[11px] font-mono text-amber-300 px-2">
                                  Pending
                                </span>
                              ) : rel.status === 'incoming' && rel.request ? (
                                <button
                                  onClick={() => respondFriendRequest(rel.request!.id, 'accepted')}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Accept
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleAddFriend(entry)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <UserPlus className="w-3 h-3" />
                                  <span>Add</span>
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Private Lobby Room Panel (Up to 8 Commanders) */}
                <div className="lg:col-span-5 bg-[#111720] border border-slate-800 rounded-xl p-6 space-y-5">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-slate-100">
                      Private PvP Lobby
                    </h2>
                    <p className="text-xs text-slate-400 mt-1">
                      Host up to 8 friends in one private room. Split into Blue and Red Citadel
                      teams (1v1, 2v2, up to 4v4) and battle in real time.
                    </p>
                  </div>

                  {!activeLobby ? (
                    <div className="space-y-4">
                      <button
                        disabled={busyAction}
                        onClick={() => handleCreatePrivateLobby()}
                        className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Create Private Lobby (Up to 8 Players)
                      </button>

                      <div className="border-t border-slate-800 pt-4 space-y-2">
                        <label className="text-xs font-mono text-slate-400 block">
                          Join by 6-Character Lobby Code
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={8}
                            value={joinCodeInput}
                            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                            placeholder="e.g. X7K9P2"
                            className="flex-1 bg-[#0B1017] border border-slate-700 rounded-lg px-3.5 py-2 text-sm font-mono uppercase text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                          />
                          <button
                            disabled={busyAction || !joinCodeInput.trim()}
                            onClick={() => handleJoinPrivateLobby()}
                            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 cursor-pointer whitespace-nowrap"
                          >
                            Join
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 bg-[#0B1017] border border-slate-800 rounded-lg p-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs text-slate-400">
                            Lobby Code · Host: {activeLobby.hostName}
                          </div>
                          <div className="text-2xl font-mono font-bold text-amber-400 tracking-wider">
                            {activeLobby.code}
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(activeLobby.code);
                            showToast(`Copied lobby code ${activeLobby.code}`);
                          }}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                        >
                          Copy Code
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs border-t border-slate-800 pt-3">
                        <span className="text-slate-400">Connected Commanders</span>
                        <span className="font-mono text-sky-400 font-semibold">
                          {Math.max(lobbyMembers.length, lobbyPresenceCount)} / 8
                        </span>
                      </div>

                      {/* Team Selection for Current Player */}
                      {(() => {
                        const myMember = lobbyMembers.find((m) => m.uid === profile.uid);
                        const mySide =
                          myMember?.side ||
                          (activeLobby.hostUid === profile.uid ? activeLobby.hostRole : 'defender');
                        const blueMembers = lobbyMembers.filter((m) => m.side === 'attacker');
                        const redMembers = lobbyMembers.filter((m) => m.side === 'defender');

                        return (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={() => handleSwitchLobbyTeam('attacker')}
                                className={`py-2 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                                  mySide === 'attacker'
                                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                Join Blue Team ({blueMembers.length})
                              </button>
                              <button
                                onClick={() => handleSwitchLobbyTeam('defender')}
                                className={`py-2 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                                  mySide === 'defender'
                                    ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                Join Red Team ({redMembers.length})
                              </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 text-xs">
                              <div className="bg-[#111720] border border-sky-900/50 rounded-md p-2.5 space-y-1.5">
                                <div className="font-mono text-[11px] text-sky-400 font-semibold">
                                  BLUE CITADEL ({blueMembers.length})
                                </div>
                                {blueMembers.length > 0 ? (
                                  blueMembers.map((m) => (
                                    <div
                                      key={m.uid}
                                      className="text-slate-200 truncate flex items-center justify-between gap-1"
                                    >
                                      <span className="truncate">{m.displayName}</span>
                                      {m.uid === activeLobby.hostUid && (
                                        <span className="text-[10px] font-mono text-amber-400">
                                          HOST
                                        </span>
                                      )}
                                    </div>
                                  ))
                                ) : (
                                  <div className="text-slate-500 italic">No commander</div>
                                )}
                              </div>

                              <div className="bg-[#111720] border border-rose-900/50 rounded-md p-2.5 space-y-1.5">
                                <div className="font-mono text-[11px] text-rose-400 font-semibold">
                                  RED CITADEL ({redMembers.length})
                                </div>
                                {redMembers.length > 0 ? (
                                  redMembers.map((m) => (
                                    <div
                                      key={m.uid}
                                      className="text-slate-200 truncate flex items-center justify-between gap-1"
                                    >
                                      <span className="truncate">{m.displayName}</span>
                                      {m.uid === activeLobby.hostUid && (
                                        <span className="text-[10px] font-mono text-amber-400">
                                          HOST
                                        </span>
                                      )}
                                    </div>
                                  ))
                                ) : (
                                  <div className="text-slate-500 italic">Waiting for friend...</div>
                                )}
                              </div>
                            </div>

                            {activeLobby.hostUid === profile.uid && (
                              <button
                                disabled={blueMembers.length === 0 || redMembers.length === 0}
                                onClick={handleStartPrivateLobbyMatch}
                                className="w-full py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {blueMembers.length === 0 || redMembers.length === 0
                                  ? 'Need at Least 1 Blue & 1 Red Commander'
                                  : `Start Lobby Match (${lobbyMembers.length} Players)`}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {acceptedFriends.length > 0 && (
                        <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
                          <div className="text-[11px] font-mono text-slate-400">
                            Quick Invite Friends
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {acceptedFriends.map((fr) => {
                              const fUid = fr.fromUid === profile.uid ? fr.toUid : fr.fromUid;
                              const fName = fr.fromUid === profile.uid ? fr.toName : fr.fromName;
                              const alreadyInRoom = lobbyMembers.some((m) => m.uid === fUid);
                              return (
                                <button
                                  key={fr.id}
                                  disabled={alreadyInRoom}
                                  onClick={() =>
                                    wsClient.send({
                                      type: 'lobby:invite',
                                      roomCode: activeLobby.code,
                                      toUid: fUid,
                                      fromName: profile.displayName,
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-[11px] text-slate-200 cursor-pointer"
                                >
                                  {alreadyInRoom ? `${fName} (In Room)` : `Invite ${fName}`}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <button
                        onClick={handleLeavePrivateLobby}
                        className="w-full py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        Leave Lobby
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {socialTab === 'history' && (
              <div className="bg-[#111720] border border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
                  <h2 className="font-display text-2xl font-bold text-slate-100">
                    Match History & Battle Replays
                  </h2>
                  <span className="text-xs font-mono text-slate-400">
                    {matches.length} Recorded Operations
                  </span>
                </div>
                <div className="divide-y divide-slate-800/70">
                  {matches.map((m) => {
                    const userIsAttacker = m.attackerUid === profile.uid || m.attackerName === 'You';
                    const playerWon =
                      (userIsAttacker && m.winner === 'attacker') ||
                      (!userIsAttacker && m.winner === 'defender');

                    return (
                      <div
                        key={m.id}
                        className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-900/40"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2.5 text-sm">
                            <span
                              className={`font-semibold ${
                                playerWon ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {playerWon ? 'Victory' : 'Defeat'}
                            </span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-100 font-medium">
                              {m.attackerName} vs {m.defenderName}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-slate-400 tabular-nums">
                            Kills {m.kills} · Lost {m.unitsLost} · Time{' '}
                            {formatDuration(m.timeElapsedSec)} · {m.events.length} Events
                          </div>
                        </div>

                        <button
                          onClick={() => onWatchReplay(m)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Analyze Replay</span>
                        </button>
                      </div>
                    );
                  })}
                  {matches.length === 0 && (
                    <div className="py-10 text-center text-sm text-slate-500">
                      Complete a siege battle to record match telemetry and unlock replay analysis.
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Attack Mode Selector Modal */}
      {attackModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#111720] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-bold text-slate-50">
                  Select Target Theater
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  Choose an AI Bot Fortress, Online PvP Matchmaking, or a Private Friend Lobby.
                </p>
              </div>
              <button
                onClick={() => {
                  if (isQueuingPvp) {
                    wsClient.send({ type: 'pvp:cancel' });
                    setIsQueuingPvp(false);
                  }
                  setAttackModalOpen(false);
                }}
                className="text-xs text-slate-400 hover:text-slate-100 px-2.5 py-1.5 rounded bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Bot Base Option */}
              <div className="bg-[#0B1017] border border-slate-800 rounded-lg p-5 space-y-4">
                <div>
                  <div className="text-xs font-mono text-amber-400">Single-Player Siege</div>
                  <h3 className="font-display text-2xl font-bold text-slate-100 mt-0.5">
                    Bot Base
                  </h3>
                </div>
                <div className="space-y-2">
                  {BOT_FORTRESSES.map((b) => (
                    <label
                      key={b.id}
                      className={`flex items-center justify-between p-2.5 rounded-md border text-xs cursor-pointer ${
                        selectedBotId === b.id
                          ? 'bg-slate-800/80 border-amber-400 text-slate-100'
                          : 'border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="bot_tier"
                          checked={selectedBotId === b.id}
                          onChange={() => setSelectedBotId(b.id)}
                          className="accent-amber-500"
                        />
                        <span className="font-medium">{b.name}</span>
                      </div>
                      <span className="font-mono text-amber-400">+{b.rewardGold}G</span>
                    </label>
                  ))}
                </div>
                <button
                  onClick={() => {
                    const preset =
                      BOT_FORTRESSES.find((b) => b.id === selectedBotId) || BOT_FORTRESSES[0];
                    launchBotBattle(preset);
                  }}
                  className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors cursor-pointer"
                >
                  Attack Bot Base
                </button>
              </div>

              {/* Online PvP Option */}
              <div className="bg-[#0B1017] border border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="text-xs font-mono text-sky-400">Multiplayer Arena</div>
                  <h3 className="font-display text-2xl font-bold text-slate-100">
                    Online PvP
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Queue for head-to-head PvP where both commanders attack each other&apos;s Citadel, raid a ranked player&apos;s base, or launch a private friend duel.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    onClick={handleToggleQueuePvp}
                    className={`w-full py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      isQueuingPvp
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                    }`}
                  >
                    {isQueuingPvp ? 'Searching Live Queue (Cancel)' : 'Find Live PvP Match'}
                  </button>

                  {leaderboard.some((e) => e.uid !== profile.uid) && (
                    <button
                      onClick={() => {
                        const rival = leaderboard.find((e) => e.uid !== profile.uid);
                        if (rival) launchAsyncPlayerRaid(rival);
                      }}
                      className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Raid Rival Commander Base
                    </button>
                  )}

                  <button
                    onClick={() => handleCreatePrivateLobby()}
                    className="w-full py-2 rounded-lg border border-slate-700 hover:border-slate-500 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Create Private Friend Lobby
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <AndroidExportModal
        open={androidModalOpen}
        onClose={() => setAndroidModalOpen(false)}
      />
    </div>
  );
};
