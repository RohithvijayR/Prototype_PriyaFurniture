import type { AdminBusinessSettingsRecord, AdminInvoiceRecord } from '../types/adminErp';
import { printQuotationDocument } from './quotationDocument';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function buildInvoiceDocumentHtml(
  invoice: AdminInvoiceRecord,
  settings?: AdminBusinessSettingsRecord | null
): string {
  const company = settings?.general.companyDisplayName || 'Priya Furniture';
  const legalName = settings?.general.legalEntityName || company;
  const phone = settings?.general.contactPhone || '+91 90030 21099';
  const email = settings?.general.contactEmail || '';
  const gstin = settings?.general.gstNumber || '';
  const pan = settings?.general.panNumber || '';
  const addressParts = [
    settings?.general.factoryAddress,
    settings?.general.city,
    settings?.general.state,
    settings?.general.postalCode,
  ].filter(Boolean);

  const docTitle = invoice.type === 'proforma' ? 'PROFORMA INVOICE' : 'GST TAX INVOICE';

  const rowsHtml = invoice.items
    .map(
      (item, index) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #e5ded3;text-align:center;">${index + 1}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5ded3;">
          <div style="font-weight:600;color:#202735;">${escapeHtml(item.productCode)} — ${escapeHtml(item.productName)}</div>
          <div style="font-size:11px;color:#586070;margin-top:2px;">${escapeHtml(item.categoryName)}${
            item.customizationDetails ? ` · ${escapeHtml(item.customizationDetails)}` : ''
          }</div>
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5ded3;text-align:right;font-variant-numeric:tabular-nums;">${item.quantity}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5ded3;text-align:right;font-variant-numeric:tabular-nums;">${formatInr(item.unitPriceInr)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e5ded3;text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">${formatInr(item.lineTotalInr)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)} ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #202735; margin: 0; padding: 24px; background: #fff; font-size: 13px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #202735; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-family: Georgia, serif; font-size: 24px; font-weight: 600; color: #202735; margin: 0; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
    .box { background: #faf8f4; border: 1px solid #d9cbb8; border-radius: 8px; padding: 12px 14px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #202735; color: #fff; font-weight: 500; font-size: 12px; padding: 10px 8px; text-align: left; }
    .totals { width: 330px; margin-left: auto; margin-top: 16px; }
    .totals-row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #eee7dc; font-variant-numeric: tabular-nums; }
    .totals-grand { display: flex; justify-content: space-between; padding: 10px 0; font-size: 16px; font-weight: 700; color: #202735; border-top: 2px solid #202735; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .bank { margin-top: 22px; padding-top: 14px; border-top: 1px solid #d9cbb8; font-size: 11.5px; color: #464e5e; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="brand">${escapeHtml(legalName)}</h1>
      <div style="font-size:12px;color:#586070;margin-top:4px;">Commercial Salon &amp; Institutional Furniture Manufacturing</div>
      ${addressParts.length > 0 ? `<div style="font-size:12px;color:#586070;margin-top:4px;">${escapeHtml(addressParts.join(', '))}</div>` : ''}
      <div style="font-size:12px;color:#586070;margin-top:2px;">Phone: ${escapeHtml(phone)}${email ? ` · Email: ${escapeHtml(email)}` : ''}</div>
      ${gstin ? `<div style="font-size:12px;color:#202735;font-weight:600;margin-top:2px;">GSTIN: ${escapeHtml(gstin)}${pan ? ` · PAN: ${escapeHtml(pan)}` : ''}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;letter-spacing:0.08em;color:#9B4D17;font-weight:600;">${escapeHtml(docTitle)}</div>
      <div style="font-size:18px;font-weight:700;margin-top:2px;">${escapeHtml(invoice.invoiceNumber)}</div>
      <div style="font-size:12px;color:#586070;margin-top:4px;">${
        invoice.orderId
          ? `Order Ref: ${escapeHtml(invoice.orderNumber)}`
          : 'Reference: Direct / Offline Sale'
      }</div>
      <div style="font-size:12px;color:#586070;">Issue Date: ${escapeHtml(invoice.issueDateIso)}</div>
      <div style="font-size:12px;color:#586070;">Due Date: ${escapeHtml(invoice.dueDateIso)}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div class="box">
      <div style="font-size:11px;color:#9B4D17;font-weight:600;margin-bottom:4px;">BILLED TO</div>
      <div style="font-weight:600;font-size:14px;">${escapeHtml(invoice.customerName)}</div>
      ${invoice.organizationName ? `<div>${escapeHtml(invoice.organizationName)}</div>` : ''}
      ${invoice.billingAddress ? `<div style="color:#586070;margin-top:2px;">${escapeHtml(invoice.billingAddress)}</div>` : ''}
      ${
        invoice.customerPhone || invoice.customerEmail
          ? `<div style="color:#586070;">${escapeHtml(
              [invoice.customerPhone, invoice.customerEmail].filter(Boolean).join(' · ')
            )}</div>`
          : ''
      }
      ${invoice.customerGstin ? `<div style="font-weight:600;margin-top:4px;">Buyer GSTIN: ${escapeHtml(invoice.customerGstin)}</div>` : ''}
    </div>
    <div class="box">
      <div style="font-size:11px;color:#9B4D17;font-weight:600;margin-bottom:4px;">PAYMENT SUMMARY</div>
      <div>Status: <strong>${escapeHtml(invoice.status.replace(/_/g, ' ').toUpperCase())}</strong></div>
      <div>Total Amount: <strong>${formatInr(invoice.grandTotalInr)}</strong></div>
      <div>Amount Received: <strong>${formatInr(invoice.amountPaidInr)}</strong></div>
      <div>Balance Due: <strong>${formatInr(invoice.balanceDueInr)}</strong></div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:40px;text-align:center;">#</th>
        <th>Item &amp; Specifications</th>
        <th style="width:70px;text-align:right;">Qty</th>
        <th style="width:120px;text-align:right;">Unit Rate</th>
        <th style="width:130px;text-align:right;">Amount (INR)</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Subtotal</span><span>${formatInr(invoice.subtotalInr)}</span></div>
    ${invoice.discountAmountInr > 0 ? `<div class="totals-row"><span>Discount</span><span>- ${formatInr(invoice.discountAmountInr)}</span></div>` : ''}
    ${invoice.freightAndPackingInr > 0 ? `<div class="totals-row"><span>Freight &amp; Packing</span><span>${formatInr(invoice.freightAndPackingInr)}</span></div>` : ''}
    <div class="totals-row"><span>Taxable Value</span><span>${formatInr(invoice.taxableAmountInr)}</span></div>
    <div class="totals-row"><span>GST (${invoice.gstPercent}%)</span><span>${formatInr(invoice.gstAmountInr)}</span></div>
    <div class="totals-grand"><span>Invoice Total</span><span>${formatInr(invoice.grandTotalInr)}</span></div>
    <div class="totals-row"><span>Paid to Date</span><span>${formatInr(invoice.amountPaidInr)}</span></div>
    <div class="totals-row" style="font-weight:700;color:#9B4D17;"><span>Balance Due</span><span>${formatInr(invoice.balanceDueInr)}</span></div>
  </div>

  <div class="bank">
    ${
      settings?.general.bankName
        ? `<div><strong>Bank Remittance Details:</strong> ${escapeHtml(settings.general.bankName)} · Account ${escapeHtml(settings.general.bankAccountNumber)} · IFSC ${escapeHtml(settings.general.bankIfsc)}</div>`
        : ''
    }
    ${invoice.notes ? `<div style="margin-top:6px;"><strong>Remarks:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}
    <div style="margin-top:10px;color:#586070;">Computer-generated commercial invoice issued by ${escapeHtml(legalName)}.</div>
  </div>
</body>
</html>`;
}

export function printInvoiceDocument(
  invoice: AdminInvoiceRecord,
  settings?: AdminBusinessSettingsRecord | null
): void {
  const html = buildInvoiceDocumentHtml(invoice, settings);
  printQuotationDocument(html);
}
