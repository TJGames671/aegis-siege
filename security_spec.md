# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can ONLY be read or written by the authenticated verified user whose `request.auth.uid == userId`.
2. No PII (`email`) may appear in `/leaderboard/{userId}`. Any authenticated user can read `/leaderboard/{userId}` for rankings, friend discovery, and async PvP fortress layouts, but only the owner (`userId == request.auth.uid`) may write their own entry.
3. A `FriendRequest` at `/friendRequests/{requestId}` can only be created when `fromUid == request.auth.uid`, `fromUid != toUid`, and `status == 'pending'`. Only the recipient (`toUid`) may accept or decline it; either party may delete/remove the friendship.
4. A `MatchRecord` at `/matches/{matchId}` can only be created by the `ownerUid == request.auth.uid` with `ownerUid in participantUids` and `participantUids.size() <= 2`. `events` is bounded (`<= 400`) and `defenderLayout` is bounded (`<= 12`). Match records are immutable once written (except deletion by owner if needed).
5. A `PrivateLobby` at `/lobbies/{lobbyCode}` can only be created by `hostUid == request.auth.uid` with `status == 'waiting'`. A second authenticated user may join as `guestUid == request.auth.uid` when `status == 'waiting'`. Once `status == 'finished'`, no further mutations are allowed.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read on `/users/u1`**: Anonymous client attempts `getDoc('/users/u1')`.
2. **Cross-User PII Read on `/users/u2`**: Authenticated `u1` attempts `getDoc('/users/u2')`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create `/users/u1`.
4. **Shadow Field Injection on `/users/u1`**: `u1` creates `/users/u1` with extra key `isAdmin: true`.
5. **Path Poisoning on `/users/<1500-char-id>`**: Client attempts `setDoc` with oversized/invalid ID characters.
6. **Spoofed Leaderboard Update**: `u1` attempts to update `/leaderboard/u2` with `wins: 9999`.
7. **Timestamp Forgery**: `u1` creates `/users/u1` with `createdAt: new Date('2020-01-01')` instead of `serverTimestamp()`.
8. **Spoofed Friend Request**: `u1` creates `/friendRequests/r1` with `fromUid: 'u2'` (impersonating `u2`).
9. **Self-Accepting Friend Request**: `u1` creates a request to `u2` and tries to update `status: 'accepted'` as `u1` instead of `u2`.
10. **Oversized Match Replay DoS**: `u1` attempts to create `/matches/m1` with `events` array of 500 items (`> 400`).
11. **Terminal Lobby Re-opening**: `u1` attempts to update `/lobbies/ABC123` from `status: 'finished'` back to `status: 'waiting'`.
12. **Blanket List Scraping on `/users`**: `u1` runs `getDocs(collection(db, 'users'))`.
