# Phase 2.5.3 — Staff Access Management & Trusted Role Provisioning Architecture & Deployment Guide

## 1. Architecture Overview

The Priya Furniture ERP frontend remains a static React + TypeScript + Vite SPA hosted on GitHub Pages (`/Prototype_PriyaFurniture/`). All privileged staff access operations execute exclusively in an independently deployable **Firebase Cloud Functions (2nd Gen)** backend under `functions/` using the **Firebase Admin SDK**.

### Separation of Responsibilities (`functions/src/`)

| Layer | File | Responsibility |
| --- | --- | --- |
| Entry points | `functions/src/index.ts`, `functions/src/callables/staffAccessCallables.ts` | Cloud Functions v2 `onCall` handlers (`provisionStaffAccess`, `assignStaffRole`, `revokeStaffAccess`, `setStaffAccountStatus`, `listStaffAccess`, `listRoleAuditLogs`) |
| Runtime config | `functions/src/config/firebase.ts` | Guarded Admin SDK initialization via Application Default Credentials (no service account keys) + named Firestore DB & region resolution |
| RBAC policy | `functions/src/rbac/policy.ts` | Authoritative roles (`owner`, `admin`, `staff`, `customer`), assignable staff roles (`admin`, `staff`), and 20-permission `ROLE_PERMISSIONS` matrix synchronized 1-to-1 with `src/auth/` |
| Claims sync | `functions/src/rbac/claimsSync.ts` | Builds canonical `ErpCustomClaimsPayload` exclusively from server-side role and status; fail-closed ID token claims parser |
| Auth verification | `functions/src/services/authVerifier.ts` | Verifies signed caller token, parses custom claims fail-closed, and cross-checks live Firebase Auth (`disabled`) + `/staffAccess/{uid}` (`accountStatus === 'active'`) |
| Authorization guard | `functions/src/services/authorizationGuard.ts` | Enforces owner/admin/staff/customer boundaries, self-modification blocks, and prohibition of `owner` assignment via callables |
| Service orchestrator | `functions/src/services/staffAccessService.ts` | Orchestrates provisioning, customer conversion approval checks, role transitions, revocation, suspension/reactivation, and audit logging |
| Persistence ports | `functions/src/services/ports.ts` | Firebase Admin Auth + Firestore adapters with atomic transaction lock for owner bootstrap |
| Audit logging | `functions/src/services/auditLogger.ts` | Append-only immutable writer to `/roleAuditLogs/{auditId}` for succeeded, denied, and failed operations with credential scrubbing |
| Validation & errors | `functions/src/utils/validation.ts`, `functions/src/utils/errors.ts` | Strict schema/UID/role/reason validation rejecting client-supplied permissions, and structured `HttpsError` mapping |
| Owner bootstrap | `functions/scripts/bootstrapOwner.ts` | Single-use, transaction-locked out-of-band CLI script for initial owner provisioning |

---

## 2. Role Assignment & Status Transition Restrictions

- **`owner`**:
  - May provision `admin` or `staff` (requires explicit `customerConversionApproval` if the target is an existing customer account).
  - May change roles between `admin` and `staff`.
  - May revoke internal access for `admin` or `staff`.
  - May suspend or reactivate `admin` or `staff`.
  - May view staff directory (`listStaffAccess`) and immutable audit logs (`listRoleAuditLogs`).
  - Cannot assign `owner` through callable functions; cannot modify, suspend, or revoke themselves or another `owner`.
- **`admin`**:
  - Holds `users.manage`, does **not** hold `roles.manage`.
  - May view the staff directory (`listStaffAccess`).
  - May suspend or reactivate **`staff` accounts only** (never `owner`, never peer `admin`, never self).
  - **Denied** from `provisionStaffAccess`, `assignStaffRole`, `revokeStaffAccess`, `listRoleAuditLogs`, and any role escalation.
- **`staff` & `customer`**:
  - Denied from all staff access management endpoints.
- **Unauthenticated / Suspended / Invalid Claims**:
  - Immediately rejected (`unauthenticated` or `permission-denied`) and recorded in `/roleAuditLogs`.

---

## 3. Token Refresh, Suspension & Revocation Behavior (Residual Risks)

Firebase Auth ID tokens (JWTs) are stateless and valid for up to **60 minutes** after issuance unless checked against revocation state or backend records.

### Mitigations Implemented
1. **Claim Stripping on Suspension & Revocation**:
   - **Suspension** sets custom claims to `{ role: 'customer', status: 'suspended', claimsVersion: 1 }` (removing all internal role/permission claims) and calls `admin.auth().revokeRefreshTokens(targetUid)`.
   - **Revocation** sets custom claims to `{ role: 'customer', status: 'active', claimsVersion: 1 }` and calls `admin.auth().revokeRefreshTokens(targetUid)`.
   - **Role Change** updates claims and calls `admin.auth().revokeRefreshTokens(targetUid)` so downgraded users cannot renew stale privileges.
