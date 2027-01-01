'use client';

import { useState } from 'react';

function money(cents) {
  return (Number(cents || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const reasonLabel = {
  mistake: 'Mistake',
  return: 'Goods return',
};

export function SaleEditDialog({ sale, onClose, onSaved }) {
  const [noteType, setNoteType] = useState('credit');
  const [reason, setReason] = useState('mistake');
  const [amount, setAmount] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [disposition, setDisposition] = useState('restock');
  const [noteText, setNoteText] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const notes = Array.isArray(sale.notes) ? sale.notes : [];
  const returnable = Math.max(0, Number(sale.quantity || 0) - Number(sale.returnedQuantity || 0));
  const returnQty = Number(quantity);
  const returnCents = Number.isInteger(returnQty) && returnQty > 0
    ? returnQty * Number(sale.unitPriceCents || 0)
    : 0;
  const parsedAmount = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount) * 100) : 0;
  const noteCents = reason === 'return' ? returnCents : parsedAmount;
  const adjustment = noteType === 'debit' ? noteCents : -noteCents;
  const newTotalCents = Number(sale.totalCents || 0) + adjustment;
  const newBalanceCents = Number(sale.balanceCents || 0) + adjustment;

  function chooseType(next) {
    setNoteType(next);
    if (next === 'debit' && reason === 'return') setReason('mistake');
  }

  function chooseReason(next) {
    setReason(next);
    if (next === 'return') setNoteType('credit');
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (reason === 'return') {
      if (returnable === 0) {
        setError('All items on this sale have already been returned');
        return;
      }
      if (!Number.isInteger(returnQty) || returnQty < 1 || returnQty > returnable) {
        setError(`Enter a whole quantity between 1 and ${returnable}`);
        return;
      }
    } else if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || parsedAmount <= 0) {
      setError('Enter the note amount, like 10.00');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/sales/${sale.id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          noteType,
          reason,
          amount: reason === 'mistake' ? amount.trim() : undefined,
          quantity: reason === 'return' ? returnQty : undefined,
          disposition: reason === 'return' ? disposition : undefined,
          note: noteText.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || 'Could not save the note');
        return;
      }
      const label = noteType === 'credit' ? 'Credit note' : 'Debit note';
      const extra = reason === 'return'
        ? ` ${returnQty} returned and ${disposition === 'restock' ? 'restocked' : 'recorded as defect'}.`
        : '';
      onSaved(data, `${label} of ${money(data.amountCents)} saved for invoice ${sale.invoiceNumber}.${extra}`);
    } catch {
      setError('Could not save the note');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="sale-edit-title">
      <section className="w-full max-w-xl rounded-2xl border border-slate-700 bg-[#111726] p-5 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="sale-edit-title" className="text-lg font-semibold text-white">Edit sale · Invoice {sale.invoiceNumber}</h2>
            <p className="mt-1 text-xs text-slate-400">{sale.customer} · {sale.quantity} {sale.unit} of {sale.product} · {sale.shop}</p>
          </div>
          <button type="button" className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200" onClick={onClose}>Close</button>
        </div>

        <div className="mt-4 grid gap-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-300 sm:grid-cols-3">
          <p>Total <span className="block text-sm font-semibold text-white">{money(sale.totalCents)}</span></p>
          <p>Paid <span className="block text-sm font-semibold text-emerald-400">{money(sale.paidCents)}</span></p>
          <p>
            {sale.balanceCents < 0 ? 'Refund due' : 'Balance'}
            <span className={`block text-sm font-semibold ${sale.balanceCents > 0 ? 'text-amber-400' : 'text-slate-200'}`}>
              {money(Math.abs(sale.balanceCents || 0))}
            </span>
          </p>
        </div>

        {notes.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Notes on this sale</p>
            <ul className="mt-2 max-h-32 space-y-2 overflow-y-auto text-xs text-slate-300">
              {notes.map((item) => (
                <li key={item.id} className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                  <span className={`font-semibold ${item.noteType === 'credit' ? 'text-amber-400' : 'text-sky-400'}`}>
                    {item.noteType === 'credit' ? 'Credit note' : 'Debit note'}
                  </span>
                  {' · '}{reasonLabel[item.reason] || item.reason}
                  {' · '}{money(item.amountCents)}
                  {item.reason === 'return' && ` · ${item.quantity} ${sale.unit} ${item.disposition === 'restock' ? 'restocked' : 'defect'}`}
                  {item.note ? ` · ${item.note}` : ''}
                  {item.createdBy ? ` · ${item.createdBy}` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form className="mt-4 space-y-4" onSubmit={onSubmit}>
          <fieldset>
            <legend className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Note type</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${noteType === 'credit' ? 'border-indigo-500 bg-indigo-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}>
                <input type="radio" name="noteType" value="credit" className="mt-1" checked={noteType === 'credit'} onChange={() => chooseType('credit')} />
                <span>
                  Credit note
                  <span className="mt-0.5 block text-xs text-slate-400">Reduce the sale total / refund the customer</span>
                </span>
              </label>
              <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${reason === 'return' ? 'cursor-not-allowed border-slate-800 bg-slate-900/20 text-slate-500' : `cursor-pointer ${noteType === 'debit' ? 'border-indigo-500 bg-indigo-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}`}>
                <input type="radio" name="noteType" value="debit" className="mt-1" checked={noteType === 'debit'} disabled={reason === 'return'} onChange={() => chooseType('debit')} />
                <span>
                  Debit note
                  <span className="mt-0.5 block text-xs text-slate-400">Increase the sale total / charge the customer more</span>
                </span>
              </label>
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Reason</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${reason === 'mistake' ? 'border-indigo-500 bg-indigo-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}>
                <input type="radio" name="reason" className="mt-1" checked={reason === 'mistake'} onChange={() => chooseReason('mistake')} />
                <span>
                  Mistake
                  <span className="mt-0.5 block text-xs text-slate-400">Price or amount correction</span>
                </span>
              </label>
              <label className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${noteType === 'debit' || returnable === 0 ? 'cursor-not-allowed border-slate-800 bg-slate-900/20 text-slate-500' : `cursor-pointer ${reason === 'return' ? 'border-indigo-500 bg-indigo-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}`}>
                <input type="radio" name="reason" className="mt-1" checked={reason === 'return'} disabled={noteType === 'debit' || returnable === 0} onChange={() => chooseReason('return')} />
                <span>
                  Goods return
                  <span className="mt-0.5 block text-xs text-slate-400">
                    {returnable === 0 ? 'All items already returned' : `${returnable} ${sale.unit} can still be returned`}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {reason === 'mistake' ? (
            <label className="block text-sm text-slate-300">
              Amount
              <input
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="10.00"
                inputMode="decimal"
              />
            </label>
          ) : (
            <div className="space-y-3">
              <label className="block text-sm text-slate-300">
                Quantity returned
                <input
                  type="number"
                  min="1"
                  max={returnable}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
                <span className="mt-1 block text-xs text-slate-400">Credit amount {money(returnCents)}</span>
              </label>
              <fieldset>
                <legend className="text-sm text-slate-300">Condition of returned goods</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${disposition === 'restock' ? 'border-emerald-500 bg-emerald-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}>
                    <input type="radio" name="disposition" className="mt-1" checked={disposition === 'restock'} onChange={() => setDisposition('restock')} />
                    <span>
                      Restock
                      <span className="mt-0.5 block text-xs text-slate-400">Add back to sellable inventory</span>
                    </span>
                  </label>
                  <label className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${disposition === 'defect' ? 'border-rose-500 bg-rose-500/10 text-white' : 'border-slate-700 bg-slate-900/40 text-slate-300'}`}>
                    <input type="radio" name="disposition" className="mt-1" checked={disposition === 'defect'} onChange={() => setDisposition('defect')} />
                    <span>
                      Broken
                      <span className="mt-0.5 block text-xs text-slate-400">Record as defect in inventory</span>
                    </span>
                  </label>
                </div>
              </fieldset>
            </div>
          )}

          <label className="block text-sm text-slate-300">
            Note <span className="text-slate-500">optional</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              placeholder="Reference or explanation"
            />
          </label>

          {noteCents > 0 && (
            <div className="grid gap-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs text-slate-300 sm:grid-cols-2">
              <p>New total <span className="block text-sm font-semibold text-white">{money(newTotalCents)}</span></p>
              <p>
                {newBalanceCents > 0 ? 'Customer will owe' : newBalanceCents < 0 ? 'Refund due to customer' : 'Settled'}
                <span className="block text-sm font-semibold text-white">{money(Math.abs(newBalanceCents))}</span>
              </p>
            </div>
          )}

          {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-60">
              {saving ? 'Saving…' : `Save ${noteType} note`}
            </button>
            <button type="button" className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </section>
    </div>
  );
}
