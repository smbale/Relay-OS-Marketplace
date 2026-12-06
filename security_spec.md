# Relay Firestore Security Specification

## 1. Data Invariants

1. **Strict Google Business Account Gate**: Every authenticated read or write MUST originate from a Google account with `request.auth.token.email_verified == true` and a non-consumer corporate domain (consumer domains such as `gmail.com`, `googlemail.com`, `yahoo.com`, `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `proton.me`, `protonmail.com`, etc. are strictly denied at the database layer).
2. **Master Gate Organization Isolation**: Subcollections under `/organizations/{orgId}` (`/dispatches/{dispatchId}`, `/payments/{paymentId}`, `/micropayments/{receiptId}`) verify parent organization existence via `get()`, enforce `parent.domain == authEmailDomain()`, and verify active membership via `exists(/organizations/{orgId}/members/{uid})`.
3. **PII Split-Collection Isolation**: Corporate email addresses are stored exclusively in `/users/{userId}/private/profile` and are readable/writable strictly by `request.auth.uid == userId && isBusinessAccount()`. Shared member records in `/organizations/{orgId}/members/{userId}` store zero PII.
4. **Immutable Ownership & Temporal Integrity**: `createdByUid`, `organizationDomain`, and `createdAt` are strictly immutable after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Terminal State Locking & Append-Only Micropayments**: Once a `DispatchRecord.state` reaches `'completed'` or `'canceled'`, or a `StripePaymentRecord.status` reaches `'succeeded'` or `'canceled'`, no further client mutations are allowed. `MicropaymentReceipt` documents (`MPP` / `x402`) are strictly append-only (`allow update: if false; allow delete: if false;`) with bounded per-call amounts (`0.001 <= amountUsd <= 25`).
6. **Atomicity & Referential Integrity**: Creating an `'escrow_intent'` `StripePaymentRecord` requires `existsAfter(/organizations/{orgId}/dispatches/{dispatchId})`.
7. **Zero Shadow Fields & Bounded Sizes**: Every `create` verifies both `hasAll(...)` and `hasOnly(...)`; every `update` uses action-based `incoming().diff(existing()).affectedKeys().hasOnly(...)` wrapped by `isValid[Entity](incoming())`. Every string has an explicit `.size()` bound and every path ID satisfies `isValidId()`.
8. **Secure List Queries**: Every `allow list` enforces `isBusinessAccount() && resource.data.organizationDomain == authEmailDomain() && resource.data.createdByUid == request.auth.uid` with zero `get()`/`exists()` calls inside `allow list`.

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Personal Consumer Gmail Bypass**: Authenticated user with `alice@gmail.com` (`email_verified: true`) attempts to create `/organizations/gmail-com`.
2. **Unverified Corporate Email Spoof**: Authenticated user with `cfo@acme.com` (`email_verified: false`) attempts to read `/users/{uid}/private/profile`.
3. **Cross-Tenant Organization Read**: Verified `bob@rival.com` attempts `get` on `/organizations/acme-com/dispatches/dsp-9050`.
4. **PII Blanket Read Attack**: Verified colleague `alice@acme.com` attempts `get` on `/users/bob-uid/private/profile`.
5. **Shadow Field Injection (Create)**: Verified `alice@acme.com` creates a `DispatchRecord` with extra ghost field `isAdminApproved: true`.
6. **Self-Assigned Privilege Escalation**: Verified `alice@acme.com` creates `/organizations/acme-com/members/{uid}` with `role: "admin"` instead of `"member"`.
7. **Identity Spoofing**: Verified `alice@acme.com` creates a `DispatchRecord` setting `createdByUid: "other-user-uid"`.
8. **Path ID Poisoning**: Verified `alice@acme.com` writes to `/organizations/acme-com/dispatches/invalid..id/poison` or a 200-char ID.
9. **Terminal State Resurrection**: Verified `alice@acme.com` updates a `completed` `DispatchRecord` back to `state: "working"`.
10. **Immutable Escrow Tampering**: Verified `alice@acme.com` updates `escrowUsd` or `createdByUid` on an existing `DispatchRecord`.
11. **Value Poisoning on Allowed Update Key**: Verified `alice@acme.com` updates `progressPct` to `"999999"` (wrong type) or `250` (out of range).
12. **Client-Forged Timestamp / Orphaned Escrow Payment**: Verified `alice@acme.com` creates a `StripePaymentRecord` with a backdated `createdAt` or non-existent `dispatchId`.
