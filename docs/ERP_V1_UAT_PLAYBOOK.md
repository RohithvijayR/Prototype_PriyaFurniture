# Priya Furniture ERP V1 — UAT Playbook & Operations Guide

This playbook documents the actual implemented business workflows, role-based access accounts, User Acceptance Testing (UAT) scenarios, and V1 operational boundaries for **Priya Furniture ERP V1**.

---

## 1. End-to-End Business Workflows

### Workflow 1: Public Catalogue & Trusted Server Metadata
1. **Baseline Preservation:** All 59 baseline Priya Furniture factory models (`src/data/catalogue.ts` + `functions/src/catalogue/generatedCatalogue.ts`) remain permanently available as the base catalog.
2. **Admin Catalogue Management (`/admin/products`):**
   - Authorized Admin/Owner edits an existing model (name, description, customisation options, highlights, badge, availability, active flag) or adds a new model.
   - Changes persist in Firestore `/products/{id}` via `upsertAdminProduct` Cloud Function (Firestore client rules remain default-deny).
3. **Storefront Sync (`CatalogueContext` + `listPublicCatalogueOverrides`):**
   - Public storefront pages (`HomePage`, `CataloguePage`, `ProductDetailPage`, `QuoteRequestPage`) merge `/products` overrides over the 59 baseline items via the read-only callable `listPublicCatalogueOverrides`.
   - Deactivated models (`isActive: false`) are hidden from the public storefront and rejected by server-side quotation submission.
   - Newly added active models appear immediately on the storefront and can be added to quotation requests.
4. **Server-Side Pricing & Metadata Integrity (SEC-04):**
   - `submitQuotationRequest` resolves product metadata server-side by merging `/products` overrides onto `TRUSTED_CATALOGUE_BY_ID`, preventing client-side tampering with product names, codes, or availability while never exposing internal factory cost rates.

---

### Workflow 2: Customer-to-Sales (Enquiry → Quotation → Customer Approval → Order)
1. **Enquiry Intake (`/admin/enquiries`):**
   - Walk-in, phone, WhatsApp, or website enquiries are logged with customer contact details, product interest, and status (`new`, `contacted`, `quoted`, `converted`, `closed`).
2. **Enquiry → Quotation Conversion:**
   - Sales/Admin clicks **Convert to Quotation Request** on an open enquiry (`convertEnquiryToQuotation` transaction).
   - Server blocks duplicate conversion if `linkedQuotationId` already exists and blocks closed enquiries.
   - Creates `/quotationRequests/{id}` with `source: 'admin_enquiry'` and `enquiryId` linkage, updates enquiry status to `quoted`, and appends audit history.
   - Direct customer storefront submissions (`/quote-request`) enter `/quotationRequests` with `source: 'website'`.
3. **Quotation Preparation & Revision (`/admin/quotations`):**
   - Admin opens the quotation slide-over (or jumps directly via `/admin/quotations?quoteId=...`), prepares/revises formal unit rates, discount %, freight/packing, GST %, validity date, and terms.
   - Every pricing revision increments `versionNumber` (V1, V2, …) and preserves previous versions in `versions[]`.
   - Admin shares the formal quotation via Printable PDF, WhatsApp summary, or Email and records sent status (`awaiting_customer_approval`).
4. **Customer Portal Approval (`/account/quotations/:id`):**
   - Authenticated customer views the active formal quotation via `getCustomerQuotationSummary` (which strictly verifies `request.auth.uid === quotation.userId` and excludes `internalNotes`).
   - Customer clicks **Approve Quotation** or **Decline / Request Revision** (`respondToQuotation`), optionally attaching a confirmation or revision note.
   - Decision, timestamp, and note are recorded on the quotation and active version, plus logged into internal notes for the Admin team.
5. **Quotation → Confirmed Sales Order:**
   - Once `approved`, Admin converts the quotation to a Sales Order (`convertQuotationToOrder` transaction).
   - Server prevents duplicate order creation (`convertedOrderId`), prevents mutating status away from `converted_to_order` afterwards, and automatically updates any linked Enquiry (`enquiryId`) to `converted`.

