import type {
  AdminBusinessSettingsRecord,
  AdminQuotationRecord,
  AdminQuotationVersionRecord,
} from '../types/adminErp';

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

export function buildQuotationDocumentHtml(
  quotation: AdminQuotationRecord,
  version: AdminQuotationVersionRecord,
  settings?: AdminBusinessSettingsRecord | null
): string {
  const company = settings?.general.companyDisplayName || 'Priya Furniture';
  const legalName = settings?.general.legalEntityName || company;
  const phone = settings?.general.contactPhone || '+91 90030 21099';
  const email = settings?.general.contactEmail || '';
  const gstin = settings?.general.gstNumber || '';
  const addressParts = [
    settings?.general.factoryAddress,
    settings?.general.city,
    settings?.general.state,
    settings?.general.postalCode,
  ].filter(Boolean);

  const issueDate = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(version.createdAtIso));

  const rowsHtml = version.lineItems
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

  const termsHtml = version.termsAndConditions
    ? version.termsAndConditions
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => `<p style="margin:4px 0;">${escapeHtml(line)}</p>`)
        .join('')
    : '<p style="margin:4px 0;">Standard Priya Furniture commercial terms apply.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Quotation ${escapeHtml(quotation.referenceNumber)} (Rev v${version.versionNumber})</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #202735; margin: 0; padding: 24px; background: #fff; font-size: 13px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #202735; padding-bottom: 16px; margin-bottom: 20px; }
    .brand { font-family: Georgia, serif; font-size: 24px; font-weight: 600; color: #202735; margin: 0; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
    .box { background: #faf8f4; border: 1px solid #d9cbb8; border-radius: 8px; padding: 12px 14px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #202735; color: #fff; font-weight: 500; font-size: 12px; padding: 10px 8px; text-align: left; }
    .totals { width: 320px; margin-left: auto; margin-top: 16px; }
    .totals-row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #eee7dc; font-variant-numeric: tabular-nums; }
    .totals-grand { display: flex; justify-content: space-between; padding: 10px 0; font-size: 16px; font-weight: 700; color: #202735; border-top: 2px solid #202735; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .terms { margin-top: 24px; padding-top: 14px; border-top: 1px solid #d9cbb8; font-size: 11.5px; color: #464e5e; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="brand">${escapeHtml(legalName)}</h1>
      <div style="font-size:12px;color:#586070;margin-top:4px;">Commercial Salon &amp; Institutional Furniture Manufacturing</div>
      ${addressParts.length > 0 ? `<div style="font-size:12px;color:#586070;margin-top:4px;">${escapeHtml(addressParts.join(', '))}</div>` : ''}
      <div style="font-size:12px;color:#586070;margin-top:2px;">Phone: ${escapeHtml(phone)}${email ? ` · Email: ${escapeHtml(email)}` : ''}</div>
      ${gstin ? `<div style="font-size:12px;color:#202735;font-weight:600;margin-top:2px;">GSTIN: ${escapeHtml(gstin)}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;letter-spacing:0.08em;color:#9B4D17;font-weight:600;">FORMAL QUOTATION</div>
      <div style="font-size:18px;font-weight:700;margin-top:2px;">${escapeHtml(quotation.referenceNumber)}</div>
      <div style="font-size:12px;color:#586070;margin-top:4px;">Revision: v${version.versionNumber}</div>
      <div style="font-size:12px;color:#586070;">Date: ${escapeHtml(issueDate)}</div>
      <div style="font-size:12px;color:#586070;">Valid Until: ${escapeHtml(version.validUntilIso)}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div class="box">
      <div style="font-size:11px;color:#9B4D17;font-weight:600;margin-bottom:4px;">QUOTED TO</div>
      <div style="font-weight:600;font-size:14px;">${escapeHtml(quotation.customerName)}</div>
      ${quotation.organizationName ? `<div>${escapeHtml(quotation.organizationName)}</div>` : ''}
      <div style="color:#586070;">${escapeHtml(quotation.phone)}${quotation.email ? ` · ${escapeHtml(quotation.email)}` : ''}</div>
      ${quotation.deliveryLocation ? `<div style="color:#586070;margin-top:4px;">Delivery: ${escapeHtml(quotation.deliveryLocation)}</div>` : ''}
    </div>
    <div class="box">
      <div style="font-size:11px;color:#9B4D17;font-weight:600;margin-bottom:4px;">QUOTATION SUMMARY</div>
      <div>Status: <strong>${escapeHtml(quotation.status.replace(/_/g, ' '))}</strong></div>
      <div>Prepared By: ${escapeHtml(version.preparedByEmail || 'Priya Furniture Sales Desk')}</div>
      ${version.approvedByEmail ? `<div>Approved By: ${escapeHtml(version.approvedByEmail)}</div>` : ''}
      ${settings?.general.bankName ? `<div style="margin-top:4px;font-size:11.5px;color:#586070;">Bank: ${escapeHtml(settings.general.bankName)} · A/C ${escapeHtml(settings.general.bankAccountNumber)} · IFSC ${escapeHtml(settings.general.bankIfsc)}</div>` : ''}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:40px;text-align:center;">#</th>
        <th>Model &amp; Specifications</th>
        <th style="width:70px;text-align:right;">Qty</th>
        <th style="width:120px;text-align:right;">Unit Rate</th>
        <th style="width:130px;text-align:right;">Amount (INR)</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Subtotal</span><span>${formatInr(version.subtotalInr)}</span></div>
    ${version.discountAmountInr > 0 ? `<div class="totals-row"><span>Discount (${version.discountPercent}%)</span><span>- ${formatInr(version.discountAmountInr)}</span></div>` : ''}
    ${version.freightAndPackingInr > 0 ? `<div class="totals-row"><span>Freight &amp; Packing</span><span>${formatInr(version.freightAndPackingInr)}</span></div>` : ''}
    <div class="totals-row"><span>Taxable Amount</span><span>${formatInr(version.taxableAmountInr)}</span></div>
    <div class="totals-row"><span>GST (${version.gstPercent}%)</span><span>${formatInr(version.gstAmountInr)}</span></div>
    <div class="totals-grand"><span>Grand Total</span><span>${formatInr(version.grandTotalInr)}</span></div>
  </div>

  <div class="terms">
    <div style="font-weight:600;color:#202735;margin-bottom:4px;">Terms &amp; Conditions</div>
    ${termsHtml}
  </div>
</body>
</html>`;
}

/**
 * Triggers a clean print / Save-as-PDF dialog using a hidden same-origin iframe
 * (never relies on `window.open`, compatible with embedded preview iframes).
 */
export function printQuotationDocument(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 500);
  };

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 150);
}

