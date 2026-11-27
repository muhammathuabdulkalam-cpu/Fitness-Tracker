# StrideForge Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Owner Isolation (PII & Private Health Data)**: Every document lives under `/users/{userId}` or a direct subcollection `/users/{userId}/{collection}/{docId}`. Only the authenticated, email-verified user whose `request.auth.uid == userId` can read, list, create, update, or delete documents in their tree.
2. **Master Gate**: Every subcollection `create`, `update`, and `delete` verifies that the parent `/users/{userId}` document exists (`exists(/databases/$(database)/documents/users/$(userId))`).
3. **Immutable Ownership & Timestamps**: `uid` / `userId` and `createdAt` can never be mutated after creation. `createdAt == request.time` on create; `updatedAt == request.time` on both create and update.
4. **Strict Key Allowlists & Size Bounds**: Every collection enforces `keys().hasAll(...) && keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update, with `.size()` bounds on every string and list.
5. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, `size <= 128`).
6. **Secure List Queries**: Every `allow list` verifies `isOwner(userId) && resource.data.userId == request.auth.uid` without `get()`/`exists()` cost amplification.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-User Read (PII Leak)**: User B reads `/users/userA` or `/users/userA/weights/w1`.
2. **Cross-User List Scraping**: User B queries `/users/userA/foodLogs`.
3. **Identity Spoofing on Create**: User A writes `/users/userA/steps/2026-11-26` with `userId: "userB"`.
4. **Shadow Field Injection on Profile**: User A creates `/users/userA` with extra ghost field `isAdmin: true`.
5. **Unverified Email Bypass**: Authenticated user with `email_verified: false` attempts to write `/users/userA`.
6. **Immutable `createdAt` Tampering**: User A updates `/users/userA/weights/w1` with modified `createdAt`.
7. **Client-Forged Timestamp**: User A creates `/users/userA/steps/2026-11-26` with past `updatedAt` instead of `request.time`.
8. **ID Poisoning**: User A writes `/users/userA/foodLogs/bad..id$%` or a 200-char doc ID.
9. **Resource Exhaustion (Oversized String)**: User A writes a 500-char `name` to `/users/userA` (`maxLength: 100`).
10. **Value Poisoning on Update**: User A updates `/users/userA` setting `age: "twenty-eight"` (wrong type).
11. **Unbounded Array Injection**: User A writes 150 step sessions into `/users/userA/steps/2026-11-26` (`max: 100`).
12. **Orphaned Subcollection Write**: User A writes `/users/userA/transformations/t1` before `/users/userA` parent profile exists.
