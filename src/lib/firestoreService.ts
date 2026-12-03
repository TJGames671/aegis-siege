import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BOT_FORTRESSES,
  calculateDefensePower,
  createDailyMissions,
  DEFAULT_PLAYER_DEFENSES,
  DEFENSE_CATALOG,
  getDefenseStatsAtLevel,
  getTodayKey,
  getUnitStatsAtLevel,
  UNIT_CATALOG,
} from '../data/gameData';
import {
  BattleResultSummary,
  DailyMission,
  DefensePlacement,
  DefenseStructureType,
  FriendRequest,
  LeaderboardEntry,
  MatchRecord,
  PrivateLobby,
  UnitTypeId,
  UserProfile,
} from '../types/game';
import { db, handleFirestoreError, OperationType } from './firebase';

function makeCommanderTag(uid: string, name: string): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'CMD';
  const suffix = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4) || '0001';
  return `${clean}#${suffix}`;
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const lbRef = doc(db, 'leaderboard', user.uid);
  const today = getTodayKey();

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const displayName = (user.displayName || 'Commander').slice(0, 64);
      const commanderTag = makeCommanderTag(user.uid, displayName);
      const initialProfile: UserProfile = {
        uid: user.uid,
        displayName,
        email: (user.email || 'commander@aegis.local').slice(0, 160),
        photoURL: (user.photoURL || '').slice(0, 512),
        commanderTag,
        gold: 350,
        resources: 250,
        wins: 0,
        losses: 0,
        rating: 1000,
        unlockedUnits: ['vanguard', 'aegis', 'spectre'],
        unitLevels: { vanguard: 1, aegis: 1, spectre: 1 },
        defenses: DEFAULT_PLAYER_DEFENSES,
        dailyMissions: createDailyMissions(),
        lastMissionReset: today,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, initialProfile);

      const lbEntry: LeaderboardEntry = {
        uid: user.uid,
        displayName,
        photoURL: initialProfile.photoURL,
        commanderTag,
        wins: 0,
        losses: 0,
        rating: 1000,
        defensePower: calculateDefensePower(DEFAULT_PLAYER_DEFENSES),
        defenses: DEFAULT_PLAYER_DEFENSES,
        updatedAt: serverTimestamp(),
      };
      await setDoc(lbRef, lbEntry);
      return initialProfile;
    }

    const data = snap.data() as UserProfile;
    let finalProfile = data;
    if (data.lastMissionReset !== today) {
      const refreshedMissions = createDailyMissions();
      await updateDoc(userRef, {
        dailyMissions: refreshedMissions,
        lastMissionReset: today,
        updatedAt: serverTimestamp(),
      });
      finalProfile = { ...data, dailyMissions: refreshedMissions, lastMissionReset: today };
    }
    // Keep public leaderboard entry synced so every signed-in commander is searchable by friends
    try {
      await syncLeaderboard(finalProfile);
    } catch {
      // Non-fatal if leaderboard sync is momentarily throttled
    }
    return finalProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile) => void
): () => void {
  const userRef = doc(db, 'users', uid);
  return onSnapshot(
    userRef,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as UserProfile);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }
  );
}

