import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { getFunctionsRegion } from '../config/firebase';
import {
  addAdminQuotationNoteService,
  convertEnquiryToQuotationService,
  convertQuotationToOrderService,
  createAdminEnquiryService,
  createAdminQuotationVersionService,
  getAdminBusinessSettingsService,
  getAdminDashboardDataService,
  listAdminCustomersService,
  listAdminEnquiriesService,
  listAdminOrdersService,
  listAdminProductOverridesService,
  listAdminQuotationsService,
  recordAdminQuotationSentService,
  updateAdminBusinessSettingsService,
  updateAdminEnquiryService,
  updateAdminOrderService,
  updateAdminQuotationStatusService,
  upsertAdminCustomerService,
  upsertAdminProductOverrideService,
} from '../services/adminErpService';
import {
  adjustAdminInventoryStockService,
  createAdminInvoiceService,
  listAdminInventoryService,
  listAdminInvoicesService,
  listAdminJobCardsService,
  listAdminLedgerEntriesService,
  recordAdminInvoicePaymentService,
  upsertAdminInventoryItemService,
  upsertAdminJobCardService,
  upsertAdminLedgerEntryService,
} from '../services/adminOperationsFinanceService';
import type { CallableAuthContext } from '../services/authVerifier';
import { toHttpsError } from '../utils/errors';

function extractAuthContext(request: CallableRequest<unknown>): CallableAuthContext | null {
  if (!request.auth) {
    return null;
  }
  return {
    uid: request.auth.uid,
    token: request.auth.token as Record<string, unknown>,
  };
}

const ADMIN_CALLABLE_OPTIONS = {
  region: getFunctionsRegion(),
  maxInstances: 10,
};

export const getAdminDashboardData = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await getAdminDashboardDataService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminCustomers = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminCustomersService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const upsertAdminCustomer = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await upsertAdminCustomerService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminProductOverrides = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminProductOverridesService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const upsertAdminProductOverride = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await upsertAdminProductOverrideService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminEnquiries = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminEnquiriesService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const createAdminEnquiry = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await createAdminEnquiryService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const updateAdminEnquiry = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await updateAdminEnquiryService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const convertEnquiryToQuotation = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await convertEnquiryToQuotationService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminQuotations = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminQuotationsService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const createAdminQuotationVersion = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await createAdminQuotationVersionService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const updateAdminQuotationStatus = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await updateAdminQuotationStatusService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const addAdminQuotationNote = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await addAdminQuotationNoteService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const recordAdminQuotationSent = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await recordAdminQuotationSentService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminOrders = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminOrdersService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const convertQuotationToOrder = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await convertQuotationToOrderService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const updateAdminOrder = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await updateAdminOrderService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const getAdminBusinessSettings = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await getAdminBusinessSettingsService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const updateAdminBusinessSettings = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await updateAdminBusinessSettingsService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminInventory = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminInventoryService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const upsertAdminInventoryItem = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await upsertAdminInventoryItemService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const adjustAdminInventoryStock = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await adjustAdminInventoryStockService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminJobCards = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminJobCardsService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const upsertAdminJobCard = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await upsertAdminJobCardService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminInvoices = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminInvoicesService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const createAdminInvoice = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await createAdminInvoiceService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const recordAdminInvoicePayment = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await recordAdminInvoicePaymentService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const listAdminLedgerEntries = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await listAdminLedgerEntriesService(extractAuthContext(request));
  } catch (error) {
    throw toHttpsError(error);
  }
});

export const upsertAdminLedgerEntry = onCall(ADMIN_CALLABLE_OPTIONS, async (request) => {
  try {
    return await upsertAdminLedgerEntryService(extractAuthContext(request), request.data);
  } catch (error) {
    throw toHttpsError(error);
  }
});