---

### Workflow 3: Order-to-Workshop (Confirmed Order → Job Card → Production → QC → Dispatch)
1. **Order Confirmation (`/admin/orders`):**
   - Confirmed orders carry quotation reference, customer/organisation details, line items, expected delivery date, assigned supervisor, advance paid, and status timeline.
2. **Manufacturing Job Card Issuance (`/admin/manufacturing`):**
   - Production supervisor selects a confirmed order (and specific line item if multi-item) and issues a Manufacturing Job Card (`upsertAdminJobCard`).
   - Server verifies the linked order exists and is not `cancelled` or `delivered`, and blocks duplicate active job cards for the same `orderId + productCode` (`ALREADY_EXISTS`).
3. **Automatic Order Lifecycle Synchronization:**
   - As job cards move through workshop stages (`queued` → `cutting_welding` → `upholstery_assembly` → `quality_check` → `completed`), the server recalculates aggregate order progress and automatically advances the parent Order status:
     - Any card in fabrication/upholstery → Order `in_production`
     - All cards at QC or completed (with ≥1 in QC) → Order `quality_check`
     - All cards completed → Order `ready_for_dispatch`
   - Automatic sync never regresses an order already marked `dispatched`, `delivered`, or `cancelled`, and records an audit entry on `order.timeline`.
4. **Dispatch & Delivery:**
   - Admin marks the ready order `dispatched` and `delivered` in `/admin/orders` with dispatch notes/dates.

---

### Workflow 4: Finance (Order → Proforma → GST Tax Invoice → Payments → Ledger & Reports)
1. **Proforma Invoice Issuance (`/admin/billing`):**
   - Admin issues a Proforma Invoice (`PF-PI-...`) against an order for advance collection (`createAdminInvoice` transaction).
   - Server prevents duplicate active Proforma invoices for the same order and blocks creating a Proforma after a final GST Tax Invoice already exists.
2. **Upgrade Proforma → Final GST Tax Invoice:**
   - Admin clicks **Upgrade to GST Tax Invoice** on an active Proforma (or creates a `tax_invoice` directly for an order).
   - Server atomically creates the GST Tax Invoice (`PF-INV-...`), links `proformaInvoiceId`, carries forward verified advance payments from the Proforma without creating duplicate transactions, and stamps the historical Proforma with `supersededByInvoiceId` and `supersededByInvoiceNumber`.
3. **Payment & Advance Tracking:**
   - `recordAdminInvoicePayment` validates payment mode, amount, and date.
   - Server rejects payments on superseded Proformas (`FAILED_PRECONDITION`) and rejects overpayments exceeding `balanceDueInr`.
   - Each verified payment updates `amountPaidInr`, `balanceDueInr`, invoice status (`issued` → `partially_paid` → `paid`), and syncs the parent order's `advancePaidInr` and `balanceDueInr`.
4. **Single-Source Accounting & Reports (`/admin/accounting`, `/admin/reports`, `/admin/dashboard`):**
   - Superseded Proformas are preserved in Billing history for audit traceability (`Upgraded → PF-INV-...` badge) but excluded from Dashboard revenue, Billing KPIs, Accounting Receivables summary, and Reports totals.
   - GST Taxable Value and GST Tax Liability in `/admin/reports` are computed strictly from active `tax_invoice` documents (never Proformas or cancelled invoices).

---

## 2. Required Accounts & RBAC Permission Matrix

All admin/staff roles are enforced via **Firebase Custom Claims** (`role`, `permissions`) verified on every Cloud Function call. Never grant admin privileges solely via client-side state.