async function syncLeaderboard(profile: UserProfile): Promise<void> {
  const lbRef = doc(db, 'leaderboard', profile.uid);
  const displayName = (profile.displayName || 'Commander').slice(0, 64);
  const commanderTag = (
    profile.commanderTag && profile.commanderTag.length >= 4
      ? profile.commanderTag
      : makeCommanderTag(profile.uid, displayName)
  )
    .toUpperCase()
    .replace(/[^A-Z0-9_#-]/g, '')
    .slice(0, 24);
  const photoURL = (profile.photoURL || '').slice(0, 512);
  const wins = Math.max(0, Math.floor(profile.wins || 0));
  const losses = Math.max(0, Math.floor(profile.losses || 0));
  const rating = Math.max(0, Math.floor(profile.rating || 1000));
  const defenses = (profile.defenses || []).slice(0, 12);
  const defensePower = Math.max(0, Math.floor(calculateDefensePower(defenses)));

  try {
    const existingSnap = await getDoc(lbRef);
    if (existingSnap.exists()) {
      await updateDoc(lbRef, {
        displayName,
        photoURL,
        wins,
        losses,
        rating,
        defensePower,
        defenses,
        updatedAt: serverTimestamp(),
      });
    } else {
      const entry: LeaderboardEntry = {
        uid: profile.uid,
        displayName,
        photoURL,
        commanderTag: commanderTag.length >= 4 ? commanderTag : makeCommanderTag(profile.uid, displayName),
        wins,
        losses,
        rating,
        defensePower,
        defenses,
        updatedAt: serverTimestamp(),
      };
      await setDoc(lbRef, entry);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leaderboard/${profile.uid}`);
  }
}

export async function unlockUnit(profile: UserProfile, unitId: UnitTypeId): Promise<void> {
  const cfg = UNIT_CATALOG[unitId];
  if (profile.unlockedUnits.includes(unitId)) return;
  if (profile.gold < cfg.unlockGold) {
    throw new Error('Insufficient Gold to unlock this unit.');
  }

  const nextUnlocked = [...profile.unlockedUnits, unitId].slice(0, 12);
  const nextLevels = { ...profile.unitLevels, [unitId]: 1 };
  const nextGold = Math.floor(profile.gold - cfg.unlockGold);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      gold: nextGold,
      unlockedUnits: nextUnlocked,
      unitLevels: nextLevels,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function upgradeUnit(profile: UserProfile, unitId: UnitTypeId): Promise<void> {
  if (!profile.unlockedUnits.includes(unitId)) return;
  const currentLvl = profile.unitLevels[unitId] || 1;
  if (currentLvl >= 10) return;
  const { upgradeCostGold } = getUnitStatsAtLevel(unitId, currentLvl);
  if (profile.gold < upgradeCostGold) {
    throw new Error('Insufficient Gold to upgrade this unit.');
  }

  const nextLevels = { ...profile.unitLevels, [unitId]: currentLvl + 1 };
  const nextGold = Math.floor(profile.gold - upgradeCostGold);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      gold: nextGold,
      unitLevels: nextLevels,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function buildDefenseStructure(
  profile: UserProfile,
  slotId: string,
  type: DefenseStructureType
): Promise<void> {
  const cfg = DEFENSE_CATALOG[type];
  if (profile.resources < cfg.buildCostResources) {
    throw new Error('Insufficient Resources to construct this defense.');
  }
  const existingIdx = profile.defenses.findIndex((d) => d.slotId === slotId);
  if (existingIdx !== -1) {
    throw new Error('Slot already occupied.');
  }

  const stats = getDefenseStatsAtLevel(type, 1);
  const nextDefenses: DefensePlacement[] = [
    ...profile.defenses,
    { slotId, type, level: 1, hp: stats.maxHp, maxHp: stats.maxHp },
  ].slice(0, 12);

  const nextResources = Math.floor(profile.resources - cfg.buildCostResources);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      resources: nextResources,
      defenses: nextDefenses,
      updatedAt: serverTimestamp(),
    });
    await syncLeaderboard({ ...profile, resources: nextResources, defenses: nextDefenses });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function upgradeDefenseStructure(
  profile: UserProfile,
  slotId: string
): Promise<void> {
  const idx = profile.defenses.findIndex((d) => d.slotId === slotId);
  if (idx === -1) return;
  const current = profile.defenses[idx];
  if (current.level >= 5) return;

  const nextStats = getDefenseStatsAtLevel(current.type, current.level + 1);
  const { upgradeCostResources } = getDefenseStatsAtLevel(current.type, current.level);
  if (profile.resources < upgradeCostResources) {
    throw new Error('Insufficient Resources to upgrade structure.');
  }

  const nextDefenses = profile.defenses.map((d) =>
    d.slotId === slotId
      ? { ...d, level: d.level + 1, hp: nextStats.maxHp, maxHp: nextStats.maxHp }
      : d
  );
  const nextResources = Math.floor(profile.resources - upgradeCostResources);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      resources: nextResources,
      defenses: nextDefenses,
      updatedAt: serverTimestamp(),
    });
    await syncLeaderboard({ ...profile, resources: nextResources, defenses: nextDefenses });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function repairDefenseStructure(
  profile: UserProfile,
  slotId: string
): Promise<void> {
  const idx = profile.defenses.findIndex((d) => d.slotId === slotId);
  if (idx === -1) return;
  const current = profile.defenses[idx];
  if (current.hp >= current.maxHp) return;

  const missingRatio = (current.maxHp - current.hp) / current.maxHp;
  const repairCost = Math.max(15, Math.round(missingRatio * DEFENSE_CATALOG[current.type].buildCostResources * 0.6));
  if (profile.resources < repairCost) {
    throw new Error('Insufficient Resources to repair structure.');
  }

  const nextDefenses = profile.defenses.map((d) =>
    d.slotId === slotId ? { ...d, hp: d.maxHp } : d
  );
  const nextResources = Math.floor(profile.resources - repairCost);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      resources: nextResources,
      defenses: nextDefenses,
      updatedAt: serverTimestamp(),
    });
    await syncLeaderboard({ ...profile, resources: nextResources, defenses: nextDefenses });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function claimDailyMission(
  profile: UserProfile,
  missionId: string
): Promise<void> {
  const mission = profile.dailyMissions.find((m) => m.id === missionId);
  if (!mission || mission.claimed || mission.progress < mission.target) return;

  const nextMissions: DailyMission[] = profile.dailyMissions.map((m) =>
    m.id === missionId ? { ...m, claimed: true } : m
  );

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      gold: Math.floor(profile.gold + mission.rewardGold),
      resources: Math.floor(profile.resources + mission.rewardResources),
      dailyMissions: nextMissions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function recordBattleCompletion(
  profile: UserProfile,
  summary: BattleResultSummary
): Promise<void> {
  const playerWon = summary.winner === summary.playerRole;
  const nextWins = profile.wins + (playerWon ? 1 : 0);
  const nextLosses = profile.losses + (playerWon ? 0 : 1);
  const ratingDelta = summary.mode === 'bot' ? (playerWon ? 14 : -6) : playerWon ? 28 : -18;
  const nextRating = Math.max(100, profile.rating + ratingDelta);

  const nextMissions = profile.dailyMissions.map((m) => {
    let delta = 0;
    if (m.type === 'wins' && playerWon) delta = 1;
    if (m.type === 'kills') delta = summary.kills;
    if (m.type === 'structures') delta = summary.structuresDestroyed;
    return {
      ...m,
      progress: Math.min(m.target, m.progress + delta),
    };
  });

  // If the player acted as defender in a real-time match, reflect slight structural wear so Repair is meaningful
  let nextDefenses = profile.defenses;
  if (summary.playerRole === 'defender') {
    nextDefenses = profile.defenses.map((d) => ({
      ...d,
      hp: Math.max(Math.round(d.maxHp * 0.35), Math.round(d.hp * (playerWon ? 0.85 : 0.55))),
    }));
  }

  const nextGold = Math.floor(profile.gold + summary.goldEarned);
  const nextResources = Math.floor(profile.resources + summary.resourcesEarned);

  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      gold: nextGold,
      resources: nextResources,
      wins: Math.floor(nextWins),
      losses: Math.floor(nextLosses),
      rating: Math.floor(nextRating),
      defenses: nextDefenses.slice(0, 12),
      dailyMissions: nextMissions.slice(0, 8),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
  }

  // Write match history independently so a leaderboard sync issue never prevents recording a completed match
  const participants = Array.from(
    new Set(
      [profile.uid, summary.attackerUid, summary.defenderUid].filter(
        (id) => Boolean(id) && !id.startsWith('bot_')
      )
    )
  ).slice(0, 2);
  if (!participants.includes(profile.uid)) {
    participants.unshift(profile.uid);
  }

  const matchRecord: MatchRecord = {
    ownerUid: profile.uid,
    participantUids: participants,
    mode: summary.mode,
    attackerUid: (summary.attackerUid || 'unknown').slice(0, 128),
    attackerName: (summary.attackerName || 'Commander').slice(0, 64),
    defenderUid: (summary.defenderUid || 'unknown').slice(0, 128),
    defenderName: (summary.defenderName || 'Commander').slice(0, 64),
    winner: summary.winner,
    kills: Math.max(0, Math.min(10000, Math.floor(summary.kills || 0))),
    unitsLost: Math.max(0, Math.min(10000, Math.floor(summary.unitsLost || 0))),
    timeElapsedSec: Math.max(0, Math.min(609.9, Number((summary.timeElapsedSec || 0).toFixed(1)))),
    goldEarned: Math.max(0, Math.min(100000, Math.floor(summary.goldEarned || 0))),
    resourcesEarned: Math.max(0, Math.min(100000, Math.floor(summary.resourcesEarned || 0))),
    replaySeed: Math.max(0, Math.floor(summary.replaySeed || 424242)),
    defenderLayout: (summary.defenderLayout || []).slice(0, 12),
    attackerLayout: (summary.attackerLayout || []).slice(0, 12),
    isMutualAttack: Boolean(summary.isMutualAttack),
    events: (summary.events || []).slice(0, 400),
    createdAt: serverTimestamp(),
  };

  const matchPromise = addDoc(collection(db, 'matches'), matchRecord).catch((error) => {
    handleFirestoreError(error, OperationType.CREATE, 'matches');
  });

  const lbPromise = syncLeaderboard({
    ...profile,
    gold: nextGold,
    resources: nextResources,
    wins: nextWins,
    losses: nextLosses,
    rating: nextRating,
    defenses: nextDefenses,
  }).catch((err) => {
    console.warn('Leaderboard sync after battle failed:', err);
  });

  await Promise.all([matchPromise, lbPromise]);
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  try {
    const q = query(collection(db, 'leaderboard'), orderBy('rating', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LeaderboardEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leaderboard');
  }
}

function sortMatchesDesc(list: MatchRecord[]): MatchRecord[] {
  return [...list].sort((a, b) => {
    const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
    const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
    return tb - ta;
  });
}

export async function fetchMatchHistory(uid: string): Promise<MatchRecord[]> {
  try {
    const q = query(
      collection(db, 'matches'),
      where('participantUids', 'array-contains', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as MatchRecord) }));
    return sortMatchesDesc(list);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'matches');
  }
}

export function subscribeMatchHistory(
  uid: string,
  onData: (matches: MatchRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(
    collection(db, 'matches'),
    where('participantUids', 'array-contains', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as MatchRecord) }));
      onData(sortMatchesDesc(list));
    },
    (err) => {
      console.error('Match history subscription error:', err);
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function findCommanderByTagOrName(search: string): Promise<LeaderboardEntry[]> {
  const term = search.trim().toLowerCase();
  const normalized = term.replace(/^#/, '').replace(/\s+/g, '');
  if (!term) return [];
  try {
    const q = query(collection(db, 'leaderboard'), orderBy('rating', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LeaderboardEntry)
      .filter((entry) => {
        const tag = (entry.commanderTag || '').toLowerCase();
        const tagCompact = tag.replace(/\s+/g, '');
        const name = (entry.displayName || '').toLowerCase();
        const uid = (entry.uid || '').toLowerCase();
        return (
          tag.includes(term) ||
          (normalized.length > 0 && tagCompact.includes(normalized)) ||
          name.includes(term) ||
          uid === term
        );
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'leaderboard');
  }
}

class FriendActionError extends Error {}

export async function sendFriendRequest(
  fromProfile: UserProfile,
  target: LeaderboardEntry
): Promise<'sent' | 'accepted'> {
  if (fromProfile.uid === target.uid) {
    throw new Error('Cannot add yourself as a friend.');
  }
  const reqId = [fromProfile.uid, target.uid]
    .sort()
    .join('_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 120);
  const fromName = (fromProfile.displayName || 'Commander').slice(0, 64);
  const fromTag = (
    fromProfile.commanderTag && fromProfile.commanderTag.length >= 4
      ? fromProfile.commanderTag
      : makeCommanderTag(fromProfile.uid, fromName)
  ).slice(0, 24);
  const toName = (target.displayName || 'Commander').slice(0, 64);
  const toTag = (
    target.commanderTag && target.commanderTag.length >= 4
      ? target.commanderTag
      : makeCommanderTag(target.uid, toName)
  ).slice(0, 24);

  try {
    const ref = doc(db, 'friendRequests', reqId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const data = existing.data() as FriendRequest;
      if (data.status === 'accepted') {
        throw new FriendActionError('You are already friends with this commander.');
      }
      if (data.status === 'pending') {
        if (data.toUid === fromProfile.uid) {
          // Incoming request already waiting from this commander -> accept it immediately
          await updateDoc(ref, {
            status: 'accepted',
            updatedAt: serverTimestamp(),
          });
          return 'accepted';
        }
        throw new FriendActionError('Friend request already sent and waiting for reply.');
      }
      if (data.status === 'declined') {
        // Delete declined doc first so re-sending satisfies Firestore create rules
        await deleteDoc(ref);
      }
    }
    await setDoc(ref, {
      fromUid: fromProfile.uid,
      toUid: target.uid,
      fromName,
      fromTag,
      toName,
      toTag,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'sent';
  } catch (error) {
    if (error instanceof FriendActionError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `friendRequests/${reqId}`);
  }
}

export async function respondFriendRequest(
  requestId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'friendRequests', requestId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendRequests/${requestId}`);
  }
}

export async function removeFriendship(requestId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${requestId}`);
  }
}

export function subscribeFriendRequests(
  uid: string,
  onData: (requests: FriendRequest[]) => void
): () => void {
  const q1 = query(collection(db, 'friendRequests'), where('fromUid', '==', uid));
  const q2 = query(collection(db, 'friendRequests'), where('toUid', '==', uid));

  let sent: FriendRequest[] = [];
  let received: FriendRequest[] = [];

  const emit = () => {
    const merged = new Map<string, FriendRequest>();
    [...sent, ...received].forEach((r) => merged.set(r.id, r));
    onData(Array.from(merged.values()));
  };

  const unsub1 = onSnapshot(
    q1,
    (snap) => {
      sent = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) }));
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
  );

  const unsub2 = onSnapshot(
    q2,
    (snap) => {
      received = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FriendRequest, 'id'>) }));
      emit();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
  );

  return () => {
    unsub1();
    unsub2();
  };
}

export async function createPrivateLobbyDoc(
  profile: UserProfile,
  hostRole: 'attacker' | 'defender'
): Promise<string> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }

  const lobby: PrivateLobby = {
    code,
    hostUid: profile.uid,
    hostName: profile.displayName.slice(0, 64),
    hostTag: profile.commanderTag.slice(0, 24),
    guestUid: '',
    guestName: '',
    hostRole,
    status: 'waiting',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'lobbies', code), lobby);
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lobbies/${code}`);
  }
}

