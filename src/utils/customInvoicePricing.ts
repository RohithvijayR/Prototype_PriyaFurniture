export interface DirectInvoiceDraftItem {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  categoryName: string;
  customizationDetails: string;
  quantity: number;
  unitPriceInr: number;
}

export interface DirectInvoiceTotals {
  subtotalInr: number;
  discountAmountInr: number;
  freightAndPackingInr: number;
  taxableAmountInr: number;
  gstPercent: number;
  gstAmountInr: number;
  grandTotalInr: number;
  amountPaidInr: number;
  balanceDueInr: number;
}

function roundInr(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeDirectInvoiceTotals(params: {
  items: ReadonlyArray<Pick<DirectInvoiceDraftItem, 'quantity' | 'unitPriceInr'>>;
  discountPercent: number;
  freightAndPackingInr: number;
  gstPercent: number;
  initialPaymentAmountInr?: number;
}): DirectInvoiceTotals {
  const safeDiscountPercent = Number.isFinite(params.discountPercent)
    ? Math.min(100, Math.max(0, params.discountPercent))
    : 0;
  const safeFreight = Number.isFinite(params.freightAndPackingInr)
    ? Math.max(0, params.freightAndPackingInr)
    : 0;
  const safeGstPercent = Number.isFinite(params.gstPercent)
    ? Math.min(28, Math.max(0, params.gstPercent))
    : 0;

  const subtotalInr = roundInr(
    params.items.reduce((sum, item) => {
      const qty = Number.isFinite(item.quantity) ? Math.max(0, Math.floor(item.quantity)) : 0;
      const rate = Number.isFinite(item.unitPriceInr) ? Math.max(0, item.unitPriceInr) : 0;
      return sum + roundInr(qty * rate);
    }, 0)
  );

  const discountAmountInr = roundInr((subtotalInr * safeDiscountPercent) / 100);
  const taxableAmountInr = Math.max(0, roundInr(subtotalInr - discountAmountInr + safeFreight));
  const gstAmountInr = roundInr((taxableAmountInr * safeGstPercent) / 100);
  const grandTotalInr = roundInr(taxableAmountInr + gstAmountInr);

  const rawPaid = Number(params.initialPaymentAmountInr ?? 0);
  const amountPaidInr =
    Number.isFinite(rawPaid) && rawPaid > 0 ? Math.min(grandTotalInr, roundInr(rawPaid)) : 0;
  const balanceDueInr = Math.max(0, roundInr(grandTotalInr - amountPaidInr));

  return {
    subtotalInr,
    discountAmountInr,
    freightAndPackingInr: roundInr(safeFreight),
    taxableAmountInr,
    gstPercent: safeGstPercent,
    gstAmountInr,
    grandTotalInr,
    amountPaidInr,
    balanceDueInr,
  };
}