| Role | Typical Person | Modules Accessible | Key Permissions |
| :--- | :--- | :--- | :--- |
| **`owner`** | Business Proprietor (Priya Furniture) | All 15 modules (full access) | All permissions including `settings.manage`, `users.manage`, `reports.view`, `accounting.manage`, `quotations.approve`, `billing.create`, `manufacturing.manage` |
| **`admin`** | Factory / Operations Manager | All operational modules (14–15 modules) | Customers, Enquiries, Quotations (prepare/approve), Orders, Manufacturing, Inventory, Billing, Accounting, Reports, Products, Content, Communications |
| **`sales`** | Sales Executive / Showroom Coordinator | Dashboard, Customers, Enquiries, Quotations, Products (view), Communications | `enquiries.manage`, `customers.read/write`, `quotations.create/update` (cannot alter business settings or user roles) |
| **`staff`** | Workshop Supervisor / Storekeeper | Dashboard, Orders (view/assigned), Manufacturing, Inventory | `manufacturing.manage`, `inventory.adjust`, `orders.read` |
| **`customer`** | B2B Salon / Spa / Clinic Buyer | Public Storefront + Customer Account (`/account`, `/account/quotations/:id`) | Submit quote requests, view own quotations (no internal notes), approve/decline own quotations |

### Pre-UAT Account Provisioning Checklist
1. Create **1 Owner account** with Firebase custom claim `{ role: "owner" }`.
2. Create **1 Sales Staff account** with custom claim `{ role: "sales" }`.
3. Create **1 Workshop Staff account** with custom claim `{ role: "staff" }`.
4. Create **1 Customer test account** (standard email/password sign-up on storefront, no admin claim).

---

## 3. Realistic UAT Test Scenarios

### UAT-01: Admin Product Edit & Addition Reflects on Storefront
- **Actor:** Owner / Admin → Customer
- **Steps:**
  1. Open `/admin/products` and confirm all 59 baseline models are listed.
  2. Edit an existing model (e.g., update description/highlights/availability) and save.
  3. Add 1 new active test product (e.g., `PF-UAT-901`) and save.
  4. Open `/catalogue` and `/product/pf-uat-901` in a public/customer session.
  5. Submit a quote request containing both an existing model and `PF-UAT-901`.
  6. Deactivate `PF-UAT-901` (`isActive: false`) in `/admin/products` and refresh `/catalogue`.
- **Expected Result:** Edits and `PF-UAT-901` appear on the storefront; quote submission succeeds with server-resolved metadata; after deactivation, `PF-UAT-901` disappears from `/catalogue` and cannot be submitted in new quotes.

### UAT-02: Enquiry → Quotation → Revision → Customer Approval → Order
- **Actor:** Sales → Customer → Owner/Admin
- **Steps:**
  1. Log a new enquiry in `/admin/enquiries` for a customer who has a Customer Portal account.
  2. Click **Convert to Quotation Request**; confirm navigation/link to `/admin/quotations?quoteId=...`.
  3. Attempt to convert the same enquiry a second time (button should show linked quote; backend must reject duplicate conversion).
  4. Prepare Quotation V1 with unit pricing + 18% GST and save; then create Revision V2 with a 5% discount and mark as sent (`awaiting_customer_approval`).
  5. Sign in as the customer, open `/account/quotations/:id`, verify V2 totals are visible and internal Admin notes are NOT visible, and click **Approve Quotation** with a note.
  6. Return to `/admin/quotations`, verify status is `approved` with customer approval note logged, and click **Convert to Order**.
- **Expected Result:** Order is created once; quotation status locks at `converted_to_order`; original enquiry automatically updates to `converted`; V1 and V2 pricing history remain preserved.

### UAT-03: Order → Manufacturing Job Cards → Automatic Stage Roll-Up
- **Actor:** Workshop Staff / Admin
- **Steps:**
  1. Open `/admin/manufacturing` and issue a Job Card for a confirmed Order line item.
  2. Attempt to issue a second Job Card for the same Order + same `productCode`.
  3. Advance Job Card from `queued` → `cutting_welding` → `quality_check` → `completed`.
  4. Inspect the parent Order in `/admin/orders` after each stage change.
- **Expected Result:** Duplicate job card for the same `orderId + productCode` is blocked; parent Order automatically progresses `confirmed` → `in_production` → `quality_check` → `ready_for_dispatch` with timeline audit entries.