class LobbyJoinError extends Error {}

export async function joinPrivateLobbyDoc(
  code: string,
  profile: UserProfile
): Promise<PrivateLobby> {
  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanCode) {
    throw new Error('Enter a valid lobby code.');
  }
  const ref = doc(db, 'lobbies', cleanCode);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new LobbyJoinError(`Lobby "${cleanCode}" not found.`);
    }
    const lobby = snap.data() as PrivateLobby;
    if (lobby.status === 'finished') {
      throw new LobbyJoinError(`Lobby "${cleanCode}" has already ended.`);
    }
    if (lobby.status === 'in_progress') {
      throw new LobbyJoinError(`Match in lobby "${cleanCode}" is already underway.`);
    }
    if (lobby.hostUid === profile.uid || lobby.guestUid === profile.uid) {
      return lobby;
    }
    // Claim the Firestore guest slot if empty; subsequent friends (players 3..8) join directly via WebSocket room
    if (lobby.status === 'waiting' && lobby.guestUid === '') {
      await updateDoc(ref, {
        guestUid: profile.uid,
        guestName: profile.displayName.slice(0, 64),
        status: 'ready',
        updatedAt: serverTimestamp(),
      });
      return {
        ...lobby,
        guestUid: profile.uid,
        guestName: profile.displayName,
        status: 'ready',
      };
    }
    return lobby;
  } catch (error) {
    if (error instanceof LobbyJoinError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `lobbies/${cleanCode}`);
  }
}

export async function leavePrivateLobbyDoc(code: string, uid: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return;
  const ref = doc(db, 'lobbies', cleanCode);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const lobby = snap.data() as PrivateLobby;
    if (lobby.status === 'finished') return;
    if (lobby.hostUid === uid) {
      await updateDoc(ref, {
        status: 'finished',
        updatedAt: serverTimestamp(),
      });
    } else if (lobby.guestUid === uid && lobby.status === 'ready') {
      await updateDoc(ref, {
        guestUid: '',
        guestName: '',
        status: 'waiting',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal on lobby exit
  }
}

export async function updateLobbyState(
  code: string,
  patch: Partial<Pick<PrivateLobby, 'hostRole' | 'status' | 'guestUid' | 'guestName'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'lobbies', code), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lobbies/${code}`);
  }
}

export function subscribeLobby(
  code: string,
  onData: (lobby: PrivateLobby | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'lobbies', code),
    (snap) => {
      onData(snap.exists() ? (snap.data() as PrivateLobby) : null);
    },
    (err) => handleFirestoreError(err, OperationType.GET, `lobbies/${code}`)
  );
}

export function getBotPresetById(id: string) {
  return BOT_FORTRESSES.find((b) => b.id === id) || BOT_FORTRESSES[0];
}
