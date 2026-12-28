import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminFirestore } from '../config/firebase';
import { roleHasPermission, type ErpPermission } from '../rbac/policy';
import type {
  AdminAccountingSummary,
  AdminInventoryItemRecord,
  AdminInvoiceRecord,
  AdminJobCardRecord,
  AdminLedgerEntryRecord,
  AdjustAdminInventoryStockInput,
  CreateAdminInvoiceInput,
  InventoryCategory,
  InventoryMovementEntry,
  InvoicePaymentEntry,
  InvoiceSource,
  InvoiceStatus,
  InvoiceType,
  JobCardStage,
  JobCardStageLogEntry,
  LedgerEntryStatus,
  LedgerEntryType,
  QuotationVersionLineItem,
  RecordAdminInvoicePaymentInput,
  UpsertAdminInventoryItemInput,
  UpsertAdminJobCardInput,
  UpsertAdminLedgerEntryInput,
} from '../types/adminErp';
import { StaffAccessError } from '../utils/errors';
import { verifyInternalActor, type CallableAuthContext, type VerifiedActor } from './authVerifier';
import { createFirebaseAuthAdminPort, createFirestoreStaffAccessStorePort } from './ports';

const OPS_COLLECTIONS = {
  INVENTORY: 'inventoryItems',
  JOB_CARDS: 'manufacturingJobCards',
  INVOICES: 'invoices',
  LEDGER: 'accountingLedger',
  ORDERS: 'orders',
} as const;

const VALID_INVENTORY_CATEGORIES = new Set<InventoryCategory>([
  'raw_material',
  'hardware_hydraulic',
  'upholstery_foam',
  'ceramic_plumbing',
  'finished_goods',
]);

const VALID_JOB_STAGES = new Set<JobCardStage>([
  'queued',
  'cutting_fabrication',
  'powder_coating',
  'upholstery',
  'assembly',
  'quality_inspection',
  'packed',
]);

const VALID_INVOICE_TYPES = new Set<InvoiceType>(['proforma', 'tax_invoice']);
const VALID_PAYMENT_MODES = new Set(['bank_transfer', 'upi', 'cash', 'cheque'] as const);
const VALID_LEDGER_TYPES = new Set<LedgerEntryType>([
  'receivable_receipt',
  'supplier_payable',
  'workshop_expense',
  'freight_expense',
]);
const VALID_LEDGER_STATUSES = new Set<LedgerEntryStatus>(['pending', 'settled']);

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNum(value: unknown, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new StaffAccessError('INVALID_ARGUMENT', `Numeric value must be between ${min} and ${max}.`);
  }
  return Math.round(num * 100) / 100;
}

function generateSequentialCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}-${y}-${suffix}`;
}

async function requireActor(
  authContext: CallableAuthContext | null | undefined,
  requiredPermission: ErpPermission
): Promise<VerifiedActor> {
  const authPort = createFirebaseAuthAdminPort(getAdminAuth());
  const storePort = createFirestoreStaffAccessStorePort(getAdminFirestore());
  const actor = await verifyInternalActor(authContext, authPort, storePort);
  if (!roleHasPermission(actor.role, requiredPermission)) {
    throw new StaffAccessError(
      'PERMISSION_DENIED',
      `Role "${actor.role}" does not hold required permission "${requiredPermission}".`
    );
  }
  return actor;
}

/* -------------------------------------------------------------------------- */
/* 1. Inventory Management                                                    */
/* -------------------------------------------------------------------------- */

function mapInventoryDoc(id: string, data: Record<string, unknown>): AdminInventoryItemRecord {
  const rawMovements = Array.isArray(data.recentMovements) ? data.recentMovements : [];
  const recentMovements: InventoryMovementEntry[] = rawMovements
    .map((m: unknown) => {
      const obj = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
      return {
        id: cleanStr(obj.id, 64) || 'mv',
        type: (['inward', 'outward', 'reserve', 'release', 'adjustment'].includes(String(obj.type))
          ? String(obj.type)
          : 'adjustment') as InventoryMovementEntry['type'],
        delta: Number(obj.delta) || 0,
        resultingQuantity: Number(obj.resultingQuantity) || 0,
        note: cleanStr(obj.note, 300),
        reference: cleanStr(obj.reference, 80),
        actorUid: cleanStr(obj.actorUid, 128),
        actorEmail: cleanStr(obj.actorEmail, 254),
        createdAtIso: cleanStr(obj.createdAtIso, 64) || new Date().toISOString(),
      };
    })
    .slice(0, 25);

  const category = VALID_INVENTORY_CATEGORIES.has(data.category as InventoryCategory)
    ? (data.category as InventoryCategory)
    : 'raw_material';

  return {
    id,
    sku: cleanStr(data.sku, 40),
    name: cleanStr(data.name, 160),
    category,
    unit: cleanStr(data.unit, 24) || 'pcs',
    quantityOnHand: Math.max(0, Number(data.quantityOnHand) || 0),
    reservedQuantity: Math.max(0, Number(data.reservedQuantity) || 0),
    reorderLevel: Math.max(0, Number(data.reorderLevel) || 0),
    unitCostInr: Math.max(0, Number(data.unitCostInr) || 0),
    supplierName: cleanStr(data.supplierName, 140),
    location: cleanStr(data.location, 100),
    notes: cleanStr(data.notes, 1000),
    recentMovements,
    updatedByUid: cleanStr(data.updatedByUid, 128),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

export async function listAdminInventoryService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminInventoryItemRecord[] }> {
  await requireActor(authContext, 'inventory.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(OPS_COLLECTIONS.INVENTORY)
    .orderBy('updatedAt', 'desc')
    .limit(400)
    .get();

  return {
    items: snap.docs.map((docSnap) =>
      mapInventoryDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    ),
  };
}

export async function upsertAdminInventoryItemService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ item: AdminInventoryItemRecord }> {
  const actor = await requireActor(authContext, 'inventory.adjust');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<UpsertAdminInventoryItemInput>;

  const sku = cleanStr(input.sku, 40).toUpperCase();
  const name = cleanStr(input.name, 160);
  if (!sku || !name) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'SKU and item name are required.');
  }

  const category = VALID_INVENTORY_CATEGORIES.has(input.category as InventoryCategory)
    ? (input.category as InventoryCategory)
    : 'raw_material';
  const unit = cleanStr(input.unit, 24) || 'pcs';
  const quantityOnHand = cleanNum(input.quantityOnHand ?? 0, 0, 10_000_000);
  const reservedQuantity = cleanNum(input.reservedQuantity ?? 0, 0, quantityOnHand);
  const reorderLevel = cleanNum(input.reorderLevel ?? 0, 0, 10_000_000);
  const unitCostInr = cleanNum(input.unitCostInr ?? 0, 0, 100_000_000);

  const db = getAdminFirestore();
  const docId = cleanStr(input.id, 128) || db.collection(OPS_COLLECTIONS.INVENTORY).doc().id;
  const docRef = db.collection(OPS_COLLECTIONS.INVENTORY).doc(docId);
  const existing = await docRef.get();

  const existingMovements = existing.exists
    ? ((existing.data()?.recentMovements as InventoryMovementEntry[] | undefined) ?? [])
    : [
        {
          id: `mv-${Date.now()}`,
          type: 'inward' as const,
          delta: quantityOnHand,
          resultingQuantity: quantityOnHand,
          note: 'Initial stock item created',
          reference: sku,
          actorUid: actor.uid,
          actorEmail: actor.email || actor.uid,
          createdAtIso: new Date().toISOString(),
        },
      ];

  await docRef.set(
    {
      sku,
      name,
      category,
      unit,
      quantityOnHand,
      reservedQuantity,
      reorderLevel,
      unitCostInr,
      supplierName: cleanStr(input.supplierName, 140),
      location: cleanStr(input.location, 100),
      notes: cleanStr(input.notes, 1000),
      recentMovements: existingMovements.slice(0, 25),
      updatedByUid: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    },
    { merge: true }
  );

  const fresh = await docRef.get();
  return { item: mapInventoryDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
}

export async function adjustAdminInventoryStockService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ item: AdminInventoryItemRecord }> {
  const actor = await requireActor(authContext, 'inventory.adjust');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<AdjustAdminInventoryStockInput>;

  const itemId = cleanStr(input.itemId, 128);
  if (!itemId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Inventory item ID is required.');
  }
  const type = input.type;
  if (!type || !['inward', 'outward', 'reserve', 'release', 'adjustment'].includes(type)) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Invalid stock movement type.');
  }
  const qty = cleanNum(input.quantity, 0.01, 10_000_000);
  const reference = cleanStr(input.reference, 80);
  const note = cleanStr(input.note, 300);

  const db = getAdminFirestore();
  const docRef = db.collection(OPS_COLLECTIONS.INVENTORY).doc(itemId);

  const updated = await db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Inventory item not found.');
    }
    const data = (snap.data() ?? {}) as Record<string, unknown>;
    let onHand = Math.max(0, Number(data.quantityOnHand) || 0);
    let reserved = Math.max(0, Number(data.reservedQuantity) || 0);
    let delta = 0;

    if (type === 'inward') {
      onHand += qty;
      delta = qty;
    } else if (type === 'outward') {
      if (qty > onHand) {
        throw new StaffAccessError(
          'FAILED_PRECONDITION',
          `Cannot issue ${qty} units when only ${onHand} are on hand.`
        );
      }
      onHand -= qty;
      reserved = Math.min(reserved, onHand);
      delta = -qty;
    } else if (type === 'reserve') {
      const available = onHand - reserved;
      if (qty > available) {
        throw new StaffAccessError(
          'FAILED_PRECONDITION',
          `Cannot reserve ${qty} units; only ${available} available.`
        );
      }
      reserved += qty;
      delta = qty;
    } else if (type === 'release') {
      reserved = Math.max(0, reserved - qty);
      delta = -qty;
    } else {
      delta = qty - onHand;
      onHand = qty;
      reserved = Math.min(reserved, onHand);
    }

    const prevMovements = Array.isArray(data.recentMovements)
      ? (data.recentMovements as InventoryMovementEntry[])
      : [];
    const movement: InventoryMovementEntry = {
      id: `mv-${Date.now()}`,
      type,
      delta,
      resultingQuantity: onHand,
      note: note || `${type.toUpperCase()} stock update`,
      reference,
      actorUid: actor.uid,
      actorEmail: actor.email || actor.uid,
      createdAtIso: new Date().toISOString(),
    };

    tx.update(docRef, {
      quantityOnHand: onHand,
      reservedQuantity: reserved,
      recentMovements: [movement, ...prevMovements].slice(0, 25),
      updatedByUid: actor.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { ...data, quantityOnHand: onHand, reservedQuantity: reserved, recentMovements: [movement, ...prevMovements].slice(0, 25) };
  });

  return { item: mapInventoryDoc(itemId, updated) };
}

/* -------------------------------------------------------------------------- */
/* 2. Manufacturing Workshop Job Cards                                        */
/* -------------------------------------------------------------------------- */

function mapJobCardDoc(id: string, data: Record<string, unknown>): AdminJobCardRecord {
  const stage = VALID_JOB_STAGES.has(data.stage as JobCardStage)
    ? (data.stage as JobCardStage)
    : 'queued';
  const rawHistory = Array.isArray(data.stageHistory) ? data.stageHistory : [];
  const stageHistory: JobCardStageLogEntry[] = rawHistory
    .map((h: unknown) => {
      const obj = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>;
      return {
        id: cleanStr(obj.id, 64) || 'st',
        stage: VALID_JOB_STAGES.has(obj.stage as JobCardStage)
          ? (obj.stage as JobCardStage)
          : 'queued',
        actorUid: cleanStr(obj.actorUid, 128),
        actorEmail: cleanStr(obj.actorEmail, 254),
        note: cleanStr(obj.note, 300),
        createdAtIso: cleanStr(obj.createdAtIso, 64) || new Date().toISOString(),
      };
    })
    .slice(0, 30);

  return {
    id,
    jobCardNumber: cleanStr(data.jobCardNumber, 40) || id,
    orderId: cleanStr(data.orderId, 128),
    orderNumber: cleanStr(data.orderNumber, 40),
    customerName: cleanStr(data.customerName, 160),
    productCode: cleanStr(data.productCode, 32),
    productName: cleanStr(data.productName, 180),
    quantity: Math.max(1, Math.round(Number(data.quantity) || 1)),
    customizationDetails: cleanStr(data.customizationDetails, 500),
    stage,
    priority: data.priority === 'urgent' ? 'urgent' : 'normal',
    assignedToName: cleanStr(data.assignedToName, 120),
    targetDateIso: cleanStr(data.targetDateIso, 32) || null,
    notes: cleanStr(data.notes, 1000),
    stageHistory,
    createdByUid: cleanStr(data.createdByUid, 128),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

export async function listAdminJobCardsService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminJobCardRecord[] }> {
  await requireActor(authContext, 'manufacturing.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(OPS_COLLECTIONS.JOB_CARDS)
    .orderBy('updatedAt', 'desc')
    .limit(300)
    .get();

  return {
    items: snap.docs.map((docSnap) =>
      mapJobCardDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    ),
  };
}

export async function upsertAdminJobCardService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ jobCard: AdminJobCardRecord }> {
  const actor = await requireActor(authContext, 'manufacturing.manage');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<UpsertAdminJobCardInput>;

  const orderNumber = cleanStr(input.orderNumber, 40);
  const productCode = cleanStr(input.productCode, 32);
  const productName = cleanStr(input.productName, 180);
  if (!orderNumber || !productCode || !productName) {
    throw new StaffAccessError(
      'INVALID_ARGUMENT',
      'Order number, product code, and product name are required for a workshop job card.'
    );
  }

  const stage = VALID_JOB_STAGES.has(input.stage as JobCardStage)
    ? (input.stage as JobCardStage)
    : 'queued';
  const quantity = Math.round(cleanNum(input.quantity ?? 1, 1, 10_000));

  const db = getAdminFirestore();
  const orderId = cleanStr(input.orderId, 128);
  const docId = cleanStr(input.id, 128) || db.collection(OPS_COLLECTIONS.JOB_CARDS).doc().id;
  const docRef = db.collection(OPS_COLLECTIONS.JOB_CARDS).doc(docId);
  const existing = await docRef.get();
  const existingData = (existing.exists ? existing.data() : null) as Record<string, unknown> | null;

  if (orderId) {
    const orderSnap = await db.collection(OPS_COLLECTIONS.ORDERS).doc(orderId).get();
    if (!orderSnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Linked sales order was not found.');
    }
    const orderStatus = cleanStr(orderSnap.data()?.status, 40);
    if (!existing.exists && (orderStatus === 'cancelled' || orderStatus === 'delivered')) {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        `Cannot issue a new workshop job card for a ${orderStatus} order.`
      );
    }

    if (!existing.exists) {
      const existingOrderCards = await db
        .collection(OPS_COLLECTIONS.JOB_CARDS)
        .where('orderId', '==', orderId)
        .limit(50)
        .get();
      const duplicateCard = existingOrderCards.docs.find(
        (d) => cleanStr(d.data().productCode, 32).toUpperCase() === productCode.toUpperCase()
      );
      if (duplicateCard) {
        const dupNumber = cleanStr(duplicateCard.data().jobCardNumber, 40) || duplicateCard.id;
        throw new StaffAccessError(
          'ALREADY_EXISTS',
          `A job card (${dupNumber}) already exists for ${productCode} on order ${orderNumber}. Update the existing job card instead.`
        );
      }
    }
  }

  const jobCardNumber =
    (existingData && cleanStr(existingData.jobCardNumber, 40)) || generateSequentialCode('PF-JC');

  const prevHistory = Array.isArray(existingData?.stageHistory)
    ? (existingData.stageHistory as JobCardStageLogEntry[])
    : [];
  const shouldAppendHistory =
    !existing.exists ||
    existingData?.stage !== stage ||
    Boolean(cleanStr(input.stageNote, 300));

  const nextHistory: JobCardStageLogEntry[] = shouldAppendHistory
    ? [
        {
          id: `st-${Date.now()}`,
          stage,
          actorUid: actor.uid,
          actorEmail: actor.email || actor.uid,
          note:
            cleanStr(input.stageNote, 300) ||
            (existing.exists ? `Moved to ${stage.replace(/_/g, ' ')}` : 'Job card created'),
          createdAtIso: new Date().toISOString(),
        },
        ...prevHistory,
      ].slice(0, 30)
    : prevHistory;

  await docRef.set(
    {
      jobCardNumber,
      orderId,
      orderNumber,
      customerName: cleanStr(input.customerName, 160),
      productCode,
      productName,
      quantity,
      customizationDetails: cleanStr(input.customizationDetails, 500),
      stage,
      priority: input.priority === 'urgent' ? 'urgent' : 'normal',
      assignedToName: cleanStr(input.assignedToName, 120),
      targetDateIso: cleanStr(input.targetDateIso, 32) || null,
      notes: cleanStr(input.notes, 1000),
      stageHistory: nextHistory,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists
        ? {}
        : { createdByUid: actor.uid, createdAt: FieldValue.serverTimestamp() }),
    },
    { merge: true }
  );

  // Sync linked Sales Order status automatically as workshop job cards progress
  if (orderId) {
    const orderRef = db.collection(OPS_COLLECTIONS.ORDERS).doc(orderId);
    const [orderSnap, siblingCardsSnap] = await Promise.all([
      orderRef.get(),
      db.collection(OPS_COLLECTIONS.JOB_CARDS).where('orderId', '==', orderId).limit(50).get(),
    ]);

    if (orderSnap.exists && !siblingCardsSnap.empty) {
      const orderData = (orderSnap.data() ?? {}) as Record<string, unknown>;
      const currentOrderStatus = cleanStr(orderData.status, 40);
      const lockedStatuses = new Set(['dispatched', 'delivered', 'cancelled']);

      if (!lockedStatuses.has(currentOrderStatus)) {
        const stages = siblingCardsSnap.docs.map(
          (d) => cleanStr(d.data().stage, 40) as JobCardStage
        );
        const allPacked = stages.every((s) => s === 'packed');
        const allQcOrPacked = stages.every((s) => s === 'quality_inspection' || s === 'packed');
        const anyInWorkshop = stages.some((s) => s !== 'queued');

        const stageRank: Record<string, number> = {
          confirmed: 0,
          in_production: 1,
          quality_check: 2,
          ready_for_dispatch: 3,
        };
        const currentRank = stageRank[currentOrderStatus] ?? 0;

        let targetOrderStatus: string | null = null;
        let syncNote = '';
        if (allPacked && currentRank < 3) {
          targetOrderStatus = 'ready_for_dispatch';
          syncNote = `All ${stages.length} workshop job card${stages.length === 1 ? '' : 's'} packed (${jobCardNumber}). Order ready for dispatch.`;
        } else if (allQcOrPacked && !allPacked && currentRank < 2) {
          targetOrderStatus = 'quality_check';
          syncNote = `Workshop fabrication completed (${jobCardNumber}). Order moved to Quality Check.`;
        } else if (anyInWorkshop && currentRank < 1) {
          targetOrderStatus = 'in_production';
          syncNote = `Workshop job card ${jobCardNumber} entered ${stage.replace(/_/g, ' ')}.`;
        }

        if (targetOrderStatus) {
          const prevTimeline = Array.isArray(orderData.timeline) ? orderData.timeline : [];
          await orderRef.update({
            status: targetOrderStatus,
            timeline: [
              ...prevTimeline,
              {
                id: `tl-${Date.now()}`,
                status: targetOrderStatus,
                actorUid: actor.uid,
                actorEmail: actor.email || actor.uid,
                note: syncNote,
                createdAtIso: new Date().toISOString(),
              },
            ],
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }
  }

  const fresh = await docRef.get();
  return { jobCard: mapJobCardDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
}

/* -------------------------------------------------------------------------- */
/* 3. Billing & GST Invoicing                                                 */
/* -------------------------------------------------------------------------- */

function mapInvoiceDoc(id: string, data: Record<string, unknown>): AdminInvoiceRecord {
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: QuotationVersionLineItem[] = rawItems.map((it: unknown) => {
    const obj = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    return {
      productId: cleanStr(obj.productId, 128),
      productCode: cleanStr(obj.productCode, 32),
      productName: cleanStr(obj.productName, 180),
      categoryName: cleanStr(obj.categoryName, 120),
      quantity: Math.max(1, Math.round(Number(obj.quantity) || 1)),
      customizationDetails: cleanStr(obj.customizationDetails, 500),
      unitPriceInr: Math.max(0, Number(obj.unitPriceInr) || 0),
      lineTotalInr: Math.max(0, Number(obj.lineTotalInr) || 0),
      indicativeReferenceRateInr:
        typeof obj.indicativeReferenceRateInr === 'number' ? obj.indicativeReferenceRateInr : null,
    };
  });

  const rawPayments = Array.isArray(data.payments) ? data.payments : [];
  const payments: InvoicePaymentEntry[] = rawPayments.map((p: unknown) => {
    const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    return {
      id: cleanStr(obj.id, 64) || 'pay',
      amountInr: Math.max(0, Number(obj.amountInr) || 0),
      mode: (VALID_PAYMENT_MODES.has(obj.mode as InvoicePaymentEntry['mode'])
        ? obj.mode
        : 'bank_transfer') as InvoicePaymentEntry['mode'],
      reference: cleanStr(obj.reference, 80),
      paidAtIso: cleanStr(obj.paidAtIso, 32) || new Date().toISOString().slice(0, 10),
      recordedByEmail: cleanStr(obj.recordedByEmail, 254),
      note: cleanStr(obj.note, 300),
    };
  });

  const grandTotalInr = Math.max(0, Number(data.grandTotalInr) || 0);
  const amountPaidInr = Math.max(0, Number(data.amountPaidInr) || 0);
  const balanceDueInr = Math.max(0, grandTotalInr - amountPaidInr);

  const orderIdValue = cleanStr(data.orderId, 128);
  const source: InvoiceSource =
    data.source === 'direct_offline' || !orderIdValue ? 'direct_offline' : 'order';

  return {
    id,
    invoiceNumber: cleanStr(data.invoiceNumber, 40) || id,
    type: data.type === 'proforma' ? 'proforma' : 'tax_invoice',
    source,
    status: (['issued', 'partially_paid', 'paid', 'cancelled'].includes(String(data.status))
      ? String(data.status)
      : 'issued') as InvoiceStatus,
    orderId: orderIdValue,
    orderNumber: cleanStr(data.orderNumber, 40) || (source === 'direct_offline' ? 'Direct / Offline' : ''),
    customerName: cleanStr(data.customerName, 160),
    organizationName: cleanStr(data.organizationName, 160),
    customerEmail: cleanStr(data.customerEmail, 254),
    customerPhone: cleanStr(data.customerPhone, 32),
    customerGstin: cleanStr(data.customerGstin, 32),
    billingAddress: cleanStr(data.billingAddress, 400),
    items,
    subtotalInr: Math.max(0, Number(data.subtotalInr) || 0),
    discountAmountInr: Math.max(0, Number(data.discountAmountInr) || 0),
    freightAndPackingInr: Math.max(0, Number(data.freightAndPackingInr) || 0),
    taxableAmountInr: Math.max(0, Number(data.taxableAmountInr) || 0),
    gstPercent: Math.max(0, Number(data.gstPercent) || 0),
    gstAmountInr: Math.max(0, Number(data.gstAmountInr) || 0),
    grandTotalInr,
    amountPaidInr,
    balanceDueInr,
    issueDateIso: cleanStr(data.issueDateIso, 32) || new Date().toISOString().slice(0, 10),
    dueDateIso: cleanStr(data.dueDateIso, 32) || new Date().toISOString().slice(0, 10),
    notes: cleanStr(data.notes, 1000),
    payments,
    proformaInvoiceId: cleanStr(data.proformaInvoiceId, 128) || null,
    supersededByInvoiceId: cleanStr(data.supersededByInvoiceId, 128) || null,
    supersededByInvoiceNumber: cleanStr(data.supersededByInvoiceNumber, 40) || null,
    createdByUid: cleanStr(data.createdByUid, 128),
    createdByEmail: cleanStr(data.createdByEmail, 254),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

export async function listAdminInvoicesService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminInvoiceRecord[] }> {
  await requireActor(authContext, 'billing.read');
  const db = getAdminFirestore();
  const snap = await db
    .collection(OPS_COLLECTIONS.INVOICES)
    .orderBy('createdAt', 'desc')
    .limit(300)
    .get();

  return {
    items: snap.docs.map((docSnap) =>
      mapInvoiceDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
    ),
  };
}

function cleanIsoDate(value: unknown, fallback: string): string {
  const raw = cleanStr(value, 32);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fallback;
}

export async function createAdminInvoiceService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ invoice: AdminInvoiceRecord }> {
  const actor = await requireActor(authContext, 'billing.create');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<CreateAdminInvoiceInput>;

  const type: InvoiceType = VALID_INVOICE_TYPES.has(input.type as InvoiceType)
    ? (input.type as InvoiceType)
    : 'tax_invoice';

  const orderId = cleanStr(input.orderId, 128);
  const sourceProformaInvoiceId = cleanStr(input.sourceProformaInvoiceId, 128);
  const isDirectMode = input.mode === 'direct' || (!orderId && !sourceProformaInvoiceId);

  const db = getAdminFirestore();
  const docRef = db.collection(OPS_COLLECTIONS.INVOICES).doc();
  const invoiceNumber = generateSequentialCode(type === 'proforma' ? 'PF-PI' : 'PF-INV');

  const todayIso = new Date().toISOString().slice(0, 10);
  const defaultDue = new Date();
  defaultDue.setDate(defaultDue.getDate() + 15);
  const fallbackDueIso = defaultDue.toISOString().slice(0, 10);

  // Case 1: Upgrade an existing Direct / Offline Proforma Invoice to a final GST Tax Invoice
  if (!orderId && sourceProformaInvoiceId) {
    if (type !== 'tax_invoice') {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        'A Proforma Invoice can only be upgraded to a final GST Tax Invoice.'
      );
    }

    const proformaRef = db.collection(OPS_COLLECTIONS.INVOICES).doc(sourceProformaInvoiceId);

    await db.runTransaction(async (tx) => {
      const proformaSnap = await tx.get(proformaRef);
      if (!proformaSnap.exists) {
        throw new StaffAccessError('NOT_FOUND', 'Source Proforma Invoice could not be found.');
      }
      const sourceData = (proformaSnap.data() ?? {}) as Record<string, unknown>;
      if (sourceData.type !== 'proforma') {
        throw new StaffAccessError(
          'FAILED_PRECONDITION',
          'Only a Proforma Invoice can be upgraded to a final GST Tax Invoice.'
        );
      }
      if (sourceData.status === 'cancelled') {
        throw new StaffAccessError(
          'FAILED_PRECONDITION',
          'Cannot upgrade a cancelled Proforma Invoice.'
        );
      }
      if (sourceData.supersededByInvoiceId) {
        const existingNum =
          cleanStr(sourceData.supersededByInvoiceNumber, 40) ||
          cleanStr(sourceData.supersededByInvoiceId, 40);
        throw new StaffAccessError(
          'ALREADY_EXISTS',
          `This Proforma Invoice was already upgraded to GST Tax Invoice ${existingNum}.`
        );
      }

      const grandTotalInr = Math.max(0, Number(sourceData.grandTotalInr) || 0);
      const amountPaidInr = Math.min(
        grandTotalInr,
        Math.max(0, Number(sourceData.amountPaidInr) || 0)
      );
      const balanceDueInr = Math.max(0, Math.round((grandTotalInr - amountPaidInr) * 100) / 100);
      const status: InvoiceStatus =
        balanceDueInr === 0 && grandTotalInr > 0
          ? 'paid'
          : amountPaidInr > 0
            ? 'partially_paid'
            : 'issued';

      const issueDateIso = cleanIsoDate(input.issueDateIso, todayIso);
      const dueDateIso = cleanIsoDate(
        input.dueDateIso || sourceData.dueDateIso,
        fallbackDueIso
      );
      const carriedPayments = Array.isArray(sourceData.payments)
        ? (sourceData.payments as InvoicePaymentEntry[])
        : [];

      tx.set(docRef, {
        invoiceNumber,
        type: 'tax_invoice',
        source: 'direct_offline',
        status,
        orderId: '',
        orderNumber: 'Direct / Offline',
        customerName: cleanStr(sourceData.customerName, 160),
        organizationName: cleanStr(sourceData.organizationName, 160),
        customerEmail: cleanStr(sourceData.customerEmail, 254),
        customerPhone: cleanStr(sourceData.customerPhone, 32),
        customerGstin:
          cleanStr(input.customerGstin, 32).toUpperCase() ||
          cleanStr(sourceData.customerGstin, 32).toUpperCase(),
        billingAddress:
          cleanStr(input.billingAddress, 400) || cleanStr(sourceData.billingAddress, 400),
        items: Array.isArray(sourceData.items) ? sourceData.items : [],
        subtotalInr: Math.max(0, Number(sourceData.subtotalInr) || 0),
        discountAmountInr: Math.max(0, Number(sourceData.discountAmountInr) || 0),
        freightAndPackingInr: Math.max(0, Number(sourceData.freightAndPackingInr) || 0),
        taxableAmountInr: Math.max(0, Number(sourceData.taxableAmountInr) || 0),
        gstPercent: Math.max(0, Number(sourceData.gstPercent) || 0),
        gstAmountInr: Math.max(0, Number(sourceData.gstAmountInr) || 0),
        grandTotalInr,
        amountPaidInr,
        balanceDueInr,
        issueDateIso,
        dueDateIso,
        notes: cleanStr(input.notes, 1000) || cleanStr(sourceData.notes, 1000),
        payments: carriedPayments,
        proformaInvoiceId: proformaSnap.id,
        supersededByInvoiceId: null,
        supersededByInvoiceNumber: null,
        createdByUid: actor.uid,
        createdByEmail: actor.email || actor.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.update(proformaRef, {
        supersededByInvoiceId: docRef.id,
        supersededByInvoiceNumber: invoiceNumber,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const fresh = await docRef.get();
    return { invoice: mapInvoiceDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
  }

  // Case 2: Direct / Offline Custom Invoice (no order required)
  if (isDirectMode) {
    const customerName = cleanStr(input.customerName, 160);
    if (customerName.length < 2) {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        'Customer name is required to generate a direct/offline invoice.'
      );
    }

    const rawItems = Array.isArray(input.items) ? input.items : [];
    if (rawItems.length === 0 || rawItems.length > 30) {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        'Add between 1 and 30 line items to generate an invoice.'
      );
    }

    const items: QuotationVersionLineItem[] = rawItems.map((rawItem, idx) => {
      const obj = (rawItem && typeof rawItem === 'object'
        ? rawItem
        : {}) as Record<string, unknown>;
      const productName = cleanStr(obj.productName, 200);
      if (!productName) {
        throw new StaffAccessError(
          'INVALID_ARGUMENT',
          `Item #${idx + 1} must include a product or service name.`
        );
      }
      const quantity = Math.floor(cleanNum(obj.quantity, 1, 10000));
      const unitPriceInr = cleanNum(obj.unitPriceInr, 0, 100_000_000);
      const lineTotalInr = Math.round(quantity * unitPriceInr * 100) / 100;
      const productCode = cleanStr(obj.productCode, 40) || `CUSTOM-${idx + 1}`;
      const productId = cleanStr(obj.productId, 128) || `custom-${idx + 1}`;
      const categoryName = cleanStr(obj.categoryName, 120) || 'Direct / Custom Sale';
      const customizationDetails = cleanStr(obj.customizationDetails, 500);

      return {
        productId,
        productCode,
        productName,
        categoryName,
        quantity,
        unitPriceInr,
        lineTotalInr,
        indicativeReferenceRateInr: null,
        customizationDetails,
      };
    });

    const discountPercent =
      input.discountPercent !== undefined && input.discountPercent !== null
        ? cleanNum(input.discountPercent, 0, 100)
        : 0;
    const freightAndPackingInr =
      input.freightAndPackingInr !== undefined && input.freightAndPackingInr !== null
        ? cleanNum(input.freightAndPackingInr, 0, 10_000_000)
        : 0;
    const gstPercent =
      input.gstPercent !== undefined && input.gstPercent !== null
        ? cleanNum(input.gstPercent, 0, 28)
        : 18;

    const subtotalInr = Math.round(items.reduce((sum, item) => sum + item.lineTotalInr, 0) * 100) / 100;
    const discountAmountInr = Math.round(((subtotalInr * discountPercent) / 100) * 100) / 100;
    const taxableAmountInr = Math.max(
      0,
      Math.round((subtotalInr - discountAmountInr + freightAndPackingInr) * 100) / 100
    );
    const gstAmountInr = Math.round(((taxableAmountInr * gstPercent) / 100) * 100) / 100;
    const grandTotalInr = Math.round((taxableAmountInr + gstAmountInr) * 100) / 100;

    if (grandTotalInr <= 0) {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        'Invoice total must be greater than ₹0. Enter unit rates for at least one line item.'
      );
    }

    const issueDateIso = cleanIsoDate(input.issueDateIso, todayIso);
    const dueDateIso = cleanIsoDate(input.dueDateIso, fallbackDueIso);

    let amountPaidInr = 0;
    const initialPayments: InvoicePaymentEntry[] = [];
    if (input.initialPayment && Number(input.initialPayment.amountInr) > 0) {
      const paid = cleanNum(input.initialPayment.amountInr, 1, 100_000_000);
      if (paid > grandTotalInr) {
        throw new StaffAccessError(
          'INVALID_ARGUMENT',
          `Initial payment (₹${paid}) cannot exceed the invoice grand total (₹${grandTotalInr}).`
        );
      }
      const mode = (VALID_PAYMENT_MODES.has(input.initialPayment.mode)
        ? input.initialPayment.mode
        : 'cash') as InvoicePaymentEntry['mode'];
      amountPaidInr = paid;
      initialPayments.push({
        id: `pay-init-${Date.now()}`,
        amountInr: paid,
        mode,
        reference: cleanStr(input.initialPayment.reference, 80),
        paidAtIso: cleanIsoDate(input.initialPayment.paidAtIso, issueDateIso),
        recordedByEmail: actor.email || actor.uid,
        note:
          cleanStr(input.initialPayment.note, 300) ||
          (paid >= grandTotalInr ? 'Full payment received at billing' : 'Advance received at billing'),
      });
    }

    const balanceDueInr = Math.max(0, Math.round((grandTotalInr - amountPaidInr) * 100) / 100);
    const status: InvoiceStatus =
      balanceDueInr === 0 && grandTotalInr > 0
        ? 'paid'
        : amountPaidInr > 0
          ? 'partially_paid'
          : 'issued';

    await docRef.set({
      invoiceNumber,
      type,
      source: 'direct_offline',
      status,
      orderId: '',
      orderNumber: 'Direct / Offline',
      customerName,
      organizationName: cleanStr(input.organizationName, 160),
      customerEmail: cleanStr(input.customerEmail, 254),
      customerPhone: cleanStr(input.customerPhone, 32),
      customerGstin: cleanStr(input.customerGstin, 32).toUpperCase(),
      billingAddress: cleanStr(input.billingAddress, 400),
      items,
      subtotalInr,
      discountAmountInr,
      freightAndPackingInr,
      taxableAmountInr,
      gstPercent,
      gstAmountInr,
      grandTotalInr,
      amountPaidInr,
      balanceDueInr,
      issueDateIso,
      dueDateIso,
      notes: cleanStr(input.notes, 1000),
      payments: initialPayments,
      proformaInvoiceId: null,
      supersededByInvoiceId: null,
      supersededByInvoiceNumber: null,
      createdByUid: actor.uid,
      createdByEmail: actor.email || actor.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const fresh = await docRef.get();
    return { invoice: mapInvoiceDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
  }

  // Case 3: Standard Order-linked Invoice
  if (!orderId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Select a confirmed order to generate an invoice.');
  }

  const orderRef = db.collection(OPS_COLLECTIONS.ORDERS).doc(orderId);

  await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Linked order could not be found.');
    }
    const order = (orderSnap.data() ?? {}) as Record<string, unknown>;
    if (order.status === 'cancelled') {
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        'Cannot generate an invoice for a cancelled order.'
      );
    }

    const existingInvoicesSnap = await tx.get(
      db.collection(OPS_COLLECTIONS.INVOICES).where('orderId', '==', orderId).limit(20)
    );
    const activeInvoices = existingInvoicesSnap.docs.filter(
      (d) => cleanStr(d.data().status, 32) !== 'cancelled'
    );
    const activeTaxInvoice = activeInvoices.find((d) => d.data().type === 'tax_invoice');
    const activeProforma = activeInvoices.find(
      (d) => d.data().type === 'proforma' && !d.data().supersededByInvoiceId
    );

    if (type === 'tax_invoice' && activeTaxInvoice) {
      const existingNum =
        cleanStr(activeTaxInvoice.data().invoiceNumber, 40) || activeTaxInvoice.id;
      throw new StaffAccessError(
        'ALREADY_EXISTS',
        `A final GST Tax Invoice (${existingNum}) already exists for this order.`
      );
    }
    if (type === 'proforma' && activeProforma) {
      const existingNum =
        cleanStr(activeProforma.data().invoiceNumber, 40) || activeProforma.id;
      throw new StaffAccessError(
        'ALREADY_EXISTS',
        `An active Proforma Invoice (${existingNum}) already exists for this order.`
      );
    }
    if (type === 'proforma' && activeTaxInvoice) {
      const existingNum =
        cleanStr(activeTaxInvoice.data().invoiceNumber, 40) || activeTaxInvoice.id;
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        `Cannot issue a Proforma Invoice after final GST Tax Invoice ${existingNum} has been generated.`
      );
    }

    const grandTotalInr = Math.max(0, Number(order.grandTotalInr) || 0);
    const orderAdvancePaid = Math.max(0, Number(order.advancePaidInr) || 0);
    const proformaPaid = activeProforma
      ? Math.max(0, Number(activeProforma.data().amountPaidInr) || 0)
      : 0;
    const carriedPaidInr = Math.min(grandTotalInr, Math.max(orderAdvancePaid, proformaPaid));
    const balanceDueInr = Math.max(0, grandTotalInr - carriedPaidInr);
    const subtotalInr = Math.max(0, Number(order.subtotalInr) || 0);
    const discountAmountInr = Math.max(0, Number(order.discountAmountInr) || 0);
    const freightAndPackingInr = Math.max(0, Number(order.freightAndPackingInr) || 0);
    const gstPercent = Math.max(0, Number(order.gstPercent) || 0);
    const gstAmountInr = Math.max(0, Number(order.gstAmountInr) || 0);
    const taxableAmountInr = Math.max(0, subtotalInr - discountAmountInr + freightAndPackingInr);

    const status: InvoiceStatus =
      balanceDueInr === 0 && grandTotalInr > 0
        ? 'paid'
        : carriedPaidInr > 0
          ? 'partially_paid'
          : 'issued';

    const issueDateIso = cleanIsoDate(input.issueDateIso, todayIso);
    const dueDateIso = cleanIsoDate(input.dueDateIso, fallbackDueIso);

    const proformaPayments =
      activeProforma && Array.isArray(activeProforma.data().payments)
        ? (activeProforma.data().payments as InvoicePaymentEntry[])
        : [];

    const initialPayments: InvoicePaymentEntry[] =
      type === 'tax_invoice' && proformaPayments.length > 0
        ? proformaPayments
        : carriedPaidInr > 0
          ? [
              {
                id: `pay-adv-${Date.now()}`,
                amountInr: carriedPaidInr,
                mode: 'bank_transfer',
                reference: cleanStr(order.orderNumber, 40),
                paidAtIso: issueDateIso,
                recordedByEmail: actor.email || actor.uid,
                note: 'Order advance carried forward to invoice',
              },
            ]
          : [];

    tx.set(docRef, {
      invoiceNumber,
      type,
      source: 'order',
      status,
      orderId: orderSnap.id,
      orderNumber: cleanStr(order.orderNumber, 40),
      customerName: cleanStr(order.customerName, 160),
      organizationName: cleanStr(order.organizationName, 160),
      customerEmail: cleanStr(order.email, 254),
      customerPhone: cleanStr(order.phone, 32),
      customerGstin:
        cleanStr(input.customerGstin, 32).toUpperCase() ||
        (activeProforma ? cleanStr(activeProforma.data().customerGstin, 32).toUpperCase() : ''),
      billingAddress:
        cleanStr(input.billingAddress, 400) ||
        (activeProforma ? cleanStr(activeProforma.data().billingAddress, 400) : '') ||
        cleanStr(order.deliveryLocation, 400),
      items: Array.isArray(order.items) ? order.items : [],
      subtotalInr,
      discountAmountInr,
      freightAndPackingInr,
      taxableAmountInr,
      gstPercent,
      gstAmountInr,
      grandTotalInr,
      amountPaidInr: carriedPaidInr,
      balanceDueInr,
      issueDateIso,
      dueDateIso,
      notes: cleanStr(input.notes, 1000),
      payments: initialPayments,
      proformaInvoiceId: type === 'tax_invoice' && activeProforma ? activeProforma.id : null,
      supersededByInvoiceId: null,
      supersededByInvoiceNumber: null,
      createdByUid: actor.uid,
      createdByEmail: actor.email || actor.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Preserve historical Proforma while preventing double-counting in Billing, Ledger, & Reports
    if (type === 'tax_invoice' && activeProforma) {
      tx.update(activeProforma.ref, {
        supersededByInvoiceId: docRef.id,
        supersededByInvoiceNumber: invoiceNumber,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  });

  const fresh = await docRef.get();
  return { invoice: mapInvoiceDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
}

export async function recordAdminInvoicePaymentService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ invoice: AdminInvoiceRecord }> {
  const actor = await requireActor(authContext, 'billing.create');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<RecordAdminInvoicePaymentInput>;

  const invoiceId = cleanStr(input.invoiceId, 128);
  if (!invoiceId) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Invoice ID is required.');
  }
  const amountInr = cleanNum(input.amountInr, 1, 100_000_000);
  const mode = (VALID_PAYMENT_MODES.has(input.mode as InvoicePaymentEntry['mode'])
    ? input.mode
    : 'bank_transfer') as InvoicePaymentEntry['mode'];

  const db = getAdminFirestore();
  const invRef = db.collection(OPS_COLLECTIONS.INVOICES).doc(invoiceId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(invRef);
    if (!snap.exists) {
      throw new StaffAccessError('NOT_FOUND', 'Invoice not found.');
    }
    const data = (snap.data() ?? {}) as Record<string, unknown>;
    if (data.status === 'cancelled') {
      throw new StaffAccessError('FAILED_PRECONDITION', 'Cannot record payment on a cancelled invoice.');
    }
    if (data.supersededByInvoiceId) {
      const targetNum =
        cleanStr(data.supersededByInvoiceNumber, 40) || cleanStr(data.supersededByInvoiceId, 40);
      throw new StaffAccessError(
        'FAILED_PRECONDITION',
        `This Proforma Invoice has been upgraded to GST Tax Invoice ${targetNum}. Record payments against ${targetNum} to keep ledgers accurate.`
      );
    }
    const grandTotalInr = Math.max(0, Number(data.grandTotalInr) || 0);
    const currentPaid = Math.max(0, Number(data.amountPaidInr) || 0);
    const currentBalance = Math.max(0, grandTotalInr - currentPaid);
    if (currentBalance <= 0) {
      throw new StaffAccessError('FAILED_PRECONDITION', 'This invoice is already fully settled.');
    }
    if (amountInr > currentBalance) {
      throw new StaffAccessError(
        'INVALID_ARGUMENT',
        `Payment amount (₹${amountInr}) exceeds the remaining balance due (₹${currentBalance}).`
      );
    }

    const nextPaid = Math.min(grandTotalInr, Math.round((currentPaid + amountInr) * 100) / 100);
    const nextBalance = Math.max(0, Math.round((grandTotalInr - nextPaid) * 100) / 100);
    const nextStatus: InvoiceStatus = nextBalance === 0 ? 'paid' : 'partially_paid';

    const prevPayments = Array.isArray(data.payments) ? (data.payments as InvoicePaymentEntry[]) : [];
    const newPayment: InvoicePaymentEntry = {
      id: `pay-${Date.now()}`,
      amountInr,
      mode,
      reference: cleanStr(input.reference, 80),
      paidAtIso: cleanStr(input.paidAtIso, 32) || new Date().toISOString().slice(0, 10),
      recordedByEmail: actor.email || actor.uid,
      note: cleanStr(input.note, 300),
    };

    tx.update(invRef, {
      amountPaidInr: nextPaid,
      balanceDueInr: nextBalance,
      status: nextStatus,
      payments: [newPayment, ...prevPayments].slice(0, 50),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const linkedOrderId = cleanStr(data.orderId, 128);
    if (linkedOrderId) {
      const orderRef = db.collection(OPS_COLLECTIONS.ORDERS).doc(linkedOrderId);
      const orderSnap = await tx.get(orderRef);
      if (orderSnap.exists) {
        const orderTotal = Math.max(0, Number(orderSnap.data()?.grandTotalInr) || 0);
        const syncedPaid = Math.min(orderTotal, Math.max(Number(orderSnap.data()?.advancePaidInr) || 0, nextPaid));
        const paymentStatus =
          orderTotal > 0 && syncedPaid >= orderTotal
            ? 'paid'
            : syncedPaid > 0
              ? 'advance_received'
              : 'unpaid';
        tx.update(orderRef, {
          advancePaidInr: syncedPaid,
          paymentStatus,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  });

  const fresh = await invRef.get();
  return { invoice: mapInvoiceDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
}

/* -------------------------------------------------------------------------- */
/* 4. Accounting & Financial Ledgers                                          */
/* -------------------------------------------------------------------------- */

function mapLedgerDoc(id: string, data: Record<string, unknown>): AdminLedgerEntryRecord {
  const type = VALID_LEDGER_TYPES.has(data.type as LedgerEntryType)
    ? (data.type as LedgerEntryType)
    : 'workshop_expense';
  const status = VALID_LEDGER_STATUSES.has(data.status as LedgerEntryStatus)
    ? (data.status as LedgerEntryStatus)
    : 'pending';

  return {
    id,
    entryNumber: cleanStr(data.entryNumber, 40) || id,
    type,
    status,
    partyName: cleanStr(data.partyName, 160),
    category: cleanStr(data.category, 80),
    referenceNumber: cleanStr(data.referenceNumber, 80),
    amountInr: Math.max(0, Number(data.amountInr) || 0),
    entryDateIso: cleanStr(data.entryDateIso, 32) || new Date().toISOString().slice(0, 10),
    dueDateIso: cleanStr(data.dueDateIso, 32) || null,
    paymentMode: cleanStr(data.paymentMode, 40) || 'bank_transfer',
    notes: cleanStr(data.notes, 1000),
    createdByUid: cleanStr(data.createdByUid, 128),
    createdByEmail: cleanStr(data.createdByEmail, 254),
    createdAtIso: toIso(data.createdAt),
    updatedAtIso: toIso(data.updatedAt),
  };
}

export async function listAdminLedgerEntriesService(
  authContext: CallableAuthContext | null | undefined
): Promise<{ items: AdminLedgerEntryRecord[]; summary: AdminAccountingSummary }> {
  await requireActor(authContext, 'accounting.read');
  const db = getAdminFirestore();

  const [ledgerSnap, invoicesSnap] = await Promise.all([
    db.collection(OPS_COLLECTIONS.LEDGER).orderBy('entryDateIso', 'desc').limit(400).get(),
    db.collection(OPS_COLLECTIONS.INVOICES).limit(400).get(),
  ]);

  const items = ledgerSnap.docs.map((docSnap) =>
    mapLedgerDoc(docSnap.id, docSnap.data() as Record<string, unknown>)
  );

  let totalInvoicedInr = 0;
  let totalCollectedInr = 0;
  for (const invDoc of invoicesSnap.docs) {
    const d = invDoc.data();
    // Exclude cancelled invoices and Proformas that have been superseded by a final GST Tax Invoice
    if (d.status === 'cancelled' || Boolean(d.supersededByInvoiceId)) continue;
    totalInvoicedInr += Math.max(0, Number(d.grandTotalInr) || 0);
    totalCollectedInr += Math.max(0, Number(d.amountPaidInr) || 0);
  }

  let totalPayablesPendingInr = 0;
  let totalExpensesSettledInr = 0;
  let extraReceiptsInr = 0;

  for (const entry of items) {
    if (entry.type === 'receivable_receipt') {
      if (entry.status === 'settled') extraReceiptsInr += entry.amountInr;
    } else if (entry.status === 'pending') {
      totalPayablesPendingInr += entry.amountInr;
    } else {
      totalExpensesSettledInr += entry.amountInr;
    }
  }

  const totalReceivablesInr = Math.max(0, totalInvoicedInr - totalCollectedInr);
  const netCashPositionInr = totalCollectedInr + extraReceiptsInr - totalExpensesSettledInr;

  return {
    items,
    summary: {
      totalInvoicedInr,
      totalCollectedInr,
      totalReceivablesInr,
      totalPayablesPendingInr,
      totalExpensesSettledInr,
      netCashPositionInr,
    },
  };
}

export async function upsertAdminLedgerEntryService(
  authContext: CallableAuthContext | null | undefined,
  rawInput: unknown
): Promise<{ entry: AdminLedgerEntryRecord }> {
  const actor = await requireActor(authContext, 'accounting.manage');
  const input = (rawInput && typeof rawInput === 'object'
    ? rawInput
    : {}) as Partial<UpsertAdminLedgerEntryInput>;

  const partyName = cleanStr(input.partyName, 160);
  const category = cleanStr(input.category, 80);
  if (!partyName || !category) {
    throw new StaffAccessError('INVALID_ARGUMENT', 'Party / vendor name and category are required.');
  }

  const type = VALID_LEDGER_TYPES.has(input.type as LedgerEntryType)
    ? (input.type as LedgerEntryType)
    : 'workshop_expense';
  const status = VALID_LEDGER_STATUSES.has(input.status as LedgerEntryStatus)
    ? (input.status as LedgerEntryStatus)
    : 'pending';
  const amountInr = cleanNum(input.amountInr, 1, 100_000_000);
  const entryDateIso = cleanStr(input.entryDateIso, 32) || new Date().toISOString().slice(0, 10);

  const db = getAdminFirestore();
  const docId = cleanStr(input.id, 128) || db.collection(OPS_COLLECTIONS.LEDGER).doc().id;
  const docRef = db.collection(OPS_COLLECTIONS.LEDGER).doc(docId);
  const existing = await docRef.get();
  const entryNumber =
    (existing.exists && cleanStr(existing.data()?.entryNumber, 40)) ||
    generateSequentialCode('PF-LED');

  await docRef.set(
    {
      entryNumber,
      type,
      status,
      partyName,
      category,
      referenceNumber: cleanStr(input.referenceNumber, 80),
      amountInr,
      entryDateIso,
      dueDateIso: cleanStr(input.dueDateIso, 32) || null,
      paymentMode: cleanStr(input.paymentMode, 40) || 'bank_transfer',
      notes: cleanStr(input.notes, 1000),
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists
        ? {}
        : {
            createdByUid: actor.uid,
            createdByEmail: actor.email || actor.uid,
            createdAt: FieldValue.serverTimestamp(),
          }),
    },
    { merge: true }
  );

  const fresh = await docRef.get();
  return { entry: mapLedgerDoc(fresh.id, (fresh.data() ?? {}) as Record<string, unknown>) };
}