### UAT-04: Proforma → Advance Payment → Upgrade to GST Tax Invoice → Settlement
- **Actor:** Owner / Admin
- **Steps:**
  1. In `/admin/billing`, generate a **Proforma Invoice** for the confirmed Order.
  2. Record a partial advance payment (e.g., 40% via UPI/NEFT) on the Proforma.
  3. Verify attempting to record a payment larger than `balanceDueInr` is rejected.
  4. Click **Upgrade to GST Tax Invoice** on the Proforma.
  5. Verify the old Proforma shows `Upgraded → PF-INV-...` and attempting to record a new payment on the superseded Proforma is blocked.
  6. Record the remaining 60% balance payment on the GST Tax Invoice.
  7. Check KPI totals across `/admin/dashboard`, `/admin/billing`, `/admin/accounting`, and `/admin/reports`.
- **Expected Result:** Advance payment carries forward cleanly to the GST Tax Invoice with zero double-counting; superseded Proforma is excluded from revenue/receivables/GST totals; GST reports reflect only the active `tax_invoice`.

### UAT-05: Owner Dashboard Actionable Alerts & Deep Links
- **Actor:** Owner
- **Steps:**
  1. Open `/admin/dashboard`.
  2. Click each pending operational alert card (New Enquiries, Pending Quotations, Approved Quotes Ready for Order, Low Stock Items, Urgent Job Cards, Open Receivables, Pending Payables).
- **Expected Result:** Each alert navigates directly to the corresponding module with the matching filter pre-applied (`?status=new`, `?status=submitted`, `?status=approved`, `?lowStock=1`, `?urgent=1`, `?status=open`, `?status=pending`).

### UAT-06: Role Isolation & Negative Security Checks
- **Actor:** Sales, Staff, Customer
- **Steps:**
  1. Sign in as `customer` and attempt to navigate to `/admin/dashboard`.
  2. Sign in as `sales` and verify Settings / Users / Billing mutation actions are restricted.
  3. Sign in as `customer` and attempt to open another customer's quotation URL.
- **Expected Result:** Customer is blocked from `/admin/*`; unauthorized callable mutations return `permission-denied`; customer cannot view another user's quotation.

---

## 4. Known V1 Limitations & Manual Operational Processes

1. **Deployment Prerequisites (Before Live UAT):**
   - Deploy Cloud Functions (`functions/`) to region `asia-south1` including newly added callables (`listPublicCatalogueOverrides`, `convertEnquiryToQuotation`, `getCustomerQuotationSummary`, `respondToQuotation`).
   - Provision Firebase Secret Manager secret `QUOTATION_RATE_LIMIT_SALT` for `submitQuotationRequest`.
   - Assign Firebase Auth custom claims (`owner`, `admin`, `sales`, `staff`) for staff test accounts.
   - Configure production/preview `VITE_FIREBASE_*` and `VITE_FIREBASE_APP_CHECK_SITE_KEY` environment variables (App Check fails closed in production and preview).
2. **Customer Portal Approval Matching:**
   - Customer self-service quotation approval (`/account/quotations/:id`) requires the quotation to have a `userId` matching the signed-in customer's Firebase UID (automatically populated on website submissions; for offline enquiries converted by Admin, Admin can still approve/decline on the customer's behalf after receiving written/WhatsApp confirmation).
3. **Outbound Communications (WhatsApp & Email):**
   - Quotation, invoice, and follow-up messages launch pre-filled WhatsApp / `mailto:` drafts and printable PDF documents rather than automated SMTP/WhatsApp Business API dispatch.
4. **Bank & GST Portal Filing:**
   - Payment receipts and supplier payables are recorded manually with UTR/reference numbers; automated bank feed sync and direct GSTN/e-Invoice API filing are out of scope for V1 (CSV exports and GST summaries are provided in `/admin/accounting` and `/admin/reports`).
5. **Inventory Stock Deductions:**
   - Stock reservations and consumption against Manufacturing Job Cards are recorded via stock movement adjustments in `/admin/inventory` rather than automatic Bill-of-Materials (BOM) deduction in V1.
