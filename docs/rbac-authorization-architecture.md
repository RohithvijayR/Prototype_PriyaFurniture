# Priya Furniture ERP — Role & Permission Architecture (Phase 2.5.2)

This document defines the role-based access control (RBAC) architecture, Firebase Custom Claims integration, trusted backend role assignment contract, and Firestore Security Rules patterns for the Priya Furniture ERP.

> **Status Distinction (Implemented vs. Requires Backend Deployment):**
> - **Implemented in Phase 2.5.2 (Client & Security Architecture):** Centralized role definitions, typed permission catalogue, explicit role-permission mappings, fail-closed Firebase Custom Claims parsing (`user.getIdTokenResult`), `AuthorizationContext`, `PermissionGate` UI helper, `AdminProtectedRoute` claims-based enforcement, trusted backend TypeScript contract, and unit/regression test suites.
> - **Requires Future Backend Deployment:** A trusted server runtime (Firebase Cloud Functions 2nd Gen + Firebase Admin SDK) to issue/revoke Custom Claims, audit privileged changes, and activate future ERP Firestore Security Rules once operational modules are built.

---

## 1. Core Authorization Principles

1. **Authentication is not authorization:** Signing in with Firebase Auth proves identity (`uid`), not internal ERP authority.
2. **Frontend guards are UX, not security:** Route protection (`AdminProtectedRoute`) and UI helpers (`PermissionGate`) improve usability and fail closed in the browser, but Firestore Security Rules and trusted server code are the sole security enforcement boundaries.
3. **No Firestore profile trust for privilege:** `users/{uid}.role` is strictly informational/organizational metadata and is **never** trusted on its own to grant admin or staff access.
4. **No browser-side privilege escalation:** No hardcoded admin passwords, `localStorage`/`sessionStorage` flags, URL query overrides, or client-side role mutations exist.
5. **Fail closed everywhere:** Missing, unknown, malformed, stale, revoked, or unverified claims always resolve to zero internal ERP permissions and deny entry to `/admin/*`.
6. **Strict customer separation:** `customer` accounts carry zero internal ERP permissions and are limited strictly to their own storefront profile and own quotation history via UID ownership.

---

## 2. Role Architecture (`src/auth/roles.ts`)

| Role | Label | Authority Rank | Internal ERP Workspace | Intended Scope |
| :--- | :--- | :---: | :---: | :--- |
| `owner` | Owner | `100` | Yes | Highest organizational authority; includes role governance (`roles.manage`) and full ledger management (`accounting.manage`). |
| `admin` | Administrator | `70` | Yes | Operational, commercial, billing, user, and settings administration; explicitly excludes owner-only governance (`roles.manage`) and full accounting management (`accounting.manage`). |
| `staff` | Staff | `40` | Yes | Day-to-day customer lookup, quotation drafting/updates, catalogue viewing, inventory adjustments, and manufacturing operations. |
| `customer` | Customer | `10` | **No** | Public storefront, self-service profile, and own quotation tracking only. |

**Extensibility:** All role strings and metadata are centralized in `src/auth/roles.ts`. Adding future roles (e.g., `sales_manager`, `accountant`, `workshop_lead`) requires updating only `src/auth/roles.ts` and `src/auth/permissions.ts`.

---

## 3. Permission Catalogue & Role-Permission Matrix (`src/auth/permissions.ts`)

| Domain | Permission Identifier | `owner` | `admin` | `staff` | `customer` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Customers | `customers.read` | Yes | Yes | Yes | No |
| Customers | `customers.manage` | Yes | Yes | No | No |
| Quotations | `quotations.read` | Yes | Yes | Yes | No |
| Quotations | `quotations.create` | Yes | Yes | Yes | No |
| Quotations | `quotations.update` | Yes | Yes | Yes | No |
| Quotations | `quotations.approve` | Yes | Yes | No | No |
| Products | `products.read` | Yes | Yes | Yes | No |
| Products | `products.create` | Yes | Yes | No | No |
| Products | `products.update` | Yes | Yes | No | No |
| Inventory | `inventory.read` | Yes | Yes | Yes | No |
| Inventory | `inventory.adjust` | Yes | Yes | Yes | No |
| Manufacturing | `manufacturing.read` | Yes | Yes | Yes | No |
| Manufacturing | `manufacturing.manage` | Yes | Yes | Yes | No |
| Billing | `billing.read` | Yes | Yes | No | No |
| Billing | `billing.create` | Yes | Yes | No | No |
| Accounting | `accounting.read` | Yes | Yes | No | No |
| Accounting | `accounting.manage` | Yes | No | No | No |
| Administration | `users.manage` | Yes | Yes | No | No |
| Administration | `roles.manage` | Yes | No | No | No |
| Administration | `settings.manage` | Yes | Yes | No | No |

