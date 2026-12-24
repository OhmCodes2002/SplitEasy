import {
  computeSplits,
  formatMinor,
  type GroupMemberDetail,
  type SplitInputItem,
  type SplitType,
} from '@spliteasy/shared';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { getInitials } from './AppHeader';

export interface SplitDraftEvaluation {
  isValid: boolean;
  splitsPayload: SplitInputItem[];
  previewByUser: Map<string, number>;
  statusTone: 'neutral' | 'valid' | 'warning' | 'error';
  statusText: string;
}

const SPLIT_OPTIONS: Array<{ value: SplitType; label: string; hint: string }> = [
  { value: 'EQUAL', label: 'Equally', hint: 'Divide evenly' },
  { value: 'EXACT', label: 'Exact', hint: 'Specific amounts' },
  { value: 'PERCENTAGE', label: 'Percent', hint: 'Must total 100%' },
  { value: 'SHARES', label: 'Shares', hint: 'Ratio weights (2:1:1)' },
];

function parseNonNegativeNumber(raw: string | undefined): number | null {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function evaluateSplitDraft(params: {
  members: GroupMemberDetail[];
  currency: string;
  totalMinor: number;
  splitType: SplitType;
  includedIds: Set<string>;
  rawValues: Record<string, string>;
}): SplitDraftEvaluation {
  const { members, currency, totalMinor, splitType, includedIds, rawValues } = params;
  const previewByUser = new Map<string, number>();

  const activeMembers = members.filter((m) => includedIds.has(m.userId));
  if (activeMembers.length === 0) {
    return {
      isValid: false,
      splitsPayload: [],
      previewByUser,
      statusTone: 'error',
      statusText: 'Select at least one person to split this expense',
    };
  }

  if (totalMinor <= 0) {
    return {
      isValid: false,
      splitsPayload: [],
      previewByUser,
      statusTone: 'neutral',
      statusText: 'Enter a positive total amount above to preview shares',
    };
  }

  if (splitType === 'EQUAL') {
    const payload: SplitInputItem[] = activeMembers.map((m) => ({ userId: m.userId }));
    const computed = computeSplits(totalMinor, 'EQUAL', payload);
    for (const row of computed) {
      previewByUser.set(row.userId, row.owedMinor);
    }
    return {
      isValid: true,
      splitsPayload: payload,
      previewByUser,
      statusTone: 'valid',
      statusText: `Split equally among ${activeMembers.length} ${
        activeMembers.length === 1 ? 'person' : 'people'
      }`,
    };
  }

  if (splitType === 'EXACT') {
    let sumMinor = 0;
    const payload: SplitInputItem[] = [];

    for (const m of activeMembers) {
      const parsedMajor = parseNonNegativeNumber(rawValues[m.userId]);
      if (parsedMajor === null) {
        return {
          isValid: false,
          splitsPayload: [],
          previewByUser,
          statusTone: 'error',
          statusText: `Enter a valid non-negative amount for ${m.name}`,
        };
      }
      const minor = Math.round(parsedMajor * 100);
      previewByUser.set(m.userId, minor);
      sumMinor += minor;
      payload.push({ userId: m.userId, value: minor });
    }

    const diff = totalMinor - sumMinor;
    if (diff > 0) {
      return {
        isValid: false,
        splitsPayload: [],
        previewByUser,
        statusTone: 'warning',
        statusText: `${formatMinor(diff, currency)} left to allocate`,
      };
    }
    if (diff < 0) {
      return {
        isValid: false,
        splitsPayload: [],
        previewByUser,
        statusTone: 'error',
        statusText: `${formatMinor(Math.abs(diff), currency)} over total`,
      };
    }

    const computed = computeSplits(totalMinor, 'EXACT', payload);
    for (const row of computed) {
      previewByUser.set(row.userId, row.owedMinor);
    }
    return {
      isValid: true,
      splitsPayload: payload,
      previewByUser,
      statusTone: 'valid',
      statusText: `All ${formatMinor(totalMinor, currency)} allocated`,
    };
  }

  if (splitType === 'PERCENTAGE') {
    let totalBps = 0;
    const payload: SplitInputItem[] = [];

    for (const m of activeMembers) {
      const parsedPct = parseNonNegativeNumber(rawValues[m.userId]);
      if (parsedPct === null) {
        return {
          isValid: false,
          splitsPayload: [],
          previewByUser,
          statusTone: 'error',
          statusText: `Enter a valid percentage for ${m.name}`,
        };
      }
      const bps = Math.round(parsedPct * 100);
      totalBps += bps;
      previewByUser.set(m.userId, Math.round((totalMinor * bps) / 10000));
      payload.push({ userId: m.userId, value: bps / 100 });
    }

    const diffBps = 10000 - totalBps;
    if (diffBps > 0) {
      return {
        isValid: false,
        splitsPayload: [],
        previewByUser,
        statusTone: 'warning',
        statusText: `${(diffBps / 100).toFixed(2)}% left to allocate`,
      };
    }
    if (diffBps < 0) {
      return {
        isValid: false,
        splitsPayload: [],
        previewByUser,
        statusTone: 'error',
        statusText: `${(Math.abs(diffBps) / 100).toFixed(2)}% over 100%`,
      };
    }

    const computed = computeSplits(totalMinor, 'PERCENTAGE', payload);
    for (const row of computed) {
      previewByUser.set(row.userId, row.owedMinor);
    }
    return {
      isValid: true,
      splitsPayload: payload,
      previewByUser,
      statusTone: 'valid',
      statusText: `100% allocated (${formatMinor(totalMinor, currency)})`,
    };
  }

  // SHARES
  let totalShares = 0;
  const payload: SplitInputItem[] = [];
  for (const m of activeMembers) {
    const raw = (rawValues[m.userId] ?? '').trim();
    const num = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        isValid: false,
        splitsPayload: [],
        previewByUser,
        statusTone: 'warning',
        statusText: `Enter a share weight greater than 0 for ${m.name}`,
      };
    }
    totalShares += num;
    payload.push({ userId: m.userId, value: num });
  }

  const computed = computeSplits(totalMinor, 'SHARES', payload);
  for (const row of computed) {
    previewByUser.set(row.userId, row.owedMinor);
  }
  return {
    isValid: true,
    splitsPayload: payload,
    previewByUser,
    statusTone: 'valid',
    statusText: `${Number(totalShares.toFixed(2))} total shares · All ${formatMinor(
      totalMinor,
      currency,
    )} allocated`,
  };
}

