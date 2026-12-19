/**
 * Security Rules Specification Verification Matrix for SofraFiş
 * Verifies the "Dirty Dozen" adversarial payloads defined in security_spec.md
 * against firestore.rules invariants.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  guard: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read of user account',
    path: '/users/alice',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    guard: 'isOwner(userId) requires request.auth != null',
  },
  {
    id: 2,
    name: 'Cross-user PII read attempt',
    path: '/users/alice',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    guard: 'isOwner(userId) rejects bob != alice',
  },
  {
    id: 3,
    name: 'Unverified email write attempt',
    path: '/users/alice',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 4,
    name: 'Identity spoofing via ownerId mismatch',
    path: '/users/bob',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidUserAccount() enforces data.ownerId == request.auth.uid && data.ownerId == userId',
  },
  {
    id: 5,
    name: 'Shadow/ghost field injection (isAdmin: true)',
    path: '/users/alice',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidUserAccount() enforces data.keys().hasOnly([...])',
  },
  {
    id: 6,
    name: 'Privilege escalation on update (role: admin)',
    path: '/users/alice',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidUserAccount() + affectedKeys().hasOnly(...) reject role',
  },
  {
    id: 7,
    name: 'Immutable createdAt / ownerId tampering',
    path: '/users/alice',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    guard: 'incoming().ownerId == existing().ownerId && incoming().createdAt == existing().createdAt',
  },
  {
    id: 8,
    name: 'Client timestamp forgery on create/update',
    path: '/users/alice',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 9,
    name: 'Path ID poisoning with oversized or invalid bucket ID',
    path: '/users/alice/buckets/invalid_bucket_id',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidId(bucketId) && isValidBucketName(bucketId)',
  },
  {
    id: 10,
    name: 'Unbounded array exhaustion (> 500 entries)',
    path: '/users/alice/buckets/meals',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    guard: 'isValidUserDataBucket() enforces data.entries.size() <= 500',
  },
  {
    id: 11,
    name: 'Orphaned bucket write without parent user doc',
    path: '/users/alice/buckets/meals',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'existsAfter(/databases/$(database)/documents/users/$(userId))',
  },
  {
    id: 12,
    name: 'Blanket collection scraping on /users',
    path: '/users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    guard: 'allow list: if false on /users/{userId}',
  },
  {
    id: 13,
    name: 'Non-owner attempt to add self or others to /ai_allowlist',
    path: '/ai_allowlist/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isAiOwner() requires verified email erncobn@gmail.com',
  },
  {
    id: 14,
    name: 'Non-owner cross-email read or list scraping on /ai_allowlist',
    path: '/ai_allowlist',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    guard: 'allow list: if isAiOwner() && resource.data.addedByEmail == erncobn@gmail.com',
  },
  {
    id: 15,
    name: 'Unverified owner email spoof on /ai_allowlist',
    path: '/ai_allowlist/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    guard: 'isAiOwner() requires request.auth.token.email_verified == true',
  },
];
