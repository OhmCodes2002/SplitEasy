import { fromMinorUnits, type GroupDetail } from '@spliteasy/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, ArrowRight, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../api/auth';
import { createSettlementApi } from '../api/settlements';
import { useToast } from './ToastContext';

export interface SettleUpPrefill {
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
}

interface SettleUpModalProps {
  open: boolean;
  onClose: () => void;
  group: GroupDetail;
  currentUserId: string;
  prefill: SettleUpPrefill | null;
}

export function SettleUpModal({
  open,
  onClose,
  group,
  currentUserId,
  prefill,
}: SettleUpModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [fromUser, setFromUser] = useState('');
  const [toUser, setToUser] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setServerError(null);

    if (prefill) {
      setFromUser(prefill.fromUserId);
      setToUser(prefill.toUserId);
      setAmountStr(fromMinorUnits(prefill.amountMinor));
      setNote('');
      return;
    }

    const defaultFrom =
      group.members.find((m) => m.userId === currentUserId)?.userId ??
      group.members[0]?.userId ??
      '';
    const defaultTo = group.members.find((m) => m.userId !== defaultFrom)?.userId ?? '';

    setFromUser(defaultFrom);
    setToUser(defaultTo);
    setAmountStr('');
    setNote('');
  }, [open, prefill, group.members, currentUserId]);

  const amountMinor = useMemo(() => {
    const trimmed = amountStr.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [amountStr]);

  if (!open) {
    return null;
  }

  const sameUser = Boolean(fromUser && toUser && fromUser === toUser);
  const canSubmit =
    Boolean(fromUser) && Boolean(toUser) && !sameUser && amountMinor > 0 && !isSubmitting;

  const handleSwap = () => {
    setFromUser(toUser);
    setToUser(fromUser);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setServerError(null);
    setIsSubmitting(true);
    try {
      await createSettlementApi(group.id, {
        fromUser,
        toUser,
        amountMinor,
        note: note.trim() ? note.trim() : null,
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['balances', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['settlements', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['activity', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['group', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
      toast.success('Settlement recorded');
      onClose();
    } catch (err) {
      setServerError(getApiErrorMessage(err, 'Unable to record settlement'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settle-up-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 id="settle-up-title" className="text-lg font-bold text-slate-900">
            Record a settlement
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-1 text-sm text-slate-600">
          Log a cash, bank, or UPI payment between group members.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div>
              <label htmlFor="settle-from" className="block text-xs font-medium text-slate-700">
                Payer (paid)
              </label>
              <select
                id="settle-from"
                value={fromUser}
                onChange={(e) => setFromUser(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {group.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === currentUserId ? `${m.name} (You)` : m.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwap}
              title="Swap payer and recipient"
              className="mb-0.5 rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>

            <div>
              <label htmlFor="settle-to" className="block text-xs font-medium text-slate-700">
                Recipient (received)
              </label>
              <select
                id="settle-to"
                value={toUser}
                onChange={(e) => setToUser(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {group.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === currentUserId ? `${m.name} (You)` : m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {sameUser && (
            <p className="text-xs text-rose-600">Payer and recipient must be different members.</p>
          )}

          <div>
            <label htmlFor="settle-amount" className="block text-sm font-medium text-slate-700">
              Amount ({group.currency})
            </label>
            <input
              id="settle-amount"
              type="number"
              min="0.01"
              step="0.01"
              autoFocus
              placeholder="0.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <label htmlFor="settle-note" className="block text-sm font-medium text-slate-700">
              Note <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="settle-note"
              type="text"
              maxLength={200}
              placeholder="e.g. Paid via UPI, Cash"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                'Recording…'
              ) : (
                <>
                  Record payment
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
