import {
  EXPENSE_CATEGORIES,
  fromMinorUnits,
  type ExpenseDetail,
  type GroupDetail,
  type SplitType,
} from '@spliteasy/shared';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getApiErrorMessage } from '../api/auth';
import { createExpenseApi, updateExpenseApi } from '../api/expenses';
import { SplitEditor, evaluateSplitDraft } from './SplitEditor';
import { useToast } from './ToastContext';

interface ExpenseModalProps {
  open: boolean;
  onClose: () => void;
  group: GroupDetail;
  editingExpense: ExpenseDetail | null;
  currentUserId: string;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ExpenseModal({
  open,
  onClose,
  group,
  editingExpense,
  currentUserId,
}: ExpenseModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [description, setDescription] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [paidBy, setPaidBy] = useState(currentUserId);
  const [expenseDate, setExpenseDate] = useState(getTodayIsoDate);
  const [category, setCategory] = useState<string>('General');
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [includedIds, setIncludedIds] = useState<Set<string>>(new Set());
  const [rawValues, setRawValues] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setServerError(null);
    if (editingExpense) {
      setDescription(editingExpense.description);
      setAmountStr(fromMinorUnits(editingExpense.amountMinor));
      setPaidBy(editingExpense.paidBy.userId);
      setExpenseDate(editingExpense.expenseDate);
      setCategory(editingExpense.category ?? 'General');
      setSplitType(editingExpense.splitType);
      setIncludedIds(new Set(editingExpense.splits.map((s) => s.userId)));

      const nextValues: Record<string, string> = {};
      for (const s of editingExpense.splits) {
        if (editingExpense.splitType === 'EXACT') {
          nextValues[s.userId] = fromMinorUnits(s.owedMinor);
        } else if (
          editingExpense.splitType === 'PERCENTAGE' ||
          editingExpense.splitType === 'SHARES'
        ) {
          nextValues[s.userId] = s.inputValue !== null ? String(s.inputValue) : '';
        }
      }
      setRawValues(nextValues);
    } else {
      setDescription('');
      setAmountStr('');
      setPaidBy(
        group.members.some((m) => m.userId === currentUserId)
          ? currentUserId
          : (group.members[0]?.userId ?? ''),
      );
      setExpenseDate(getTodayIsoDate());
      setCategory('General');
      setSplitType('EQUAL');
      setIncludedIds(new Set(group.members.map((m) => m.userId)));
      setRawValues({});
    }
  }, [open, editingExpense, group.members, currentUserId]);

  const totalMinor = useMemo(() => {
    const trimmed = amountStr.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [amountStr]);

  const evaluation = useMemo(
    () =>
      evaluateSplitDraft({
        members: group.members,
        currency: group.currency,
        totalMinor,
        splitType,
        includedIds,
        rawValues,
      }),
    [group.members, group.currency, totalMinor, splitType, includedIds, rawValues],
  );

  if (!open) {
    return null;
  }

  const handleSplitTypeChange = (next: SplitType) => {
    setSplitType(next);
    if (next === 'SHARES') {
      // Seed default share = 1 for included members that don't have a positive share yet
      setRawValues((prev) => {
        const updated: Record<string, string> = {};
        for (const m of group.members) {
          const existing = Number(prev[m.userId]);
          updated[m.userId] = Number.isFinite(existing) && existing > 0 ? prev[m.userId]! : '1';
        }
        return updated;
      });
    } else if (next !== splitType) {
      setRawValues({});
    }
  };

  const handleToggleMember = (userId: string) => {
    setIncludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
        if (splitType === 'SHARES') {
          setRawValues((vals) => ({
            ...vals,
            [userId]: vals[userId] && Number(vals[userId]) > 0 ? vals[userId]! : '1',
          }));
        }
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setIncludedIds(new Set(group.members.map((m) => m.userId)));
    if (splitType === 'SHARES') {
      setRawValues((prev) => {
        const updated = { ...prev };
        for (const m of group.members) {
          if (!updated[m.userId] || Number(updated[m.userId]) <= 0) {
            updated[m.userId] = '1';
          }
        }
        return updated;
      });
    }
  };

  const handleRawValueChange = (userId: string, value: string) => {
    setRawValues((prev) => ({ ...prev, [userId]: value }));
  };

  const canSubmit =
    description.trim().length > 0 &&
    totalMinor > 0 &&
    Boolean(paidBy) &&
    /^\d{4}-\d{2}-\d{2}$/.test(expenseDate) &&
    evaluation.isValid &&
    !isSubmitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setServerError(null);
    setIsSubmitting(true);
    try {
      const payload = {
        description: description.trim(),
        amountMinor: totalMinor,
        paidBy,
        splitType,
        splits: evaluation.splitsPayload,
        expenseDate,
        category: category || null,
      };

      if (editingExpense) {
        await updateExpenseApi(editingExpense.id, payload);
        toast.success('Expense updated');
      } else {
        await createExpenseApi(group.id, payload);
        toast.success('Expense added');
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['expenses', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['balances', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['activity', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['group', group.id] }),
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
      onClose();
    } catch (err) {
      setServerError(
        getApiErrorMessage(err, editingExpense ? 'Unable to update expense' : 'Unable to add expense'),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div className="my-8 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 id="expense-modal-title" className="text-lg font-bold text-slate-900">
            {editingExpense ? 'Edit expense' : 'Add an expense'}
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

        {serverError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="exp-desc" className="block text-sm font-medium text-slate-700">
                Description
              </label>
              <input
                id="exp-desc"
                type="text"
                autoFocus
                placeholder="e.g. Goa villa, Dinner, Cab"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label htmlFor="exp-amount" className="block text-sm font-medium text-slate-700">
                Amount ({group.currency})
              </label>
              <input
                id="exp-amount"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="exp-payer" className="block text-sm font-medium text-slate-700">
                Paid by
              </label>
              <select
                id="exp-payer"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {group.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.userId === currentUserId ? `${m.name} (You)` : m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-sm font-medium text-slate-700">
                Date
              </label>
              <input
                id="exp-date"
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div>
              <label htmlFor="exp-category" className="block text-sm font-medium text-slate-700">
                Category
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <SplitEditor
            members={group.members}
            currency={group.currency}
            totalMinor={totalMinor}
            splitType={splitType}
            onSplitTypeChange={handleSplitTypeChange}
            includedIds={includedIds}
            onToggleMember={handleToggleMember}
            onSelectAll={handleSelectAll}
            rawValues={rawValues}
            onRawValueChange={handleRawValueChange}
            evaluation={evaluation}
          />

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
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting
                ? editingExpense
                  ? 'Saving…'
                  : 'Adding…'
                : editingExpense
                  ? 'Save changes'
                  : 'Add expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