---

## 4. Firebase Custom Claims Contract (`src/auth/claims.ts`)

Custom claims are embedded in the signed Firebase Auth ID token by a trusted backend using `admin.auth().setCustomUserClaims(uid, payload)`:

```json
{
  "role": "owner",
  "status": "active",
  "claimsVersion": 1
}
```

Optional fine-grained permission grants (for internal roles only):

```json
{
  "role": "staff",
  "permissions": ["billing.read"],
  "status": "active",
  "claimsVersion": 1
}
```

### Fail-Closed Validation Rules
- Missing `role` claim → `claimsStatus: 'missing'`, `permissions: []`.
- Unknown or non-string `role` → `claimsStatus: 'invalid'`, `permissions: []`.
- Present `status` claim with any value other than `'active'` (e.g., `'suspended'`, `'inactive'`) → `claimsStatus: 'invalid'`, `permissions: []`.
- Malformed `permissions` (non-array or non-string entries) or malformed `claimsVersion` (non-integer or `< 1`) → `claimsStatus: 'invalid'`, `permissions: []`.
- Any internal permissions attached to `role: 'customer'` → `claimsStatus: 'invalid'`, `permissions: []`.
- Raw JWT strings (`tokenResult.token`) are never returned, stored in React state, or rendered in the UI.

### Claim Refresh Behavior (`src/contexts/AuthorizationContext.tsx`)
1. On sign-in and session restoration, `AuthorizationProvider` reads verified claims via `user.getIdTokenResult(false)`.
2. `AuthorizationProvider` subscribes to Firebase `onIdTokenChanged` so automatic hourly token renewals and forced refreshes immediately update role/permission state.
3. After a trusted server assigns or revokes claims, the client calls `refreshClaims()` (which invokes `user.getIdTokenResult(true)`) to force-fetch a fresh ID token immediately without requiring a full logout.

---

## 5. Trusted Role Assignment Architecture (`src/auth/roleAssignmentContract.ts`)

### Current Status
- **Not yet deployed:** This application is hosted as a static React + Vite SPA on GitHub Pages and uses only the Firebase Client SDK.
- Calling `trustedRoleAssignmentService` in the current environment throws `TrustedBackendUnavailableError` (`TRUSTED_BACKEND_REQUIRED`) — there is no client-side fallback.

### Required Trusted Backend Workflow (Future Deployment)
When deploying Firebase Cloud Functions (2nd Gen) with the Firebase Admin SDK:
1. **Verify Caller Token:** Validate the `Authorization: Bearer <ID_TOKEN>` header with `admin.auth().verifyIdToken(token, /* checkRevoked */ true)`.
2. **Authorize Caller:**
   - Assigning/revoking `owner` or `admin` roles or changing `roles.manage`: require `caller.role === 'owner'`.
   - Assigning/revoking `staff` role: require `caller.role === 'owner'` or (`caller.role === 'admin'` with `users.manage`).
   - Block self-escalation and prevent removing the last remaining `owner`.
3. **Apply Claims & Revoke Stale Tokens:**
   - Call `admin.auth().setCustomUserClaims(targetUid, nextClaims)`.
   - On role revocation or downgrade, call `admin.auth().revokeRefreshTokens(targetUid)` to invalidate existing sessions promptly.
4. **Synchronize Mirror & Write Audit Log:**
   - Mirror display metadata to `users/{targetUid}` via Admin SDK if needed for staff directory display.
   - Write an immutable record to a server-only `/roleAuditLogs/{auditId}` collection (`allow read, write: if false` to all clients).

---

## 6. Firestore Security Rules Patterns (Future ERP Collections)

**Phase 2.5.2 Impact on `firestore.rules`:** None. Existing customer `users/{uid}`, `quotationRequests/{id}`, locked `/products`, `/categories`, `/settings`, `/quoteRequests`, and `/quotationRequests/{id}/internalNotes` rules remain unchanged and strictly enforced.

When future ERP operational phases enable administrative Firestore reads/writes, rules MUST verify custom claims directly from `request.auth.token` (never from `get(/databases/.../users/$(uid)).data.role` alone):

