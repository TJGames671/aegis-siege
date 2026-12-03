/**
 * Security Rule Verification Specification (Phase 0 TDD)
 * Documents assertions for the Dirty Dozen attack payloads against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated user profile read',
    collection: '/users/u1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'isSignedIn() fails when request.auth is null',
  },
  {
    id: 2,
    name: 'Cross-user PII read',
    collection: '/users/u2',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'request.auth.uid != userId',
  },
  {
    id: 3,
    name: 'Unverified email write',
    collection: '/users/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isVerified() requires request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Shadow field injection on profile',
    collection: '/users/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidUserProfile enforces keys().hasOnly([...])',
  },
  {
    id: 5,
    name: 'Path ID poisoning',
    collection: '/users/invalid$$id',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId enforces ^[a-zA-Z0-9_\\-]+$ and <= 128 chars',
  },
  {
    id: 6,
    name: 'Spoofed leaderboard write',
    collection: '/leaderboard/u2',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Owner check request.auth.uid == userId blocks cross-user writes',
  },
  {
    id: 7,
    name: 'Timestamp forgery on create',
    collection: '/users/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'createdAt == request.time and updatedAt == request.time enforced',
  },
  {
    id: 8,
    name: 'Spoofed friend request sender',
    collection: '/friendRequests/req1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().fromUid == request.auth.uid enforced',
  },
  {
    id: 9,
    name: 'Sender self-accepting friend request',
    collection: '/friendRequests/req1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Only toUid can transition status from pending to accepted/declined',
  },
  {
    id: 10,
    name: 'Oversized replay events DoS',
    collection: '/matches/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'data.events.size() <= 400 enforced in isValidMatchRecord',
  },
  {
    id: 11,
    name: 'Terminal lobby state mutation',
    collection: '/lobbies/ABC123',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'existing().status != finished prevents reopening terminal lobbies',
  },
  {
    id: 12,
    name: 'Blanket users collection list',
    collection: '/users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'No allow list rule exists on /users',
  },
];
