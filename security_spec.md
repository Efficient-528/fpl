# FPL Oracle Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **PII Isolation**: `users/{userId}`, `transferClaims/{claimId}`, and `payments/{paymentId}` all contain PII (`email`, `whatsappNumber`). Every `get` and `list` operation MUST restrict access strictly to the document owner (`uid == request.auth.uid` / `userId == request.auth.uid`) or a verified Admin (`dahagames72@gmail.com` with `email_verified == true`, or a verified admin user doc).
2. **Zero Self-Granted Pro / Zero Privilege Escalation**: A non-admin user MUST create their profile with `role: "manager"`, `isPro: false`, `proPlanName: null`, `proReceiptRef: null`, and is strictly forbidden from modifying `role`, `isPro`, `proPlanName`, or `proReceiptRef` during updates.
3. **Zero Fake Receipt Auto-Approval**: A non-admin user can ONLY create a `transferClaims/{claimId}` document with `userId == request.auth.uid`, `status == "pending_verification"`, `decisionNote == null`, `decidedAt == null`, and exact plan pricing (`1000` for `monthly`, `6500` for `season`). Non-admins can NEVER update or delete a transfer claim.
4. **Admin-Only Revenue Ledger**: Only a verified Admin can create, update, or delete `payments/{paymentId}` documents. Customers can read/list only their own receipts (`resource.data.userId == request.auth.uid`).
5. **Temporal Integrity & Immutability**: `createdAt` MUST equal `request.time` on create and remain immutable on update. `updatedAt` MUST equal `request.time` on create and update. `uid` / `userId` / `claimId` / `paymentId` are immutable after creation.
6. **Terminal State Locking**: Once a `transferClaims/{claimId}` document reaches `'confirmed'` or `'rejected'`, no non-admin can modify it; only verified Admin can correct states if necessary.
7. **Path & Size Hardening**: Every document ID path variable (`userId`, `claimId`, `paymentId`, `draftId`) MUST satisfy `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`). Every string field enforces strict `.size()` bounds.
8. **Saved Projected Squad Owner Isolation & Master Gate**: `/users/{userId}/savedSquads/{draftId}` MUST require parent `/users/{userId}` existence, strict owner match (`request.auth.uid == userId && incoming().userId == request.auth.uid`), bounded arrays (`picks.size() == 15`, `slotOverrides.size() <= 15`), immutable keys (`draftId`, `userId`, `fplManagerId`, `gameweek`, `createdAt`), and server-enforced timestamps (`request.time`). Listing subcollection drafts is denied by default.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Self-Admin Registration**: Non-admin creates `/users/{uid}` with `role: "admin"`.
2. **Self-Pro Registration**: Non-admin creates `/users/{uid}` with `isPro: true`.
3. **Pro Privilege Escalation on Update**: Non-admin updates `/users/{uid}` changing `isPro` from `false` to `true`.
4. **Shadow Ghost Field Injection**: Non-admin updates `/users/{uid}` adding undeclared field `isVerifiedAdmin: true`.
5. **Cross-User PII Read**: Non-admin `uidA` calls `get` or `list` on `/users/uidB` or unfiltered `/users`.
6. **Self-Approved Bank Transfer**: Non-admin creates `/transferClaims/FPLO-TRF-AAA111` with `status: "confirmed"`.
7. **Price Tampering**: Non-admin creates `/transferClaims/FPLO-TRF-AAA222` with `planId: "season"` and `amountNgn: 1`.
8. **Claim Status Override**: Non-admin updates own `/transferClaims/FPLO-TRF-AAA333` from `pending_verification` to `confirmed`.
9. **Spoofed Transfer Owner**: Non-admin `uidA` creates `/transferClaims/FPLO-TRF-AAA444` with `userId: "uidB"`.
10. **Forged Payment Receipt**: Non-admin creates `/payments/FPLO-FAKE-999` to inflate revenue or unlock Pro.
11. **Email Spoofing Attack**: Unverified account (`email_verified: false`) attempts admin action with email `dahagames72@gmail.com`.
12. **Timestamp / Oversized ID Poisoning**: Client submits a backdated `createdAt` (`!= request.time`) or a 200-char junk document ID with invalid characters.
13. **Cross-User Saved Squad Hijack**: `uidA` attempts to read, write, or delete `/users/uidB/savedSquads/gw30_123456` or injects an oversized `slotOverrides` array (> 15 entries) or ghost field.