```cel
// Reusable Custom Claim Helpers for Future ERP Rules (Reference Patterns Only)
function hasVerifiedClaimRole(role) {
  return request.auth != null
    && request.auth.token.role == role
    && (!('status' in request.auth.token) || request.auth.token.status == 'active');
}

function isErpOwner() {
  return hasVerifiedClaimRole('owner');
}

function isErpAdminOrOwner() {
  return isErpOwner() || hasVerifiedClaimRole('admin');
}

function isErpInternal() {
  return isErpAdminOrOwner() || hasVerifiedClaimRole('staff');
}

function hasClaimPermission(perm) {
  return request.auth != null
    && (!('status' in request.auth.token) || request.auth.token.status == 'active')
    && (
      request.auth.token.role == 'owner'
      || ('permissions' in request.auth.token && perm in request.auth.token.permissions)
    );
}
```

### Documented Enforcement Patterns by Category
1. **Customer Ownership (`/users/{uid}`, `/quotationRequests/{id}`):**
   - Customers may only `get`/`list` documents where `resource.data.userId == request.auth.uid` (or `userId == request.auth.uid`), with strict field allowlists and immutable `role` / `accountStatus` / `status`.
2. **Staff Operational Enforcement (e.g., `/inventory/{itemId}`, `/manufacturingOrders/{orderId}`):**
   - `allow read`: `isErpInternal()`
   - `allow create, update`: `isErpInternal()` plus strict field-allowlist validation and immutable audit fields (`createdAt`, `createdBy`).
   - `allow delete`: `false` (prefer soft archival flags over destructive deletion).
3. **Admin-Only Operations (e.g., `/products/{productId}`, `/categories/{categoryId}`, `/settings/{settingId}`):**
   - Write access restricted to `isErpAdminOrOwner()` (never `staff` or `customer`).
4. **Owner-Only Operations (e.g., Role governance, full accounting closures):**
   - Restricted strictly to `isErpOwner()` and/or trusted server Cloud Functions.
5. **Restricted Fields & Subcollection Isolation:**
   - Sensitive internal fields (e.g., internal cost margins, sales desk review notes in `/quotationRequests/{id}/internalNotes/{noteId}`) remain physically isolated from customer-readable documents so customers can never read them via `get`/`list`.
6. **Read vs. Write Separation:**
   - Example: `staff` may read `customers` (`customers.read`) without write permission (`customers.manage`), and `admin` may read `accounting` (`accounting.read`) without mutating closed ledgers (`accounting.manage`).
7. **Server-Only Operations (e.g., `/roleAuditLogs/{id}`, Custom Claim mutations, order/invoice numbering):**
   - `allow read, write: if false;` in `firestore.rules`; performed exclusively via Firebase Admin SDK inside trusted Cloud Functions.

---

## 7. Current Environment Limitations & Manual Firebase Deployment Requirements

### Limitations in Current Environment
- No Firebase Cloud Functions backend or Firebase Admin SDK runtime is deployed in this static GitHub Pages SPA.
- Therefore, newly registered or existing customer accounts do **not** have internal ERP Custom Claims on their Firebase Auth ID tokens, and `/admin/*` intentionally remains inaccessible (fail-closed) until verified claims are issued via a trusted backend or Firebase Admin SDK script.
- Live server-side Custom Claims enforcement inside Cloud Functions cannot be executed in this static SPA environment and has not been claimed as tested.

### Manual Deployment Checklist (When Provisioning the Trusted Backend)
1. Upgrade the target Firebase project (`priyafurniture`) to the Blaze plan if deploying Cloud Functions (required by Firebase for Cloud Functions 2nd Gen).
2. Initialize a dedicated `functions/` package (Node.js + TypeScript + `firebase-admin` + `firebase-functions`) using the contracts defined in `src/auth/roleAssignmentContract.ts`.
3. Bootstrap the first `owner` account securely via a one-time audited Admin SDK script (never hardcoded in the web client).
4. Deploy Cloud Functions (`firebase deploy --only functions`) for `assignRole`, `revokeRole`, and `updatePermissions` with audit logging to `/roleAuditLogs`.
5. Only when operational ERP modules are ready in subsequent phases, update `firestore.rules` using the custom-claim patterns above, verify with `@firebase/eslint-plugin-security-rules` and Emulator/live tests, and publish rules in Firebase Console.