interface SplitEditorProps {
  members: GroupMemberDetail[];
  currency: string;
  totalMinor: number;
  splitType: SplitType;
  onSplitTypeChange: (next: SplitType) => void;
  includedIds: Set<string>;
  onToggleMember: (userId: string) => void;
  onSelectAll: () => void;
  rawValues: Record<string, string>;
  onRawValueChange: (userId: string, value: string) => void;
  evaluation: SplitDraftEvaluation;
}

export function SplitEditor({
  members,
  currency,
  totalMinor,
  splitType,
  onSplitTypeChange,
  includedIds,
  onToggleMember,
  onSelectAll,
  rawValues,
  onRawValueChange,
  evaluation,
}: SplitEditorProps) {
  const allSelected = includedIds.size === members.length;

  const bannerStyles =
    evaluation.statusTone === 'valid'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : evaluation.statusTone === 'warning'
        ? 'border-amber-200 bg-amber-50 text-amber-800'
        : evaluation.statusTone === 'error'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-slate-200 bg-slate-50 text-slate-600';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">Split method</span>
        {!allSelected && (
          <button
            type="button"
            onClick={onSelectAll}
            className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
          >
            Select all ({members.length})
          </button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
        {SPLIT_OPTIONS.map((option) => {
          const active = splitType === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onSplitTypeChange(option.value)}
              title={option.hint}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div
        className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${bannerStyles}`}
      >
        {evaluation.statusTone === 'valid' ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
        ) : evaluation.statusTone === 'neutral' ? (
          <Info className="h-4 w-4 shrink-0 text-slate-500" />
        ) : (
          <AlertCircle className="h-4 w-4 shrink-0" />
        )}
        <span>{evaluation.statusText}</span>
      </div>

      <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
        {members.map((member) => {
          const included = includedIds.has(member.userId);
          const previewMinor = evaluation.previewByUser.get(member.userId) ?? 0;

          return (
            <li
              key={member.userId}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                included ? '' : 'bg-slate-50/70 opacity-60'
              }`}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={included}
                  onChange={() => onToggleMember(member.userId)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[11px] font-semibold text-emerald-800">
                  {getInitials(member.name)}
                </div>
                <span className="truncate text-sm font-medium text-slate-900">{member.name}</span>
              </label>

              {included ? (
                <div className="flex items-center gap-2.5">
                  {splitType === 'EXACT' && (
                    <div className="flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
                      <span className="mr-1 text-xs font-medium text-slate-400">{currency}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={rawValues[member.userId] ?? ''}
                        onChange={(e) => onRawValueChange(member.userId, e.target.value)}
                        className="w-20 text-right text-xs font-medium text-slate-900 focus:outline-none"
                      />
                    </div>
                  )}

                  {splitType === 'PERCENTAGE' && (
                    <>
                      <span className="text-xs font-medium text-slate-500">
                        {totalMinor > 0 ? formatMinor(previewMinor, currency) : '—'}
                      </span>
                      <div className="flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          placeholder="0"
                          value={rawValues[member.userId] ?? ''}
                          onChange={(e) => onRawValueChange(member.userId, e.target.value)}
                          className="w-16 text-right text-xs font-medium text-slate-900 focus:outline-none"
                        />
                        <span className="ml-1 text-xs font-medium text-slate-400">%</span>
                      </div>
                    </>
                  )}

                  {splitType === 'SHARES' && (
                    <>
                      <span className="text-xs font-medium text-slate-500">
                        {totalMinor > 0 ? formatMinor(previewMinor, currency) : '—'}
                      </span>
                      <div className="flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
                        <input
                          type="number"
                          min="0.01"
                          step="0.5"
                          placeholder="1"
                          value={rawValues[member.userId] ?? ''}
                          onChange={(e) => onRawValueChange(member.userId, e.target.value)}
                          className="w-14 text-right text-xs font-medium text-slate-900 focus:outline-none"
                        />
                        <span className="ml-1 text-xs font-medium text-slate-400">sh</span>
                      </div>
                    </>
                  )}

                  {splitType === 'EQUAL' && (
                    <span className="text-xs font-semibold text-slate-700">
                      {totalMinor > 0 ? formatMinor(previewMinor, currency) : '—'}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-xs text-slate-400">Excluded</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
