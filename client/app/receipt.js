'use client';

const paperSizes = {
  '58mm': { label: '58 mm · 2″ thermal', page: '58mm 200mm', width: '48mm', margin: '1.5mm', density: 'narrow' },
  '76mm': { label: '76 mm thermal', page: '76mm 200mm', width: '68mm', margin: '2mm', density: 'narrow' },
  '80mm': { label: '80 mm · 3″ thermal', page: '80mm 200mm', width: '72mm', margin: '3mm', density: 'thermal' },
  '112mm': { label: '112 mm · 4″ thermal', page: '112mm 200mm', width: '104mm', margin: '3mm', density: 'thermal' },
  A6: { label: 'A6 slip', page: 'A6 portrait', width: '96mm', margin: '6mm', density: 'sheet' },
  A5: { label: 'A5', page: 'A5 portrait', width: '128mm', margin: '8mm', density: 'sheet' },
  A4: { label: 'A4', page: 'A4 portrait', width: '160mm', margin: '12mm', density: 'sheet' },
  Letter: { label: 'US Letter', page: 'Letter portrait', width: '160mm', margin: '12mm', density: 'sheet' },
  'half-letter': { label: 'Half Letter', page: '5.5in 8.5in', width: '120mm', margin: '8mm', density: 'sheet' },
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function money(cents) {
  return (Number(cents || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function normalizeReceipt(record, kind) {
  const purchase = kind === 'purchase';
  return {
    kind,
    title: purchase ? 'PURCHASE RECEIPT' : 'SALES RECEIPT',
    fileTitle: purchase ? 'Purchase Receipt' : 'Sales Receipt',
    invoiceNumber: record.invoiceNumber,
    when: record.soldAt || record.boughtAt,
    shop: record.shop,
    shopLocation: record.shopLocation,
    partyLabel: purchase ? 'Supplier' : 'Customer',
    party: purchase ? record.supplier : record.customer,
    tinLabel: purchase ? 'Supplier TIN' : 'Customer TIN',
    tin: purchase ? record.supplierTin : record.customerTin,
    createdBy: record.createdBy,
    payment: record.payment,
    bankName: record.bankName,
    product: record.product,
    sku: record.sku,
    unit: record.unit,
    quantity: record.quantity,
    unitPriceCents: record.unitPriceCents,
    grossTotalCents: Number(record.grossTotalCents ?? record.totalCents ?? 0),
    totalCents: record.totalCents,
    paidCents: record.paidCents,
    balanceCents: Number(record.balanceCents || 0),
    notes: Array.isArray(record.notes) ? record.notes : [],
  };
}

function receiptMarkup(record, companyName, kind) {
  const doc = normalizeReceipt(record, kind);
  const invoiceNumber = String(doc.invoiceNumber).padStart(4, '0');
  const when = doc.when ? new Date(doc.when).toLocaleString() : '';
  const brandInitial = String(companyName || 'S').trim().charAt(0).toUpperCase() || 'S';
  const paymentKey = doc.payment === 'credit' ? 'credit' : doc.payment === 'transfer' ? 'transfer' : 'cash';
  const paymentBadgeLabel = paymentKey.toUpperCase();
  const paymentMethodLabel = doc.payment === 'transfer'
    ? `Bank transfer${doc.bankName ? ` to ${doc.bankName}` : ''}`
    : doc.payment === 'credit' ? 'Credit' : 'Cash';
  const rows = [
    ['Date', when],
    ['Shop', doc.shop],
    ...(doc.shopLocation ? [['Shop location', doc.shopLocation]] : []),
    [doc.partyLabel, doc.party],
    ...(doc.tin ? [[doc.tinLabel, doc.tin]] : []),
    ...(doc.createdBy ? [['Recorded by', doc.createdBy]] : []),
    ['Payment method', paymentMethodLabel],
    ...(doc.payment === 'transfer' && doc.bankName ? [['Bank', doc.bankName]] : []),
  ];
  const debitNotesCents = doc.notes
    .filter((note) => note.noteType === 'debit')
    .reduce((sum, note) => sum + Number(note.amountCents || 0), 0);
  const creditNotesCents = doc.notes
    .filter((note) => note.noteType === 'credit')
    .reduce((sum, note) => sum + Number(note.amountCents || 0), 0);
  const hasAdjustments = debitNotesCents > 0 || creditNotesCents > 0;
  const balance = doc.balanceCents > 0
    ? `<div class="receipt-balance"><span>Balance due</span><strong>${money(doc.balanceCents)}</strong></div>`
    : doc.balanceCents < 0
      ? `<div class="receipt-balance"><span>Refund due</span><strong>${money(Math.abs(doc.balanceCents))}</strong></div>`
      : doc.payment === 'credit'
        ? `<div class="receipt-balance"><span>Balance</span><strong>${money(0)}</strong></div>`
        : '';
  return `
    <article class="receipt-document">
      <header class="receipt-header">
        <span class="receipt-brand-mark">${escapeHtml(brandInitial)}</span>
        <h1>${escapeHtml(companyName)}</h1>
        <p>${escapeHtml(doc.title)}</p>
      </header>
      <div class="receipt-invoice-line">
        <strong>INV #${escapeHtml(invoiceNumber)}</strong>
        <span class="receipt-payment-badge receipt-payment-${paymentKey}">${paymentBadgeLabel}</span>
      </div>
      <dl class="receipt-details">${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
      <table class="receipt-items">
        <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
        <tbody><tr>
          <td>${escapeHtml(doc.product)}${doc.sku ? `<small>SKU ${escapeHtml(doc.sku)}</small>` : ''}${doc.unit ? `<small>${escapeHtml(doc.unit)}</small>` : ''}</td>
          <td>${escapeHtml(doc.quantity)}</td>
          <td>${money(doc.unitPriceCents)}</td>
          <td>${money(doc.grossTotalCents)}</td>
        </tr></tbody>
      </table>
      <section class="receipt-totals">
        ${hasAdjustments ? `<div><span>Original total</span><strong>${money(doc.grossTotalCents)}</strong></div>` : ''}
        ${debitNotesCents > 0 ? `<div><span>Debit notes</span><strong>+${money(debitNotesCents)}</strong></div>` : ''}
        ${creditNotesCents > 0 ? `<div><span>Credit notes</span><strong>-${money(creditNotesCents)}</strong></div>` : ''}
        <div><span>Total</span><strong>${money(doc.totalCents)}</strong></div>
        <div><span>${doc.payment === 'credit' ? 'Paid to date' : 'Paid'}</span><strong>${money(doc.paidCents)}</strong></div>
        ${balance}
      </section>
      <footer class="receipt-footer">
        <strong>${doc.kind === 'purchase' ? 'Purchase recorded.' : 'Thank you for your business.'}</strong>
        <span>Please retain this receipt for your records.</span>
      </footer>
    </article>`;
}

function standaloneCss() {
  return `
    * { box-sizing: border-box; }
    body { margin: 0 auto; color: #111827; background: #fff; }
    .receipt-document { color: #111827; font: 12px/1.45 Arial, sans-serif; }
    .receipt-header { text-align: center; border-bottom: 1px solid #111827; padding: 4px 0 14px; }
    .receipt-brand-mark { display: grid; place-items: center; width: 34px; height: 34px; margin: 0 auto 10px; border-radius: 9px; background: #111827; color: #fff; font-size: 17px; font-weight: 700; }
    .receipt-header h1 { margin: 0; font-size: 18px; line-height: 1.25; text-transform: uppercase; letter-spacing: .04em; }
    .receipt-header p { margin: 5px 0 0; color: #64748b; font-size: 10px; font-weight: 700; letter-spacing: .18em; }
    .receipt-invoice-line { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 0; border-bottom: 1px dashed #cbd5e1; }
    .receipt-invoice-line strong { font-size: 14px; letter-spacing: .02em; }
    .receipt-payment-badge { border: 1px solid #cbd5e1; border-radius: 5px; padding: 3px 7px; font: 700 9px Arial, sans-serif; letter-spacing: .06em; white-space: nowrap; }
    .receipt-payment-cash { background: #ecfdf5; border-color: #a7f3d0; color: #047857; }
    .receipt-payment-transfer { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }
    .receipt-payment-credit { background: #fff7ed; border-color: #fed7aa; color: #c2410c; }
    .receipt-details { margin: 11px 0; padding: 0 0 10px; border-bottom: 1px dashed #cbd5e1; }
    .receipt-details div { display: flex; justify-content: space-between; gap: 10px; margin: 5px 0; }
    .receipt-details dt { color: #64748b; }
    .receipt-details dd { margin: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
    .receipt-items { width: 100%; table-layout: fixed; border-collapse: collapse; }
    .receipt-items th, .receipt-items td { padding: 7px 2px; border-bottom: 1px solid #cbd5e1; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
    .receipt-items th { color: #475569; font-size: 9px; letter-spacing: .06em; text-transform: uppercase; }
    .receipt-items th:first-child, .receipt-items td:first-child { width: 40%; text-align: left; }
    .receipt-items td:first-child { font-weight: 700; }
    .receipt-items td:not(:first-child) { font-family: Consolas, monospace; }
    .receipt-items small { display: block; margin-top: 3px; color: #64748b; font-size: 9px; font-weight: 400; }
    .receipt-totals { margin-top: 12px; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 7px; background: #f8fafc; }
    .receipt-totals div { display: flex; justify-content: space-between; gap: 10px; margin: 5px 0; }
    .receipt-totals strong { font-variant-numeric: tabular-nums; }
    .receipt-totals .receipt-balance { margin-top: 8px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-size: 14px; font-weight: 700; }
    .receipt-footer { display: grid; gap: 3px; margin-top: 16px; padding-top: 12px; border-top: 1px dashed #cbd5e1; text-align: center; }
    .receipt-footer span { color: #64748b; font-size: 10px; }
    body[data-density="narrow"] .receipt-document { font-size: 9px; }
    body[data-density="narrow"] .receipt-header h1 { font-size: 13px; }
    body[data-density="narrow"] .receipt-header p { letter-spacing: .12em; font-size: 8px; }
    body[data-density="narrow"] .receipt-brand-mark { width: 26px; height: 26px; font-size: 13px; }
  `;
}

export function ReceiptDialog({ sale, purchase, companyName, paper, onPaperChange, onClose }) {
  const record = purchase || sale;
  const kind = purchase ? 'purchase' : 'sale';
  const doc = normalizeReceipt(record, kind);
  const size = paperSizes[paper] || paperSizes['80mm'];
  const content = receiptMarkup(record, companyName, kind);
  const invoiceLabel = String(doc.invoiceNumber).padStart(4, '0');

  function printReceipt() {
    const html = `<!doctype html>
      <html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(doc.fileTitle)} — ${escapeHtml(companyName)}</title>
      <style>
        @page { size: ${size.page}; margin: ${size.margin}; }
        ${standaloneCss()}
        body { width: ${size.width}; max-width: 100%; margin: 0 auto; background: #fff; }
      </style></head><body data-density="${size.density}">${content}</body></html>`;
    const win = window.open('', '_blank', 'width=600,height=800');
    if (!win) {
      window.print();
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.setTimeout(() => {
      win.focus();
      win.print();
      win.close();
    }, 250);
  }

  function downloadReceipt() {
    const html = `<!doctype html>
      <html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(doc.fileTitle)} — ${escapeHtml(companyName)}</title>
      <style>
        @page { size: ${size.page}; margin: ${size.margin}; }
        ${standaloneCss()}
        body { width: ${size.width}; max-width: 100%; }
      </style></head><body data-density="${size.density}" onload="window.print()">${content}</body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {
      const link = document.createElement('a');
      link.href = url;
      link.download = `${kind}-receipt-${invoiceLabel}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return (
    <div className="receipt-overlay fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="receipt-dialog-title">
      <section className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-[#111726] p-5 shadow-2xl">
        <div className="receipt-chrome flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="receipt-dialog-title" className="text-lg font-semibold text-white">{doc.fileTitle} · Invoice {doc.invoiceNumber}</h2>
            <p className="mt-1 text-xs text-slate-400">Choose a printer size, then print or download a formatted receipt.</p>
          </div>
          <button type="button" className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200" onClick={onClose}>Close</button>
        </div>
        <div className="receipt-chrome mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-300">
            Print size
            <select className="mt-1 block rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100" value={paper} onChange={(event) => onPaperChange(event.target.value)}>
              {Object.entries(paperSizes).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
            </select>
          </label>
          <p className="pb-2 text-xs text-slate-400">Printable width {size.width}</p>
          <button type="button" className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400" onClick={printReceipt}>Print receipt</button>
          <button type="button" className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-800" onClick={downloadReceipt}>Download receipt</button>
        </div>
        <div className="receipt-stage mt-5 max-h-[65vh] overflow-auto rounded-lg p-6">
          <article
            id="receipt-print-content"
            className="receipt-paper mx-auto p-5 text-xs text-slate-950"
            data-density={size.density}
            style={{ '--receipt-width': size.width, width: size.width, maxWidth: '100%' }}
            dangerouslySetInnerHTML={{ __html: content }}
          />
        </div>
      </section>
    </div>
  );
}
