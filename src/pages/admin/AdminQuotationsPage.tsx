import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FilePlus2,
  Mail,
  MessageCircle,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  addAdminQuotationNote,
  convertQuotationToOrder,
  createAdminQuotationVersion,
  fetchAdminBusinessSettings,
  fetchAdminQuotations,
  recordAdminQuotationSent,
  updateAdminQuotationStatus,
} from '../../services/adminErpService';
import type {
  AdminBusinessSettingsRecord,
  AdminQuotationRecord,
  AdminQuotationStatus,
} from '../../types/adminErp';
import {
  buildMailtoQuotationUrl,
  buildQuotationDocumentHtml,
  buildQuotationShareSummary,
  buildWhatsAppQuotationUrl,
  printQuotationDocument,
} from '../../utils/quotationDocument';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminModal,
  AdminPageHeader,
  AdminSlideOver,
  formatDateTime,
  formatInr,
  formatShortDate,
  formatStatusLabel,
  getStatusTextTone,
} from '../../components/admin/AdminUiPrimitives';

const QUOTATION_STATUSES: readonly AdminQuotationStatus[] = [
  'submitted',
  'under_review',
  'quotation_prepared',
  'awaiting_customer_approval',
  'approved',
  'declined',
  'expired',
  'converted_to_order',
];

interface DraftLineItem {
  productId: string;
  productCode: string;
  productName: string;
  categoryName: string;
  quantity: number;
  customizationDetails: string;
  unitPriceInput: string;
  indicativeReferenceRateInr: number | null;
}

function defaultValidUntilDate(days: number): string {
  const target = new Date();
  target.setDate(target.getDate() + Math.max(1, days));
  return target.toISOString().slice(0, 10);
}

