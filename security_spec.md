# SofraFiş Firestore Security Specification

## 1. Data Invariants
1. **Strict Single-User Isolation**: Every document under `/users/{userId}` and `/users/{userId}/buckets/{bucketId}` belongs exclusively to `userId` (`ownerId == userId == request.auth.uid`). No authenticated user may read, list, create, update, or delete another user's documents.
2. **Verified Identity Required**: All reads and writes require `request.auth != null`, and all writes require `request.auth.token.email_verified == true`.
3. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot be modified after creation. `createdAt == request.time` on create and `updatedAt == request.time` on both create and update.
4. **Master Gate Relational Sync**: Access to `/users/{userId}/buckets/{bucketId}` requires the parent `/users/{userId}` document to exist (or be created atomically in the same batch via `existsAfter`) and belong to `request.auth.uid`.
5. **Bounded Sizes & Strict Keys**: Every string, list, and document ID is strictly size-bounded and validated via standalone `isValidUserAccount()`, `isValidUserDataBucket()`, and `isValidAiAllowlistEntry()` helpers; ghost/shadow fields are rejected via `hasOnly()`.
6. **Owner-Only AI Allowlist Management & Zero PII Leakage**: Only the verified owner (`erncobn@gmail.com` with `email_verified == true`) can list, create, update, or delete `/ai_allowlist/{emailHash}` entries. Non-owner verified users can only `get` their own entry matching `request.auth.token.email.lower() == existing().email` and can never list or read other emails.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get(/users/alice)` with `auth == null`.
2. **Cross-User PII Read**: Authenticated as `bob`, `get(/users/alice)` to steal `email` and nutrition profile.
3. **Unverified Email Write**: Authenticated as `alice` with `email_verified: false`, `create(/users/alice)`.
4. **Identity Spoofing on Create**: Authenticated as `bob`, `create(/users/bob)` with `ownerId: "alice"`.
5. **Shadow/Ghost Field Injection**: Authenticated as `alice`, `create(/users/alice)` with extra field `isAdmin: true`.
6. **Privilege Escalation Update**: Authenticated as `alice`, `update(/users/alice)` adding `role: "admin"`.
7. **Immutable Field Tampering**: Authenticated as `alice`, `update(/users/alice)` modifying `ownerId` or `createdAt`.
8. **Client Timestamp Forgery**: Authenticated as `alice`, `create(/users/alice)` with hardcoded client timestamp instead of `request.time`.
9. **ID Poisoning**: Authenticated as `alice`, `create(/users/alice/buckets/../../../evil)` or a 200-char invalid bucket ID.
10. **Unbounded Array / Resource Exhaustion**: Authenticated as `alice`, `update(/users/alice/buckets/meals)` with `entries.size() > 500` or `timeZone.size() > 64`.
11. **Orphaned Bucket Write**: Authenticated as `alice`, `create(/users/alice/buckets/meals)` when `/users/alice` does not exist.
12. **Blanket Collection Scraping**: Authenticated as `bob`, `list(/users)` or `list(/ai_allowlist)` attempting to enumerate registered or allowlisted emails.
13. **Non-Owner AI Allowlist Escalation**: Authenticated as `bob@example.com` (verified), attempting `create(/ai_allowlist/<hash>)` or `get(/ai_allowlist/<aliceHash>)` to grant self AI access or enumerate others' emails.
14. **Unverified Owner Email Spoof**: Authenticated with `email: "erncobn@gmail.com"` and `email_verified: false`, attempting `create(/ai_allowlist/<hash>)`.
