import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  fetchAdminDashboardData,
  fetchAdminInventory,
  fetchAdminInvoices,
  fetchAdminOrders,
  fetchAdminQuotations,
} from '../../services/adminErpService';
import type {
  AdminDashboardData,
  AdminInventoryItemRecord,
  AdminInvoiceRecord,
  AdminOrderRecord,
  AdminQuotationRecord,
} from '../../types/adminErp';
import {
  AdminBarChart,
  AdminBreakdownBars,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminPageHeader,
  formatInr,
  formatStatusLabel,
} from '../../components/admin/AdminUiPrimitives';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function AdminReportsPage() {
  const { hasPermission } = useAuthorization();
  const canReadBilling = hasPermission('billing.read');
  const canReadInventory = hasPermission('inventory.read');

  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [quotations, setQuotations] = useState<AdminQuotationRecord[]>([]);
  const [invoices, setInvoices] = useState<AdminInvoiceRecord[]>([]);
  const [inventory, setInventory] = useState<AdminInventoryItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, ordRes, quoteRes, invRes, stockRes] = await Promise.allSettled([
        fetchAdminDashboardData(),
        fetchAdminOrders(),
        fetchAdminQuotations(),
        canReadBilling ? fetchAdminInvoices() : Promise.resolve({ items: [] }),
        canReadInventory ? fetchAdminInventory() : Promise.resolve({ items: [] }),
      ]);
      if (dashRes.status === 'rejected') {
        throw dashRes.reason;
      }
      setDashboard(dashRes.value);
      setOrders(ordRes.status === 'fulfilled' ? ordRes.value.items : []);
      setQuotations(quoteRes.status === 'fulfilled' ? quoteRes.value.items : []);
      setInvoices(invRes.status === 'fulfilled' ? invRes.value.items : []);
      setInventory(stockRes.status === 'fulfilled' ? stockRes.value.items : []);
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load reports and analytics.')
      );
    } finally {
      setLoading(false);
    }
  }, [canReadBilling, canReadInventory]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const conversionMetrics = useMemo(() => {
    if (!dashboard) return { totalQuotes: 0, approvalRate: 0, orderConversionRate: 0, avgOrderValue: 0 };
    const counts = dashboard.quotationStatusCounts;
    const totalQuotes = Object.values(counts).reduce((sum, v) => sum + v, 0);
    const approvedOrConverted = (counts.approved || 0) + (counts.converted_to_order || 0);
    const converted = counts.converted_to_order || 0;
    const nonCancelledOrders = orders.filter((o) => o.status !== 'cancelled').length;

    return {
      totalQuotes,
      approvalRate: totalQuotes > 0 ? Math.round((approvedOrConverted / totalQuotes) * 100) : 0,
      orderConversionRate: totalQuotes > 0 ? Math.round((converted / totalQuotes) * 100) : 0,
      avgOrderValue:
        nonCancelledOrders > 0
          ? Math.round(dashboard.kpis.verifiedOrderRevenueInr / nonCancelledOrders)
          : 0,
    };
  }, [dashboard, orders]);

  const handleExportOrdersCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `priya-furniture-orders-${today}.csv`,
      [
        'Order Number',
        'Quotation Ref',
        'Customer',
        'Organisation',
        'Status',
        'Grand Total (INR)',
        'Advance Paid (INR)',
        'Balance Due (INR)',
        'Payment Status',
        'Expected Delivery',
        'Created At',
      ],
      orders.map((o) => [
        o.orderNumber,
        o.quotationReferenceNumber,
        o.customerName,
        o.organizationName,
        o.status,
        o.grandTotalInr,
        o.advancePaidInr,
        Math.max(0, o.grandTotalInr - o.advancePaidInr),
        o.paymentStatus,
        o.expectedDeliveryDateIso || '',
        o.createdAtIso || '',
      ])
    );
  };

  const handleExportQuotationsCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `priya-furniture-quotations-${today}.csv`,
      [
        'Reference',
        'Customer',
        'Organisation',
        'Phone',
        'Email',
        'Status',
        'Items',
        'Total Units',
        'Revision',
        'Quoted Total (INR)',
        'Submitted At',
      ],
      quotations.map((q) => [
        q.referenceNumber,
        q.customerName,
        q.organizationName,
        q.phone,
        q.email,
        q.status,
        q.itemCount,
        q.totalQuantity,
        q.revisionNumber,
        q.activeVersion ? q.activeVersion.grandTotalInr : '',
        q.createdAtIso || '',
      ])
    );
  };

  const handleExportInvoicesCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `priya-furniture-gst-invoices-${today}.csv`,
      [
        'Invoice Number',
        'Type',
        'Order Number',
        'Customer',
        'Organisation',
        'Customer GSTIN',
        'Subtotal (INR)',
        'GST %',
        'GST Amount (INR)',
        'Grand Total (INR)',
        'Paid (INR)',
        'Balance Due (INR)',
        'Status',
        'Issued Date',
      ],
      invoices.map((inv) => [
        inv.invoiceNumber,
        inv.type,
        inv.orderNumber,
        inv.customerName,
        inv.organizationName,
        inv.customerGstin,
        inv.subtotalInr,
        inv.gstPercent,
        inv.gstAmountInr,
        inv.grandTotalInr,
        inv.amountPaidInr,
        inv.balanceDueInr,
        inv.status,
        inv.issueDateIso,
      ])
    );
  };

  const handleExportInventoryCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(
      `priya-furniture-inventory-${today}.csv`,
      [
        'SKU',
        'Material / Component',
        'Category',
        'Unit',
        'On Hand',
        'Reserved',
        'Available',
        'Reorder Level',
        'Unit Cost (INR)',
        'Stock Valuation (INR)',
        'Supplier',
        'Location',
      ],
      inventory.map((item) => [
        item.sku,
        item.name,
        item.category,
        item.unit,
        item.quantityOnHand,
        item.reservedQuantity,
        Math.max(0, item.quantityOnHand - item.reservedQuantity),
        item.reorderLevel,
        item.unitCostInr,
        Math.round(item.quantityOnHand * item.unitCostInr),
        item.supplierName,
        item.location,
      ])
    );
  };

  const gstAndStockSummary = useMemo(() => {
    let totalTaxableInr = 0;
    let totalGstCollectedInr = 0;
    let totalInvoicedInr = 0;
    let totalReceivableInr = 0;
    for (const inv of invoices) {
      // Never double-count cancelled invoices or Proformas superseded by a final GST Tax Invoice
      if (inv.status === 'cancelled' || Boolean(inv.supersededByInvoiceId)) continue;
      totalInvoicedInr += inv.grandTotalInr;
      totalReceivableInr += inv.balanceDueInr;
      // Only formal GST Tax Invoices contribute to statutory GST taxable & tax figures
      if (inv.type === 'tax_invoice') {
        totalTaxableInr += inv.taxableAmountInr;
        totalGstCollectedInr += inv.gstAmountInr;
      }
    }
    let stockValuationInr = 0;
    let lowStockCount = 0;
    for (const item of inventory) {
      stockValuationInr += item.quantityOnHand * item.unitCostInr;
      if (item.quantityOnHand - item.reservedQuantity <= item.reorderLevel) {
        lowStockCount += 1;
      }
    }
    return {
      totalTaxableInr: Math.round(totalTaxableInr),
      totalGstCollectedInr: Math.round(totalGstCollectedInr),
      totalInvoicedInr: Math.round(totalInvoicedInr),
      totalReceivableInr: Math.round(totalReceivableInr),
      stockValuationInr: Math.round(stockValuationInr),
      lowStockCount,
    };
  }, [invoices, inventory]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Finance & Analytics · Verified ERP Reporting"
        title="Reports & Analytics"
        description="Executive summaries of verified order revenue, GST invoicing, quotation conversion, workshop inventory valuation, and furniture model demand — derived exclusively from live Firestore records."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadReports()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={quotations.length === 0}
              onClick={handleExportQuotationsCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[#202735] dark:text-slate-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Quotations CSV</span>
            </button>
            <button
              type="button"
              disabled={orders.length === 0}
              onClick={handleExportOrdersCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[#202735] dark:text-slate-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Orders CSV</span>
            </button>
            {canReadBilling && (
              <button
                type="button"
                disabled={invoices.length === 0}
                onClick={handleExportInvoicesCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>GST Invoices CSV</span>
              </button>
            )}
            {canReadInventory && (
              <button
                type="button"
                disabled={inventory.length === 0}
                onClick={handleExportInventoryCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[#202735] dark:text-slate-100 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Inventory CSV</span>
              </button>
            )}
          </>
        }
      />

      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error || !dashboard ? (
        <AdminErrorState
          code={error?.code}
          message={error?.message || 'Unable to load analytics.'}
          onRetry={() => void loadReports()}
        />
      ) : (
        <>
          {/* Headline Commercial Metrics */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <AdminGlassPanel className="p-4">
              <p className="text-xs text-[#586070] dark:text-slate-400">Verified Order Revenue</p>
              <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
                {formatInr(dashboard.kpis.verifiedOrderRevenueInr)}
              </p>
              <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
                Collected: {formatInr(dashboard.kpis.collectedAdvanceInr)}
              </p>
            </AdminGlassPanel>

            <AdminGlassPanel className="p-4">
              <p className="text-xs text-[#586070] dark:text-slate-400">Approved Quote Pipeline</p>
              <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
                {formatInr(dashboard.kpis.approvedPipelineValueInr)}
              </p>
              <p className="text-[11px] text-[#586070] dark:text-slate-400 mt-0.5">
                {dashboard.kpis.approvedQuotations} awaiting conversion
              </p>
            </AdminGlassPanel>

            <AdminGlassPanel className="p-4">
              <p className="text-xs text-[#586070] dark:text-slate-400">Quotation Approval Rate</p>
              <p className="mt-1 font-display text-2xl font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                {conversionMetrics.approvalRate}%
              </p>
              <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
                Order conversion: {conversionMetrics.orderConversionRate}%
              </p>
            </AdminGlassPanel>

            <AdminGlassPanel className="p-4">
              <p className="text-xs text-[#586070] dark:text-slate-400">Average Order Value</p>
              <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
                {conversionMetrics.avgOrderValue > 0
                  ? formatInr(conversionMetrics.avgOrderValue)
                  : '—'}
              </p>
              <p className="text-[11px] text-[#586070] dark:text-slate-400 mt-0.5">
                Across {orders.filter((o) => o.status !== 'cancelled').length} verified orders
              </p>
            </AdminGlassPanel>
          </section>

          {/* GST Billing & Stores Valuation Summary */}
          {(canReadBilling || canReadInventory) && (
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {canReadBilling && (
                <>
                  <AdminGlassPanel className="p-4">
                    <p className="text-xs text-[#586070] dark:text-slate-400">Total Billed (GST Incl.)</p>
                    <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
                      {formatInr(gstAndStockSummary.totalInvoicedInr)}
                    </p>
                    <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
                      Taxable: {formatInr(gstAndStockSummary.totalTaxableInr)}
                    </p>
                  </AdminGlassPanel>
                  <AdminGlassPanel className="p-4">
                    <p className="text-xs text-[#586070] dark:text-slate-400">GST Tax Billed</p>
                    <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
                      {formatInr(gstAndStockSummary.totalGstCollectedInr)}
                    </p>
                    <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
                      {invoices.filter((i) => i.status !== 'cancelled').length} active invoices
                    </p>
                  </AdminGlassPanel>
                  <AdminGlassPanel className="p-4">
                    <p className="text-xs text-[#586070] dark:text-slate-400">Outstanding Receivables</p>
                    <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
                      {formatInr(gstAndStockSummary.totalReceivableInr)}
                    </p>
                    <p className="text-[11px] text-[#586070] dark:text-slate-400 mt-0.5">
                      Pending balance across invoices
                    </p>
                  </AdminGlassPanel>
                </>
              )}
              {canReadInventory && (
                <AdminGlassPanel className="p-4">
                  <p className="text-xs text-[#586070] dark:text-slate-400">Workshop Stock Valuation</p>
                  <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
                    {formatInr(gstAndStockSummary.stockValuationInr)}
                  </p>
                  <p className="text-[11px] text-[#586070] dark:text-slate-400 font-mono mt-0.5">
                    {inventory.length} SKUs · {gstAndStockSummary.lowStockCount} low stock
                  </p>
                </AdminGlassPanel>
              )}
            </section>
          )}

          {/* 6-Month Revenue & Volume Charts */}
          <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <AdminGlassPanel className="p-5">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Monthly Verified Revenue (INR)
              </h2>
              <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5 mb-4">
                Confirmed and delivered orders grouped by creation month.
              </p>
              <AdminBarChart
                data={dashboard.monthlySeries.map((pt) => ({
                  label: pt.label,
                  value: pt.revenueInr,
                }))}
                valueFormatter={(v) => (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`)}
                primaryLabel="Order Revenue"
              />
            </AdminGlassPanel>

            <AdminGlassPanel className="p-5">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Enquiries vs. Orders Volume
              </h2>
              <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5 mb-4">
                6-month funnel comparison from customer lead intake to confirmed orders.
              </p>
              <AdminBarChart
                data={dashboard.monthlySeries.map((pt) => ({
                  label: pt.label,
                  value: pt.enquiries + pt.quotations,
                  secondaryValue: pt.orders,
                }))}
                primaryLabel="Enquiries & RFQs"
                secondaryLabel="Confirmed Orders"
              />
            </AdminGlassPanel>
          </section>

          {/* Breakdowns Grid */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <AdminGlassPanel className="p-5 space-y-3">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Quotation Pipeline Funnel
              </h2>
              <AdminBreakdownBars
                items={Object.entries(dashboard.quotationStatusCounts)
                  .filter(([, count]) => count > 0)
                  .map(([status, count]) => ({
                    label: formatStatusLabel(status),
                    value: count,
                  }))}
              />
            </AdminGlassPanel>

            <AdminGlassPanel className="p-5 space-y-3">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Order Fulfillment Stages
              </h2>
              <AdminBreakdownBars
                items={Object.entries(dashboard.orderStatusCounts)
                  .filter(([, count]) => count > 0)
                  .map(([status, count]) => ({
                    label: formatStatusLabel(status),
                    value: count,
                    toneClass:
                      status === 'delivered'
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : 'bg-[#202735] dark:bg-slate-400',
                  }))}
              />
            </AdminGlassPanel>

            <AdminGlassPanel className="p-5 space-y-3">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Customer Category Mix
              </h2>
              <AdminBreakdownBars
                items={[
                  {
                    label: 'Business / Salons',
                    value: dashboard.customerCategoryCounts.business || 0,
                  },
                  {
                    label: 'Individual Buyers',
                    value: dashboard.customerCategoryCounts.individual || 0,
                    toneClass: 'bg-[#202735] dark:bg-slate-400',
                  },
                  {
                    label: 'Dealers & Partners',
                    value: dashboard.customerCategoryCounts.partner || 0,
                    toneClass: 'bg-emerald-600 dark:bg-emerald-500',
                  },
                ]}
              />
            </AdminGlassPanel>
          </section>

          {/* Product Demand Performance */}
          <AdminGlassPanel className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E9E0D3] dark:border-slate-800">
              <h2 className="font-display text-base font-medium text-[#202735] dark:text-slate-100">
                Product Demand &amp; Revenue Performance
              </h2>
              <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5">
                Top requested and ordered Priya Furniture models computed from verified quotations and orders.
              </p>
            </div>
            {dashboard.topProducts.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#586070] dark:text-slate-400">
                Product demand rankings will appear automatically as quotation requests and orders are recorded.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                      <th className="py-3 px-5 font-medium">Model</th>
                      <th className="py-3 px-4 font-medium">Collection</th>
                      <th className="py-3 px-4 font-medium text-right">Quoted Units</th>
                      <th className="py-3 px-4 font-medium text-right">Ordered Units</th>
                      <th className="py-3 px-5 font-medium text-right">Verified Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80">
                    {dashboard.topProducts.map((item) => (
                      <tr key={`${item.productCode}-${item.productName}`}>
                        <td className="py-3 px-5 font-medium text-[#202735] dark:text-slate-100">
                          <span className="font-mono text-[#9B4D17] dark:text-amber-400">
                            {item.productCode}
                          </span>{' '}
                          — {item.productName}
                        </td>
                        <td className="py-3 px-4 text-[#586070] dark:text-slate-400">
                          {item.categoryName}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#202735] dark:text-slate-200">
                          {item.requestedQty}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#202735] dark:text-slate-200">
                          {item.orderedQty}
                        </td>
                        <td className="py-3 px-5 text-right font-mono font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                          {item.revenueInr > 0 ? formatInr(item.revenueInr) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminGlassPanel>
        </>
      )}
    </div>
  );
}