export function AdminQuotationsPage() {
  const [searchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canUpdate = hasPermission('quotations.update');
  const canApprove = hasPermission('quotations.approve');
  const canManageOrders = hasPermission('manufacturing.manage');

  const [quotations, setQuotations] = useState<AdminQuotationRecord[]>([]);
  const [settings, setSettings] = useState<AdminBusinessSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AdminQuotationStatus>(() => {
    const param = searchParams.get('status');
    return param && QUOTATION_STATUSES.includes(param as AdminQuotationStatus)
      ? (param as AdminQuotationStatus)
      : 'all';
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const handledQuoteIdRef = useRef<string | null>(null);

  // Selected quotation slide-over state
  const [selectedQuotation, setSelectedQuotation] = useState<AdminQuotationRecord | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Prepare / Revise Pricing Modal state
  const [pricingModalOpen, setPricingModalOpen] = useState(false);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([]);
  const [discountPercent, setDiscountPercent] = useState('0');
  const [freightAndPackingInr, setFreightAndPackingInr] = useState('0');
  const [gstPercent, setGstPercent] = useState('18');
  const [validUntilIso, setValidUntilIso] = useState(() => defaultValidUntilDate(15));
  const [termsAndConditions, setTermsAndConditions] = useState('');
  const [markApproved, setMarkApproved] = useState(false);
  const [savingVersion, setSavingVersion] = useState(false);
  const [pricingError, setPricingError] = useState<string | null>(null);

  // Convert to Order Modal state
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [advancePaidInr, setAdvancePaidInr] = useState('0');
  const [orderNotes, setOrderNotes] = useState('');
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  const loadQuotations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [quoteRes, settingsRes] = await Promise.allSettled([
        fetchAdminQuotations(),
        fetchAdminBusinessSettings(),
      ]);
      if (quoteRes.status === 'rejected') {
        throw quoteRes.reason;
      }
      setQuotations(quoteRes.value.items);
      if (settingsRes.status === 'fulfilled') {
        setSettings(settingsRes.value.settings);
      }
      setSelectedQuotation((prev) => {
        if (!prev) return null;
        return quoteRes.value.items.find((q) => q.id === prev.id) ?? null;
      });
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load quotation requests.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuotations();
  }, [loadQuotations]);

  useEffect(() => {
    const quoteIdParam = searchParams.get('quoteId');
    if (!quoteIdParam || handledQuoteIdRef.current === quoteIdParam || quotations.length === 0) {
      return;
    }
    const matched = quotations.find((q) => q.id === quoteIdParam);
    if (matched) {
      handledQuoteIdRef.current = quoteIdParam;
      setSelectedQuotation(matched);
    }
  }, [quotations, searchParams]);

  const filteredQuotations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return quotations.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.referenceNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.organizationName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.requestedProducts.some(
          (p) =>
            p.productCode.toLowerCase().includes(q) || p.productName.toLowerCase().includes(q)
        )
      );
    });
  }, [quotations, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    let pending = 0;
    let prepared = 0;
    let approved = 0;
    let converted = 0;
    for (const q of quotations) {
      if (q.status === 'submitted' || q.status === 'under_review') pending += 1;
      else if (q.status === 'quotation_prepared' || q.status === 'awaiting_customer_approval')
        prepared += 1;
      else if (q.status === 'approved') approved += 1;
      else if (q.status === 'converted_to_order') converted += 1;
    }
    return { pending, prepared, approved, converted };
  }, [quotations]);

  const openPricingModal = (quotation: AdminQuotationRecord) => {
    setPricingError(null);
    const existingVersion = quotation.activeVersion;

    if (existingVersion && existingVersion.lineItems.length > 0) {
      // Editing an existing staff-prepared revision keeps the prior staff-entered rates editable.
      setDraftItems(
        existingVersion.lineItems.map((item) => ({
          productId: item.productId,
          productCode: item.productCode,
          productName: item.productName,
          categoryName: item.categoryName,
          quantity: item.quantity,
          customizationDetails: item.customizationDetails,
          unitPriceInput: String(item.unitPriceInr),
          indicativeReferenceRateInr: item.indicativeReferenceRateInr,
        }))
      );
      setDiscountPercent(String(existingVersion.discountPercent));
      setFreightAndPackingInr(String(existingVersion.freightAndPackingInr));
      setGstPercent(String(existingVersion.gstPercent));
      setValidUntilIso(
        existingVersion.validUntilIso ||
          defaultValidUntilDate(settings?.quotation.defaultValidityDays ?? 15)
      );
      setTermsAndConditions(
        existingVersion.termsAndConditions ||
          settings?.quotation.defaultTermsAndConditions ||
          ''
      );
    } else {
      // First revision: NEVER auto-copy customer indicative rates as final commercial prices.
      // Staff must explicitly enter authorized unit rates.
      setDraftItems(
        quotation.requestedProducts.map((item) => ({
          productId: item.productId,
          productCode: item.productCode,
          productName: item.productName,
          categoryName: item.categoryName,
          quantity: item.quantity,
          customizationDetails: [
            item.customizationDetails,
            item.dimensions,
            item.materialFinishPreferences,
          ]
            .filter(Boolean)
            .join(' · '),
          unitPriceInput: '',
          indicativeReferenceRateInr: item.indicativeBaseRateInr,
        }))
      );
      setDiscountPercent('0');
      setFreightAndPackingInr('0');
      setGstPercent(String(settings?.quotation.defaultGstPercent ?? 18));
      setValidUntilIso(defaultValidUntilDate(settings?.quotation.defaultValidityDays ?? 15));
      setTermsAndConditions(
        settings?.quotation.defaultTermsAndConditions ||
          '1. Prices are ex-factory Chennai.\n2. 50% advance on order confirmation; balance prior to dispatch.\n3. Standard manufacturing lead time is 10–18 working days.'
      );
    }

    setMarkApproved(false);
    setPricingModalOpen(true);
  };

  const pricingPreview = useMemo(() => {
    let subtotal = 0;
    for (const item of draftItems) {
      const rate = Number(item.unitPriceInput);
      if (Number.isFinite(rate) && rate > 0) {
        subtotal += Math.round(rate * item.quantity);
      }
    }
    const discPct = Math.max(0, Math.min(50, Number(discountPercent) || 0));
    const discAmt = Math.round((subtotal * discPct) / 100);
    const freight = Math.max(0, Math.round(Number(freightAndPackingInr) || 0));
    const taxable = Math.max(0, subtotal - discAmt + freight);
    const gstPct = Math.max(0, Math.min(28, Number(gstPercent) || 0));
    const gstAmt = Math.round((taxable * gstPct) / 100);
    const grandTotal = taxable + gstAmt;
    return { subtotal, discAmt, freight, taxable, gstAmt, grandTotal };
  }, [draftItems, discountPercent, freightAndPackingInr, gstPercent]);

  const handleSaveVersion = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedQuotation) return;
    setPricingError(null);

    const parsedItems = [];
    for (const item of draftItems) {
      const rate = Number(item.unitPriceInput);
      if (!Number.isFinite(rate) || rate <= 0) {
        setPricingError(
          `Enter an explicit authorized unit price (INR) for ${item.productCode} — ${item.productName}.`
        );
        return;
      }
      parsedItems.push({
        productId: item.productId,
        productCode: item.productCode,
        productName: item.productName,
        categoryName: item.categoryName,
        quantity: Math.max(1, Math.round(item.quantity)),
        customizationDetails: item.customizationDetails,
        unitPriceInr: Math.round(rate),
        indicativeReferenceRateInr: item.indicativeReferenceRateInr,
      });
    }

    const discPct = canApprove ? Math.max(0, Math.min(50, Number(discountPercent) || 0)) : 0;
    const freight = Math.max(0, Math.round(Number(freightAndPackingInr) || 0));
    const gstPct = Math.max(0, Math.min(28, Number(gstPercent) || 0));

    setSavingVersion(true);
    try {
      const { quotation, version } = await createAdminQuotationVersion({
        quotationRequestId: selectedQuotation.id,
        lineItems: parsedItems,
        discountPercent: discPct,
        freightAndPackingInr: freight,
        gstPercent: gstPct,
        validUntilIso,
        termsAndConditions: termsAndConditions.trim(),
        markApproved: canApprove ? markApproved : false,
      });
      setPricingModalOpen(false);
      setSelectedQuotation(quotation);
      setFeedback(
        `Saved quotation ${quotation.referenceNumber} revision v${version.versionNumber} (${formatInr(
          version.grandTotalInr
        )}).`
      );
      await loadQuotations();
    } catch (err) {
      setPricingError(
        err instanceof AdminErpError ? err.message : 'Unable to save quotation revision.'
      );
    } finally {
      setSavingVersion(false);
    }
  };

  const handleStatusChange = async (nextStatus: AdminQuotationStatus) => {
    if (!selectedQuotation) return;
    setDetailError(null);
    setStatusBusy(true);
    try {
      const { quotation } = await updateAdminQuotationStatus({
        quotationRequestId: selectedQuotation.id,
        status: nextStatus,
      });
      setSelectedQuotation(quotation);
      setFeedback(
        `Updated ${quotation.referenceNumber} status to ${formatStatusLabel(nextStatus)}.`
      );
      await loadQuotations();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError ? err.message : 'Unable to update quotation status.'
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const handleAddNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedQuotation || !noteInput.trim()) return;
    setDetailError(null);
    setAddingNote(true);
    try {
      const { quotation } = await addAdminQuotationNote(selectedQuotation.id, noteInput.trim());
      setSelectedQuotation(quotation);
      setNoteInput('');
      await loadQuotations();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError ? err.message : 'Unable to save internal note.'
      );
    } finally {
      setAddingNote(false);
    }
  };

  const handlePrintPdf = async (quotation: AdminQuotationRecord) => {
    if (!quotation.activeVersion) return;
    const html = buildQuotationDocumentHtml(quotation, quotation.activeVersion, settings);
    printQuotationDocument(html);
    if (canUpdate) {
      try {
        const { quotation: updated } = await recordAdminQuotationSent({
          quotationRequestId: quotation.id,
          versionId: quotation.activeVersion.id,
          channel: 'pdf_download',
        });
        setSelectedQuotation(updated);
        await loadQuotations();
      } catch {
        // Non-blocking audit log on print
      }
    }
  };

  const handleRecordChannelDispatch = async (
    quotation: AdminQuotationRecord,
    channel: 'email' | 'whatsapp'
  ) => {
    if (!quotation.activeVersion || !canUpdate) return;
    try {
      const { quotation: updated } = await recordAdminQuotationSent({
        quotationRequestId: quotation.id,
        versionId: quotation.activeVersion.id,
        channel,
      });
      setSelectedQuotation(updated);
      setFeedback(
        `Recorded ${channel === 'email' ? 'Email' : 'WhatsApp'} dispatch for ${
          quotation.referenceNumber
        } (v${quotation.activeVersion.versionNumber}).`
      );
      await loadQuotations();
    } catch (err) {
      setDetailError(
        err instanceof AdminErpError ? err.message : 'Unable to record quotation dispatch.'
      );
    }
  };

  const handleCopySummary = async (quotation: AdminQuotationRecord) => {
    if (!quotation.activeVersion) return;
    const text = buildQuotationShareSummary(quotation, quotation.activeVersion);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(quotation.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setDetailError('Clipboard access unavailable in this browser context.');
    }
  };

  const handleConvertOrder = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedQuotation) return;
    setConvertError(null);
    setConverting(true);
    try {
      const { order } = await convertQuotationToOrder({
        quotationRequestId: selectedQuotation.id,
        expectedDeliveryDateIso: expectedDeliveryDate || null,
        advancePaidInr: Math.max(0, Math.round(Number(advancePaidInr) || 0)),
        notes: orderNotes.trim() || undefined,
      });
      setConvertModalOpen(false);
      setFeedback(
        `Converted ${selectedQuotation.referenceNumber} into Order ${order.orderNumber} (${formatInr(
          order.grandTotalInr
        )}).`
      );
      await loadQuotations();
    } catch (err) {
      setConvertError(
        err instanceof AdminErpError ? err.message : 'Unable to convert quotation to order.'
      );
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Business Management · Commercial Quotations"
        title="Quotation Management"
        description="Review immutable customer quote requests, prepare authorized factory pricing revisions with GST and terms, generate formal A4 PDFs, dispatch via Email or WhatsApp, and convert approved quotations into orders."
        actions={
          <button
            type="button"
            onClick={() => void loadQuotations()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Pending Pricing Review</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {kpis.pending}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Prepared / Sent</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {kpis.prepared}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Approved (Ready to Convert)</p>
          <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {kpis.approved}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Converted to Orders</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {kpis.converted}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filter Bar */}
      <AdminGlassPanel className="p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[#586070] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reference, customer, salon, email, phone, or PF model code..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <select
            aria-label="Filter quotations by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AdminQuotationStatus)}
            className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
          >
            <option value="all">All Statuses ({quotations.length})</option>
            {QUOTATION_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatStatusLabel(st)}
              </option>
            ))}
          </select>
        </div>
      </AdminGlassPanel>

      {/* Quotation List */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState
          code={error.code}
          message={error.message}
          onRetry={() => void loadQuotations()}
        />
      ) : filteredQuotations.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={quotations.length === 0 ? 'No quotation requests yet' : 'No matching quotations'}
            description={
              quotations.length === 0
                ? 'Customer requests submitted through the public Request Quotation workflow appear here automatically with immutable product snapshots.'
                : 'Try adjusting your search keywords or status filter.'
            }
          />
        </AdminGlassPanel>
      ) : (
        <AdminGlassPanel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">Reference &amp; Rev</th>
                  <th className="py-3 px-4 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Items</th>
                  <th className="py-3 px-4 font-medium text-right">Authorized Total</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredQuotations.map((q) => (
                  <tr
                    key={q.id}
                    onClick={() => {
                      setDetailError(null);
                      setSelectedQuotation(q);
                    }}
                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-5">
                      <div className="font-mono text-xs font-semibold text-[#202735] dark:text-slate-100">
                        {q.referenceNumber}
                      </div>
                      <div className="text-[11px] text-[#586070] dark:text-slate-400 mt-0.5">
                        {q.revisionNumber > 0 ? `Revision v${q.revisionNumber}` : 'Unpriced RFQ'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        {q.customerName}
                      </div>
                      <div className="text-xs text-[#586070] dark:text-slate-400">
                        {q.organizationName ? `${q.organizationName} · ` : ''}
                        {q.phone}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#202735] dark:text-slate-200">
                      <span className="font-mono tabular-nums">
                        {q.itemCount} models · {q.totalQuantity} units
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                      {q.activeVersion ? formatInr(q.activeVersion.grandTotalInr) : 'Pending'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      <span className={getStatusTextTone(q.status)}>
                        {formatStatusLabel(q.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs text-[#586070] dark:text-slate-400 whitespace-nowrap">
                      {formatShortDate(q.createdAtIso)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Quotation Detail & Commercial Workflow Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedQuotation)}
        title={selectedQuotation ? `${selectedQuotation.referenceNumber}` : 'Quotation'}
        subtitle={
          selectedQuotation
            ? `${selectedQuotation.customerName}${
                selectedQuotation.organizationName ? ` · ${selectedQuotation.organizationName}` : ''
              }`
            : undefined
        }
        onClose={() => setSelectedQuotation(null)}
      >
        {selectedQuotation && (
          <div className="space-y-6">
            {detailError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                {detailError}
              </div>
            )}

            {/* Primary Actions Bar */}
            <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-[#E9E0D3] dark:border-slate-800">
              {canUpdate && !selectedQuotation.convertedOrderId && (
                <button
                  type="button"
                  onClick={() => openPricingModal(selectedQuotation)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>
                    {selectedQuotation.activeVersion
                      ? `Revise Quote (v${selectedQuotation.revisionNumber + 1})`
                      : 'Prepare Priced Quotation'}
                  </span>
                </button>
              )}

              {selectedQuotation.activeVersion && (
                <>
                  <button
                    type="button"
                    onClick={() => void handlePrintPdf(selectedQuotation)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / PDF</span>
                  </button>

                  {selectedQuotation.email && (
                    <a
                      href={buildMailtoQuotationUrl(
                        selectedQuotation,
                        selectedQuotation.activeVersion
                      )}
                      onClick={() => void handleRecordChannelDispatch(selectedQuotation, 'email')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Email</span>
                    </a>
                  )}

                  {selectedQuotation.phone && (
                    <a
                      href={buildWhatsAppQuotationUrl(
                        selectedQuotation,
                        selectedQuotation.activeVersion
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void handleRecordChannelDispatch(selectedQuotation, 'whatsapp')
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>WhatsApp</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleCopySummary(selectedQuotation)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedId === selectedQuotation.id ? 'Copied' : 'Copy Text'}</span>
                  </button>
                </>
              )}

              {selectedQuotation.status === 'approved' &&
                !selectedQuotation.convertedOrderId &&
                canApprove &&
                canManageOrders && (
                  <button
                    type="button"
                    onClick={() => {
                      setConvertError(null);
                      setExpectedDeliveryDate(defaultValidUntilDate(14));
                      setAdvancePaidInr('0');
                      setOrderNotes('');
                      setConvertModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-600 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Convert to Order</span>
                  </button>
                )}

              {selectedQuotation.convertedOrderId && (
                <Link
                  to="/admin/orders"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Converted to Order → View Orders</span>
                </Link>
              )}
            </div>

            {/* Customer & Request Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs">
              <div className="space-y-1">
                <p className="text-[#586070] dark:text-slate-400">Customer Details</p>
                <p className="font-semibold text-[#202735] dark:text-slate-100">
                  {selectedQuotation.customerName}
                </p>
                {selectedQuotation.organizationName && (
                  <p className="text-[#586070] dark:text-slate-300">
                    {selectedQuotation.organizationName}
                  </p>
                )}
                <p className="text-[#586070] dark:text-slate-300">{selectedQuotation.phone}</p>
                <p className="text-[#586070] dark:text-slate-300">{selectedQuotation.email}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[#586070] dark:text-slate-400">Status &amp; Delivery</p>
                <p className={`font-semibold ${getStatusTextTone(selectedQuotation.status)}`}>
                  {formatStatusLabel(selectedQuotation.status)}
                </p>
                <p className="text-[#586070] dark:text-slate-300">
                  Delivery: {selectedQuotation.deliveryLocation || 'Not specified'}
                </p>
                <p className="text-[#586070] dark:text-slate-400">
                  Submitted: {formatDateTime(selectedQuotation.createdAtIso)}
                </p>
              </div>
            </div>

            {/* Workflow Status Transition */}
            {canUpdate && !selectedQuotation.convertedOrderId && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E9E0D3] dark:border-slate-800 text-xs">
                <span className="font-medium text-[#202735] dark:text-slate-200">
                  Update Quotation Status
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      'under_review',
                      'awaiting_customer_approval',
                      'approved',
                      'declined',
                      'expired',
                    ] as const
                  ).map((targetStatus) => {
                    if (targetStatus === 'approved' && !canApprove) return null;
                    if (
                      (targetStatus === 'approved' ||
                        targetStatus === 'awaiting_customer_approval') &&
                      !selectedQuotation.activeVersion
                    ) {
                      return null;
                    }
                    const isCurrent = selectedQuotation.status === targetStatus;
                    return (
                      <button
                        key={targetStatus}
                        type="button"
                        disabled={statusBusy || isCurrent}
                        onClick={() => void handleStatusChange(targetStatus)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-45 ${
                          isCurrent
                            ? 'bg-[#202735] dark:bg-amber-600 text-white border-transparent'
                            : 'border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800'
                        }`}
                      >
                        {formatStatusLabel(targetStatus)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Active Priced Revision */}
            {selectedQuotation.activeVersion && (
              <div className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white dark:bg-slate-900/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400">
                      Active Revision v{selectedQuotation.activeVersion.versionNumber}
                    </h3>
                    <p className="text-[11px] text-[#586070] dark:text-slate-400">
                      Prepared by {selectedQuotation.activeVersion.preparedByEmail} · Valid until{' '}
                      {selectedQuotation.activeVersion.validUntilIso}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                      {formatInr(selectedQuotation.activeVersion.grandTotalInr)}
                    </div>
                    <div className="text-[11px] text-[#586070] dark:text-slate-400">
                      Incl. {selectedQuotation.activeVersion.gstPercent}% GST
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-[#EFE8DC] dark:divide-slate-800 text-xs">
                  {selectedQuotation.activeVersion.lineItems.map((line, idx) => (
                    <div key={`${line.productId}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#202735] dark:text-slate-100">
                          {line.productCode}
                        </span>{' '}
                        <span className="text-[#202735] dark:text-slate-200">{line.productName}</span>
                        <div className="text-[11px] text-[#586070] dark:text-slate-400">
                          {line.quantity} × {formatInr(line.unitPriceInr)}
                          {line.customizationDetails ? ` · ${line.customizationDetails}` : ''}
                        </div>
                      </div>
                      <span className="font-mono font-medium tabular-nums text-[#202735] dark:text-slate-100 shrink-0">
                        {formatInr(line.lineTotalInr)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#E9E0D3] dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums text-[#586070] dark:text-slate-400">
                  <div>Subtotal: {formatInr(selectedQuotation.activeVersion.subtotalInr)}</div>
                  <div>
                    Discount ({selectedQuotation.activeVersion.discountPercent}%): -
                    {formatInr(selectedQuotation.activeVersion.discountAmountInr)}
                  </div>
                  <div>
                    Freight: {formatInr(selectedQuotation.activeVersion.freightAndPackingInr)}
                  </div>
                  <div>
                    GST ({selectedQuotation.activeVersion.gstPercent}%):{' '}
                    {formatInr(selectedQuotation.activeVersion.gstAmountInr)}
                  </div>
                </div>

                {selectedQuotation.activeVersion.sentAtIso && (
                  <div className="pt-2 border-t border-[#EFE8DC] dark:border-slate-800 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                    <Send className="w-3 h-3" />
                    <span>
                      Last dispatched via{' '}
                      {formatStatusLabel(selectedQuotation.activeVersion.sentVia || 'email')} on{' '}
                      {formatDateTime(selectedQuotation.activeVersion.sentAtIso)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Immutable Customer Requested Product Snapshots */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Customer Requested Products (Immutable Snapshot)
              </h3>
              <div className="space-y-2">
                {selectedQuotation.requestedProducts.map((item, index) => (
                  <div
                    key={`${item.productId}-${index}`}
                    className="p-3 rounded-xl border border-[#E9E0D3] dark:border-slate-800 text-xs flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#202735] dark:text-slate-100">
                        <span className="font-mono text-[#9B4D17] dark:text-amber-400">
                          {item.productCode}
                        </span>{' '}
                        — {item.productName}
                      </div>
                      <div className="text-[#586070] dark:text-slate-400 mt-0.5">
                        {item.categoryName} · Qty: <strong className="font-mono">{item.quantity}</strong>
                      </div>
                      {(item.customizationDetails ||
                        item.dimensions ||
                        item.materialFinishPreferences) && (
                        <div className="text-[11px] text-[#586070] dark:text-slate-400 mt-1">
                          {[
                            item.customizationDetails,
                            item.dimensions && `Dims: ${item.dimensions}`,
                            item.materialFinishPreferences &&
                              `Finish: ${item.materialFinishPreferences}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-[#586070] dark:text-slate-400">
                        {item.indicativeBaseRateInr
                          ? formatInr(item.indicativeBaseRateInr)
                          : 'Quote only'}
                      </div>
                      <div className="text-[10px] text-[#586070]/80 dark:text-slate-500">
                        Indicative ref.
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              {selectedQuotation.additionalRequirements && (
                <p className="mt-2 p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/60 text-xs text-[#202735] dark:text-slate-200">
                  <span className="font-semibold">Customer Notes:</span>{' '}
                  {selectedQuotation.additionalRequirements}
                </p>
              )}
            </div>

            {/* Revision History */}
            {selectedQuotation.versions.length > 1 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                  Revision History ({selectedQuotation.versions.length})
                </h3>
                <div className="space-y-1.5 text-xs">
                  {selectedQuotation.versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="px-3 py-2 rounded-lg border border-[#EFE8DC] dark:border-slate-800 flex items-center justify-between"
                    >
                      <span>
                        <strong className="font-mono">v{ver.versionNumber}</strong> ·{' '}
                        {ver.preparedByEmail} · {formatShortDate(ver.createdAtIso)}
                      </span>
                      <span className="font-mono font-semibold text-[#202735] dark:text-slate-100">
                        {formatInr(ver.grandTotalInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Isolated Internal Notes */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Internal Staff Notes (Never visible to customers)
              </h3>
              {canUpdate && (
                <form onSubmit={handleAddNote} className="flex gap-2 mb-3">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add confidential pricing, margin, or negotiation note..."
                    className="flex-1 px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={addingNote || !noteInput.trim()}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white disabled:opacity-50 cursor-pointer"
                  >
                    {addingNote ? 'Adding...' : 'Add Note'}
                  </button>
                </form>
              )}

              {selectedQuotation.internalNotes.length === 0 ? (
                <p className="text-xs text-[#586070] dark:text-slate-400">
                  No internal notes added yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedQuotation.internalNotes.map((note) => (
                    <div
                      key={note.id}
                      className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 text-xs"
                    >
                      <p className="text-[#202735] dark:text-slate-100">{note.note}</p>
                      <p className="mt-1 text-[11px] text-[#586070] dark:text-slate-400">
                        {note.authorEmail} · {formatDateTime(note.createdAtIso)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AdminSlideOver>

      {/* Prepare / Revise Quotation Pricing Modal */}
      <AdminModal
        open={pricingModalOpen}
        title={
          selectedQuotation
            ? `Prepare Quotation ${selectedQuotation.referenceNumber} (Rev v${
                selectedQuotation.revisionNumber + 1
              })`
            : 'Prepare Quotation'
        }
        subtitle="Enter explicit authorized unit prices in INR. Customer indicative rates are displayed for reference only and never auto-submitted."
        onClose={() => setPricingModalOpen(false)}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSaveVersion} className="space-y-5">
          {pricingError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {pricingError}
            </div>
          )}

          <div className="overflow-x-auto border border-[#E9E0D3] dark:border-slate-800 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF8F4] dark:bg-slate-800/80 border-b border-[#E9E0D3] dark:border-slate-700 text-[#586070] dark:text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Product</th>
                  <th className="py-2.5 px-3 font-medium w-20 text-right">Qty</th>
                  <th className="py-2.5 px-3 font-medium text-right">Indicative Ref.</th>
                  <th className="py-2.5 px-3 font-medium w-40 text-right">Authorized Rate (INR) *</th>
                  <th className="py-2.5 px-3 font-medium text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800">
                {draftItems.map((item, index) => {
                  const rate = Number(item.unitPriceInput);
                  const lineTotal = Number.isFinite(rate) && rate > 0 ? rate * item.quantity : 0;
                  return (
                    <tr key={`${item.productId}-${index}`}>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#202735] dark:text-slate-100">
                          <span className="font-mono text-[#9B4D17] dark:text-amber-400">
                            {item.productCode}
                          </span>{' '}
                          — {item.productName}
                        </div>
                        <input
                          type="text"
                          value={item.customizationDetails}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === index ? { ...row, customizationDetails: e.target.value } : row
                              )
                            )
                          }
                          placeholder="Finish / customisation note..."
                          className="mt-1 w-full px-2 py-1 rounded-lg text-[11px] bg-white dark:bg-slate-800 border border-[#E9E0D3] dark:border-slate-700 text-[#586070] dark:text-slate-300"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === index
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                  : row
                              )
                            )
                          }
                          className="w-16 px-2 py-1.5 rounded-lg text-right font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#586070] dark:text-slate-400">
                        {item.indicativeReferenceRateInr
                          ? formatInr(item.indicativeReferenceRateInr)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={1}
                          step={50}
                          required
                          placeholder="Enter rate"
                          value={item.unitPriceInput}
                          onChange={(e) =>
                            setDraftItems((prev) =>
                              prev.map((row, i) =>
                                i === index ? { ...row, unitPriceInput: e.target.value } : row
                              )
                            )
                          }
                          className="w-32 px-2.5 py-1.5 rounded-lg text-right font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                        {lineTotal > 0 ? formatInr(lineTotal) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Commercial Charges & GST */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Discount % {canApprove ? '' : '(Approval Role Only)'}
              </label>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                disabled={!canApprove}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 disabled:opacity-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Freight &amp; Packing (INR)
              </label>
              <input
                type="number"
                min={0}
                step={100}
                value={freightAndPackingInr}
                onChange={(e) => setFreightAndPackingInr(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                GST %
              </label>
              <input
                type="number"
                min={0}
                max={28}
                step={0.5}
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Valid Until
              </label>
              <input
                type="date"
                required
                value={validUntilIso}
                onChange={(e) => setValidUntilIso(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          {/* Live Totals Summary */}
          <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700 flex flex-wrap items-center justify-between gap-4 text-xs font-mono tabular-nums">
            <div className="flex flex-wrap gap-4 text-[#586070] dark:text-slate-300">
              <span>Subtotal: {formatInr(pricingPreview.subtotal)}</span>
              <span>Discount: -{formatInr(pricingPreview.discAmt)}</span>
              <span>Freight: {formatInr(pricingPreview.freight)}</span>
              <span>GST: {formatInr(pricingPreview.gstAmt)}</span>
            </div>
            <div className="text-base font-bold text-[#202735] dark:text-slate-100">
              Grand Total: {formatInr(pricingPreview.grandTotal)}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Commercial Terms &amp; Conditions
            </label>
            <textarea
              rows={3}
              value={termsAndConditions}
              onChange={(e) => setTermsAndConditions(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl text-xs bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          {canApprove && (
            <label className="inline-flex items-center gap-2 text-xs text-[#202735] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={markApproved}
                onChange={(e) => setMarkApproved(e.target.checked)}
                className="accent-[#9B4D17]"
              />
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Mark this quotation revision as Approved immediately</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setPricingModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingVersion}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {savingVersion
                ? 'Saving Revision...'
                : markApproved
                  ? 'Save & Approve Quotation'
                  : 'Save Quotation Revision'}
            </button>
          </div>
        </form>
      </AdminModal>

      {/* Convert Approved Quotation to Order Modal */}
      <AdminModal
        open={convertModalOpen}
        title="Convert Approved Quotation to Order"
        subtitle={
          selectedQuotation
            ? `${selectedQuotation.referenceNumber} · ${formatInr(
                selectedQuotation.activeVersion?.grandTotalInr
              )}`
            : undefined
        }
        onClose={() => setConvertModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleConvertOrder} className="space-y-4">
          {convertError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {convertError}
            </div>
          )}

          <p className="text-xs text-[#586070] dark:text-slate-400 leading-relaxed">
            This executes an atomic Firestore transaction creating a confirmed manufacturing order
            from the approved quotation revision and locking the quotation against duplicate
            conversion.
          </p>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Expected Delivery Date
            </label>
            <input
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Advance Received (INR)
            </label>
            <input
              type="number"
              min={0}
              step={500}
              value={advancePaidInr}
              onChange={(e) => setAdvancePaidInr(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
              Production / Dispatch Notes
            </label>
            <textarea
              rows={3}
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Upholstery shade confirmation, transport contact, or packaging instructions..."
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setConvertModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={converting}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-60 cursor-pointer"
            >
              {converting ? 'Creating Order...' : 'Confirm & Create Order'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