export function buildQuotationShareSummary(
  quotation: AdminQuotationRecord,
  version: AdminQuotationVersionRecord
): string {
  const itemLines = version.lineItems
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.productCode} ${item.productName} x ${item.quantity} @ ₹${Math.round(
          item.unitPriceInr
        ).toLocaleString('en-IN')} = ₹${Math.round(item.lineTotalInr).toLocaleString('en-IN')}`
    )
    .join('\n');

  return [
    `Priya Furniture — Formal Quotation ${quotation.referenceNumber} (Rev v${version.versionNumber})`,
    `Dear ${quotation.customerName},`,
    '',
    'Please find our itemized factory quotation below:',
    itemLines,
    '',
    `Subtotal: ₹${Math.round(version.subtotalInr).toLocaleString('en-IN')}`,
    version.discountAmountInr > 0
      ? `Discount (${version.discountPercent}%): -₹${Math.round(version.discountAmountInr).toLocaleString('en-IN')}`
      : null,
    version.freightAndPackingInr > 0
      ? `Freight & Packing: ₹${Math.round(version.freightAndPackingInr).toLocaleString('en-IN')}`
      : null,
    `GST (${version.gstPercent}%): ₹${Math.round(version.gstAmountInr).toLocaleString('en-IN')}`,
    `Grand Total: ₹${Math.round(version.grandTotalInr).toLocaleString('en-IN')}`,
    `Valid Until: ${version.validUntilIso}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function buildMailtoQuotationUrl(
  quotation: AdminQuotationRecord,
  version: AdminQuotationVersionRecord
): string {
  const subject = encodeURIComponent(
    `Priya Furniture Quotation ${quotation.referenceNumber} (Rev v${version.versionNumber})`
  );
  const body = encodeURIComponent(buildQuotationShareSummary(quotation, version));
  return `mailto:${encodeURIComponent(quotation.email)}?subject=${subject}&body=${body}`;
}

export function buildWhatsAppQuotationUrl(
  quotation: AdminQuotationRecord,
  version: AdminQuotationVersionRecord
): string {
  const digits = quotation.phone.replace(/[^\d]/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(buildQuotationShareSummary(quotation, version));
  return `https://wa.me/${normalizedPhone}?text=${text}`;
}