2. **Immediate Backend Enforcement**:
   - Every Cloud Function verifies **both** the signed token claims **and** live Firebase Auth (`userRecord.disabled`) + authoritative Firestore `/staffAccess/{uid}` (`accountStatus === 'active'` and matching `role`).
   - Consequently, a suspended or revoked user carrying an unexpired cached JWT is **immediately blocked** on all privileged Cloud Functions.
3. **Frontend Token Synchronization**:
   - `AuthorizationContext` subscribes to `onIdTokenChanged` and exposes `refreshClaims()` (`getIdTokenResult(true)`), surfacing a **Refresh Claims / Refresh Access Status** control in the admin UI.
   - Because suspended claims carry `status: 'suspended'`, frontend `parseVerifiedCustomClaims` fails closed immediately upon token refresh.

### Residual Risk & Operational Guidance
- **Client UI cache window**: Until the suspended user's browser refreshes its ID token (up to 60 minutes if they do not reload or call `refreshClaims()`), client-side route guards alone could still see the old JWT claims.
- **Why this does not bypass data security**: All privileged collections (`/staffAccess`, `/roleAuditLogs`, `/systemBootstrap`) are **default-deny for all client SDK reads/writes**, and every Cloud Function performs a live Firestore + Auth status check before executing. Future Firestore rules for operational ERP collections should either route mutations through Cloud Functions or add `exists(/databases/$(database)/documents/staffAccess/$(request.auth.uid))` active-status checks where instant revocation is required.

---

## 4. Secure Initial Owner Bootstrap Procedure

Initial `owner` privileges can **never** be created via public registration, frontend forms, hardcoded UIDs/secrets, or first-user auto-promotion.

### Prerequisites
1. The designated owner has created a verified account in Firebase Authentication (e.g., via `/register` or Firebase Console) and you have confirmed their exact **Firebase Auth UID**.
2. Your operator workstation is authenticated via Application Default Credentials (ADC) with least-privilege IAM roles (never commit service account JSON keys to the repository):
   ```bash
   gcloud auth application-default login
   gcloud config set project <YOUR_FIREBASE_PROJECT_ID>
   ```
3. `firestore.rules` is deployed so `/systemBootstrap`, `/staffAccess`, and `/roleAuditLogs` are locked to clients.

### Execution
```bash
cd functions
npm install
FIRESTORE_DATABASE_ID="<YOUR_DB_ID_OR_EMPTY_FOR_DEFAULT>" \
npm run bootstrap:owner -- \
  --uid="<OWNER_FIREBASE_AUTH_UID>" \
  --reason="Initial Priya Furniture ERP owner bootstrap" \
  --confirm-initial-owner
```

### Replay Protection & Verification
- `bootstrapOwner.ts` runs an **atomic Firestore transaction** creating `/systemBootstrap/owner_bootstrap`.
- If `/systemBootstrap/owner_bootstrap` already exists, the script **fails closed** with `BOOTSTRAP_ALREADY_COMPLETED` and logs a `denied` audit record. It cannot be replayed.
- After completion, the owner clicks **Refresh Access Status** (or signs out and back in) to receive the newly signed `{ role: 'owner', status: 'active', claimsVersion: 1 }` ID token.

---

## 5. Required Firebase Services & IAM Permissions

### Required Services
- **Firebase Authentication** (Email/Password and/or Google provider enabled).
- **Cloud Firestore** (standard `(default)` or named database configured via `FIRESTORE_DATABASE_ID`).
- **Cloud Functions for Firebase (2nd Gen)** — requires the Firebase **Blaze (pay-as-you-go)** plan (Cloud Run, Cloud Build, and Artifact Registry APIs enabled automatically on first deploy).

### Least-Privilege IAM Permissions
Do **not** grant broad `Owner` or `Editor` roles to runtime service accounts:
- **Cloud Functions runtime service account**:
  - `roles/firebaseauth.admin` (required for `getUser`, `setCustomUserClaims`, `revokeRefreshTokens`)
  - `roles/datastore.user` (required for server-side reads/writes on `/staffAccess`, `/roleAuditLogs`, `/users`, `/quotationRequests`)
- **Operator running `bootstrapOwner.ts` once**:
  - Temporary `roles/firebaseauth.admin` + `roles/datastore.user`, removed once bootstrap is complete.

---

## 6. Local Development, Emulator Testing & Independent Production Deployment

### 1. Local Build & Automated Unit/Security Suite
```bash
cd functions
npm install
npm run lint
npm run build
npm test
```

### 2. Firebase Auth Emulator Test (No Java Required)
Runs real Firebase Admin SDK `createUser`, `setCustomUserClaims`, `getUser`, and `revokeRefreshTokens` against the local Firebase Auth Emulator:
```bash
cd functions
npm run test:auth-emulator
```

### 3. Full Firebase Emulator Suite (`auth` + `firestore` + `functions`)
Requires **Java 11+** (recommended: OpenJDK 21 LTS headless JRE — e.g. `sudo apt-get install -y openjdk-21-jre-headless` on Ubuntu/Debian or `brew install --cask temurin@21` on macOS) for the Cloud Firestore Emulator:
```bash
# Terminal 1: Start all emulators
firebase emulators:start --project demo-priya-furniture

# Or run the automated full-stack emulator test suite (builds functions + runs Auth, Firestore, Functions & Rules tests):
cd functions
npm run test:emulator
```
To test the React frontend locally against the emulators, copy `.env.example` to `.env.local` and set:
```bash
VITE_USE_FIREBASE_EMULATORS="true"
VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT="5001"
```

### 4. Independent Production Deployment (Do NOT Run Without Explicit Approval)
The backend deploys independently of GitHub Pages static hosting:
```bash
# 1. Link your Firebase project locally (do NOT commit .firebaserc)
cp .firebaserc.example .firebaserc
# Edit .firebaserc with your Firebase Project ID

# 2. Configure optional functions/.env (non-secret runtime region & database ID)
cp functions/.env.example functions/.env

# 3. Deploy Firestore rules, indexes, and Cloud Functions
firebase deploy --only firestore:rules,firestore:indexes,functions
```
GitHub Pages continues deploying only the static Vite bundle (`./dist`) via `.github/workflows/deploy.yml` with zero Admin SDK code or secrets in the browser bundle.

---

## 7. Atomicity, App Check Rollout, Rollback & Monitoring

### Atomicity & Cross-System Consistency
- **Within Firestore (ACID Atomic)**: Every staff access mutation (`provisionStaffAccess`, `assignStaffRole`, `revokeStaffAccess`, `setStaffAccountStatus`) and `bootstrapOwner.ts` commits `/staffAccess/{uid}`, append-only `/roleAuditLogs/{auditId}`, and conditional `/users/{uid}` mirror updates inside a single `db.runTransaction(...)`.
- **Across Firebase Auth ↔ Firestore**: Firebase Auth custom claims and Firestore do not share a distributed two-phase commit:
  - On **privilege grants/changes** (`provisionStaffAccess`, `assignStaffRole`, reactivation), if the atomic Firestore transaction fails after `setCustomUserClaims`, the backend performs a best-effort rollback of Auth custom claims back to the user's prior snapshot and logs a `failed` audit record with `authClaimsRolledBack`.
  - On **privilege removals** (`revokeStaffAccess`, suspension), Auth claims are stripped and refresh tokens revoked first; if the Firestore transaction fails afterward, Auth privileges are **never re-granted** (fail-closed toward least privilege), and a `failed` audit entry records `authClaimsStrippedFailClosed: true`.

### Safe Staged App Check Rollout (Do Not Enforce Blindly)
App Check is **not currently enforced** on `staffAccessCallables.ts` (`enforceAppCheck` defaults to `false`) and `firebase/app-check` is not yet initialized in `src/lib/firebase/client.ts`. Follow this staged rollout to avoid locking out legitimate users or local testing:
1. **Register Provider**: Enable **reCAPTCHA Enterprise** (preferred) or **reCAPTCHA v3** in Firebase Console → App Check for the web app, allowing your GitHub Pages origin (`https://<org>.github.io`) and local dev origins.
2. **Initialize Web Client SDK**: Add `initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true })` in `src/lib/firebase/client.ts`, gated by an explicit `VITE_FIREBASE_APP_CHECK_SITE_KEY` environment variable, plus `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` strictly in non-production local builds.
3. **Monitor First**: Deploy the updated frontend and inspect Firebase Console → App Check metrics until verified request percentage approaches ~100% across legitimate sessions.
4. **Enforce**: Set `enforceAppCheck: true` in `CALLABLE_OPTIONS` (`functions/src/callables/staffAccessCallables.ts`), register debug tokens for automated CI/emulator tests, and redeploy Cloud Functions.

### Rollback & Incident Monitoring
- **Cloud Functions rollback**: Re-deploy the previous verified git tag (`firebase deploy --only functions`) or route traffic back to the prior Cloud Run revision in Google Cloud Console → Cloud Run.
- **Firestore rules rollback**: Use Firebase Console → Firestore → Rules → Version History to restore the previous release immediately.
- **Monitoring & Alerts**:
  - Enable Google Cloud Billing budget alerts (50%, 80%, 100%) on the Blaze project.
  - Enable Cloud Audit Logs (Data Access + Admin Activity) for Firestore and Identity Platform / Firebase Auth.
  - Monitor Cloud Logging for spikes in `permission-denied`, `ACTOR_INACTIVE`, `BOOTSTRAP_ALREADY_COMPLETED`, `authClaimsRolledBack`, and `authClaimsStrippedFailClosed` events.
  - Verify `VITE_FIREBASE_FUNCTIONS_REGION` in GitHub Repository Variables matches `FUNCTIONS_REGION` in `functions/.env`.

