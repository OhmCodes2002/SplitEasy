import { zodResolver } from '@hookform/resolvers/zod';
import {
  addGroupMemberSchema,
  EXPENSE_CATEGORIES,
  formatMinor,
  updateGroupSchema,
  type ActivityItem,
  type AddGroupMemberInput,
  type ExpenseDetail,
  type GroupInviteResponse,
  type SettlementDetail,
  type SplitType,
  type UpdateGroupInput,
} from '@spliteasy/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  HandCoins,
  Link2,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { listGroupActivityApi } from '../api/activity';
import { getApiErrorMessage } from '../api/auth';
import { deleteExpenseApi, listGroupExpensesApi } from '../api/expenses';
import {
  addGroupMemberApi,
  archiveGroupApi,
  createGroupInviteApi,
  getGroupApi,
  removeGroupMemberApi,
  updateGroupApi,
} from '../api/groups';
import {
  deleteSettlementApi,
  getGroupBalancesApi,
  listGroupSettlementsApi,
} from '../api/settlements';
import { useAuth } from '../auth/AuthContext';
import { AppHeader, getInitials } from '../components/AppHeader';
import { ExpenseModal } from '../components/ExpenseModal';
import { SettleUpModal, type SettleUpPrefill } from '../components/SettleUpModal';
import { useToast } from '../components/ToastContext';

type GroupTab = 'expenses' | 'balances' | 'members' | 'activity';

const VALID_TABS: GroupTab[] = ['expenses', 'balances', 'members', 'activity'];

const SPLIT_LABELS: Record<SplitType, string> = {
  EQUAL: 'Equal',
  EXACT: 'Exact',
  PERCENTAGE: 'Percent',
  SHARES: 'Shares',
};

function formatMonthHeading(yyyyMm: string): string {
  const [yearStr, monthStr] = yyyyMm.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function formatDayBadge(isoDate: string): { month: string; day: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  return {
    month: new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(date),
    day: String(d ?? 1).padStart(2, '0'),
  };
}

function describeActivity(
  item: ActivityItem,
  currentUserId?: string,
): {
  icon: typeof Activity;
  toneClass: string;
  summary: string;
} {
  const actorLabel = item.actor.userId === currentUserId ? 'You' : item.actor.name;
  const p = item.payload;
  const str = (key: string) => (typeof p[key] === 'string' ? (p[key] as string) : '');
  const num = (key: string) => (typeof p[key] === 'number' ? (p[key] as number) : 0);

  switch (item.type) {
    case 'GROUP_CREATED':
      return {
        icon: Users,
        toneClass: 'bg-emerald-100 text-emerald-700',
        summary: `${actorLabel} created group "${str('name') || 'this group'}"`,
      };
    case 'GROUP_RENAMED':
      return {
        icon: Pencil,
        toneClass: 'bg-slate-100 text-slate-700',
        summary: `${actorLabel} renamed the group to "${str('name')}"`,
      };
    case 'GROUP_ARCHIVED':
      return {
        icon: Archive,
        toneClass: 'bg-rose-100 text-rose-700',
        summary: `${actorLabel} archived the group`,
      };
    case 'MEMBER_ADDED':
      return {
        icon: UserPlus,
        toneClass: 'bg-emerald-100 text-emerald-700',
        summary: `${actorLabel} added ${str('name') || str('email') || 'a member'}`,
      };
    case 'MEMBER_JOINED_VIA_INVITE':
      return {
        icon: UserPlus,
        toneClass: 'bg-emerald-100 text-emerald-700',
        summary: `${actorLabel} joined via invite link`,
      };
    case 'MEMBER_REMOVED':
      return {
        icon: UserMinus,
        toneClass: 'bg-amber-100 text-amber-700',
        summary: `${actorLabel} removed ${str('name') || 'a member'} from the group`,
      };
    case 'EXPENSE_CREATED':
      return {
        icon: Plus,
        toneClass: 'bg-emerald-100 text-emerald-700',
        summary: `${actorLabel} added "${str('description')}" (${formatMinor(
          num('amountMinor'),
          item.currency,
        )})`,
      };
    case 'EXPENSE_UPDATED':
      return {
        icon: Pencil,
        toneClass: 'bg-blue-100 text-blue-700',
        summary: `${actorLabel} updated "${str('description')}" (${formatMinor(
          num('amountMinor'),
          item.currency,
        )})`,
      };
    case 'EXPENSE_DELETED':
      return {
        icon: Trash2,
        toneClass: 'bg-rose-100 text-rose-700',
        summary: `${actorLabel} deleted "${str('description')}" (${formatMinor(
          num('amountMinor'),
          item.currency,
        )})`,
      };
    case 'SETTLEMENT_CREATED': {
      const fromName =
        str('fromUser') === currentUserId ? 'You' : str('fromName') || 'A member';
      const toName = str('toUser') === currentUserId ? 'you' : str('toName') || 'a member';
      const note = str('note');
      return {
        icon: HandCoins,
        toneClass: 'bg-emerald-100 text-emerald-700',
        summary: `${fromName} paid ${toName} ${formatMinor(num('amountMinor'), item.currency)}${
          note ? ` ("${note}")` : ''
        }`,
      };
    }
    case 'SETTLEMENT_DELETED': {
      const fromName = str('fromName') || 'a member';
      const toName = str('toName') || 'a member';
      return {
        icon: RotateCcw,
        toneClass: 'bg-amber-100 text-amber-700',
        summary: `${actorLabel} undid payment of ${formatMinor(
          num('amountMinor'),
          item.currency,
        )} from ${fromName} to ${toName}`,
      };
    }
    default:
      return {
        icon: Activity,
        toneClass: 'bg-slate-100 text-slate-700',
        summary: `${actorLabel} performed ${item.type.toLowerCase().replace(/_/g, ' ')}`,
      };
  }
}

export function GroupPage() {
  const { id: groupId = '' } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const tabParam = searchParams.get('tab') as GroupTab | null;
  const activeTab: GroupTab = tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'expenses';

  const setActiveTab = (next: GroupTab) => {
    setSearchParams(next === 'expenses' ? {} : { tab: next }, { replace: true });
  };

  const [isRenaming, setIsRenaming] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [inviteData, setInviteData] = useState<GroupInviteResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Expense modal & filters
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseDetail | null>(null);
  const [expandedExpenseId, setExpandedExpenseId] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  // Settle-up modal
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settlePrefill, setSettlePrefill] = useState<SettleUpPrefill | null>(null);

  // Activity pagination
  const [activityPage, setActivityPage] = useState(1);

  const groupQuery = useQuery({
    queryKey: ['group', groupId],
    queryFn: () => getGroupApi(groupId),
    enabled: Boolean(groupId),
  });

  const expensesQuery = useQuery({
    queryKey: [
      'expenses',
      groupId,
      { page, category: categoryFilter || undefined, search: searchInput.trim() || undefined },
    ],
    queryFn: () =>
      listGroupExpensesApi(groupId, {
        page,
        limit: 20,
        category: categoryFilter || undefined,
        search: searchInput.trim() || undefined,
      }),
    enabled: Boolean(groupId),
  });

  const balancesQuery = useQuery({
    queryKey: ['balances', groupId],
    queryFn: () => getGroupBalancesApi(groupId),
    enabled: Boolean(groupId),
  });

  const settlementsQuery = useQuery({
    queryKey: ['settlements', groupId],
    queryFn: () => listGroupSettlementsApi(groupId),
    enabled: Boolean(groupId),
  });

  const activityQuery = useQuery({
    queryKey: ['activity', groupId, { page: activityPage }],
    queryFn: () => listGroupActivityApi(groupId, { page: activityPage, limit: 20 }),
    enabled: Boolean(groupId),
  });

  const group = groupQuery.data;

  const renameForm = useForm<UpdateGroupInput>({
    resolver: zodResolver(updateGroupSchema),
    values: { name: group?.name ?? '' },
  });

  const addMemberForm = useForm<AddGroupMemberInput>({
    resolver: zodResolver(addGroupMemberSchema),
    defaultValues: { email: '' },
  });

  const invalidateGroupData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['expenses', groupId] }),
      queryClient.invalidateQueries({ queryKey: ['balances', groupId] }),
      queryClient.invalidateQueries({ queryKey: ['settlements', groupId] }),
      queryClient.invalidateQueries({ queryKey: ['activity', groupId] }),
      queryClient.invalidateQueries({ queryKey: ['group', groupId] }),
      queryClient.invalidateQueries({ queryKey: ['groups'] }),
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    ]);
  };

  const renameMutation = useMutation({
    mutationFn: (input: UpdateGroupInput) => updateGroupApi(groupId, input),
    onSuccess: async (updated) => {
      setIsRenaming(false);
      setActionError(null);
      toast.success(`Renamed group to "${updated.name}"`);
      await invalidateGroupData();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Unable to rename group'));
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveGroupApi(groupId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
      toast.info('Group archived');
      navigate('/', { replace: true });
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Unable to archive group'));
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: (input: AddGroupMemberInput) => addGroupMemberApi(groupId, input),
    onSuccess: async (added) => {
      setMemberError(null);
      toast.success(`Added ${added.name} to the group`);
      addMemberForm.reset({ email: '' });
      await invalidateGroupData();
    },
    onError: (err) => {
      setMemberError(getApiErrorMessage(err, 'Unable to add member'));
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (targetUserId: string) => removeGroupMemberApi(groupId, targetUserId),
    onSuccess: async (_res, targetUserId) => {
      setMemberError(null);
      if (targetUserId === user?.id) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['groups'] }),
          queryClient.invalidateQueries({ queryKey: ['me'] }),
        ]);
        toast.info('You left the group');
        navigate('/', { replace: true });
        return;
      }
      toast.success('Member removed from group');
      await invalidateGroupData();
    },
    onError: (err) => {
      setMemberError(getApiErrorMessage(err, 'Unable to remove member'));
    },
  });

  const inviteMutation = useMutation({
    mutationFn: () => createGroupInviteApi(groupId),
    onSuccess: (data) => {
      setInviteData(data);
      setCopied(false);
      setMemberError(null);
      toast.success('Invite link generated');
    },
    onError: (err) => {
      setMemberError(getApiErrorMessage(err, 'Unable to generate invite link'));
    },
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (expenseId: string) => deleteExpenseApi(expenseId),
    onSuccess: async () => {
      setActionError(null);
      toast.info('Expense deleted');
      await invalidateGroupData();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Unable to delete expense'));
    },
  });

  const undoSettlementMutation = useMutation({
    mutationFn: (settlementId: string) => deleteSettlementApi(settlementId),
    onSuccess: async () => {
      setActionError(null);
      toast.info('Settlement undone');
      await invalidateGroupData();
    },
    onError: (err) => {
      setActionError(getApiErrorMessage(err, 'Unable to undo settlement'));
    },
  });

  const groupedExpenses = useMemo(() => {
    const items = expensesQuery.data?.expenses ?? [];
    const buckets: Array<{ monthKey: string; label: string; items: ExpenseDetail[] }> = [];
    for (const exp of items) {
      const monthKey = exp.expenseDate.slice(0, 7);
      const last = buckets[buckets.length - 1];
      if (last && last.monthKey === monthKey) {
        last.items.push(exp);
      } else {
        buckets.push({
          monthKey,
          label: formatMonthHeading(monthKey),
          items: [exp],
        });
      }
    }
    return buckets;
  }, [expensesQuery.data?.expenses]);

  const inviteUrl = inviteData ? `${window.location.origin}/invite/${inviteData.token}` : '';

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    toast.success('Invite link copied to clipboard');
    setTimeout(() => setCopied(false), 2500);
  };

  const handleArchive = () => {
    if (!group) return;
    const confirmed = window.confirm(
      `Archive "${group.name}"? Archived groups are hidden from active dashboards.`,
    );
    if (confirmed) {
      archiveMutation.mutate();
    }
  };

  const handleDeleteExpense = (expense: ExpenseDetail) => {
    if (!group) return;
    const confirmed = window.confirm(
      `Delete "${expense.description}" (${formatMinor(expense.amountMinor, group.currency)})?`,
    );
    if (confirmed) {
      deleteExpenseMutation.mutate(expense.id);
    }
  };

  const handleUndoSettlement = (settlement: SettlementDetail) => {
    if (!group) return;
    const confirmed = window.confirm(
      `Undo payment of ${formatMinor(settlement.amountMinor, group.currency)} from ${
        settlement.fromUser.name
      } to ${settlement.toUser.name}?`,
    );
    if (confirmed) {
      undoSettlementMutation.mutate(settlement.id);
    }
  };

  if (groupQuery.isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader />
        <main className="mx-auto max-w-5xl px-4 py-12 text-center text-sm text-slate-600 sm:px-6">
          Loading group…
        </main>
      </div>
    );
  }

  if (groupQuery.isError || !group) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader />
        <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <h1 className="text-lg font-bold text-slate-900">Unable to load group</h1>
            <p className="mt-2 text-sm text-rose-600">
              {getApiErrorMessage(groupQuery.error, 'Group not found or access denied')}
            </p>
            <Link
              to="/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to dashboard
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const isOwner = group.myRole === 'OWNER';
  const ownerCount = group.members.filter((m) => m.role === 'OWNER').length;
  const totalExpenseCount = expensesQuery.data?.pagination.total;
  const pagination = expensesQuery.data?.pagination;
  const suggestions = balancesQuery.data?.suggestions ?? [];
  const memberBalances = balancesQuery.data?.balances ?? group.members;
  const settlements = settlementsQuery.data?.settlements ?? [];
  const activities = activityQuery.data?.activities ?? [];
  const activityPagination = activityQuery.data?.pagination;

  const tabs: Array<{ key: GroupTab; label: string; icon: typeof Receipt; badge?: number }> = [
    { key: 'expenses', label: 'Expenses', icon: Receipt, badge: totalExpenseCount },
    {
      key: 'balances',
      label: 'Balances',
      icon: Scale,
      badge: suggestions.length > 0 ? suggestions.length : undefined,
    },
    { key: 'members', label: 'Members', icon: Users, badge: group.members.length },
    {
      key: 'activity',
      label: 'Activity',
      icon: Activity,
      badge: activityPagination?.total,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition hover:text-emerald-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All groups
        </Link>

        <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          {actionError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {actionError}
            </div>
          )}

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1">
              {isRenaming ? (
                <form
                  onSubmit={renameForm.handleSubmit((values) => renameMutation.mutate(values))}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-base font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    {...renameForm.register('name')}
                  />
                  <button
                    type="submit"
                    disabled={renameMutation.isPending}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRenaming(false);
                      renameForm.reset({ name: group.name });
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    {group.name}
                  </h1>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {group.currency}
                  </span>
                  {isOwner && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                      <Crown className="h-3.5 w-3.5" />
                      Owner
                    </span>
                  )}
                </div>
              )}

              <p className="mt-1.5 text-sm text-slate-500">
                {group.members.length} {group.members.length === 1 ? 'member' : 'members'} ·{' '}
                {group.myNetBalanceMinor > 0 ? (
                  <span className="font-medium text-emerald-600">
                    You are owed {formatMinor(group.myNetBalanceMinor, group.currency)}
                  </span>
                ) : group.myNetBalanceMinor < 0 ? (
                  <span className="font-medium text-rose-600">
                    You owe {formatMinor(Math.abs(group.myNetBalanceMinor), group.currency)}
                  </span>
                ) : (
                  <span>You are settled up</span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Add expense
              </button>

              <button
                type="button"
                disabled={group.members.length < 2}
                title={
                  group.members.length < 2
                    ? 'Add another member before recording settlements'
                    : 'Record a payment between members'
                }
                onClick={() => {
                  setSettlePrefill(null);
                  setSettleModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <HandCoins className="h-4 w-4" />
                Settle up
              </button>

              {isOwner && !isRenaming && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsRenaming(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={handleArchive}
                    disabled={archiveMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-60"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Archive
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="-mx-1 mt-6 flex gap-2 overflow-x-auto border-t border-slate-100 px-1 pt-4">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                        active ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {activeTab === 'expenses' && (
          <section className="mt-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search expenses…"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setPage(1);
                  }}
                  className="block w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by category"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                <option value="">All categories</option>
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {expensesQuery.isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-20 animate-pulse rounded-2xl border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : expensesQuery.isError ? (
              <div className="rounded-2xl border border-rose-200 bg-white p-8 text-center">
                <p className="text-sm font-semibold text-rose-700">
                  Unable to load expenses right now.
                </p>
                <button
                  type="button"
                  onClick={() => void expensesQuery.refetch()}
                  className="mt-3 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Retry
                </button>
              </div>
            ) : groupedExpenses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <Receipt className="mx-auto h-8 w-8 text-slate-400" />
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  {searchInput.trim() || categoryFilter
                    ? 'No matching expenses'
                    : 'No expenses yet'}
                </h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  {searchInput.trim() || categoryFilter
                    ? 'Try clearing your search or category filter.'
                    : 'Add your first shared expense and split it equally, by exact amounts, percentages, or shares.'}
                </p>
                {!searchInput.trim() && !categoryFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingExpense(null);
                      setExpenseModalOpen(true);
                    }}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                  >
                    <Plus className="h-4 w-4" />
                    Add first expense
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {groupedExpenses.map((bucket) => (
                  <div key={bucket.monthKey}>
                    <h2 className="mb-2.5 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                      {bucket.label}
                    </h2>

                    <ul className="space-y-3">
                      {bucket.items.map((expense) => {
                        const badge = formatDayBadge(expense.expenseDate);
                        const myPaid =
                          expense.paidBy.userId === user?.id ? expense.amountMinor : 0;
                        const myOwed =
                          expense.splits.find((s) => s.userId === user?.id)?.owedMinor ?? 0;
                        const myDelta = myPaid - myOwed;
                        const canManage = isOwner || expense.createdBy.userId === user?.id;
                        const expanded = expandedExpenseId === expense.id;

                        return (
                          <li
                            key={expense.id}
                            className="rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-slate-300"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedExpenseId(expanded ? null : expense.id)
                                }
                                className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                              >
                                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                                  <span className="text-[10px] font-bold uppercase leading-none text-slate-500">
                                    {badge.month}
                                  </span>
                                  <span className="mt-0.5 text-base font-bold leading-none">
                                    {badge.day}
                                  </span>
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-sm font-bold text-slate-900">
                                      {expense.description}
                                    </span>
                                    {expense.category && (
                                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                        {expense.category}
                                      </span>
                                    )}
                                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                      {SPLIT_LABELS[expense.splitType]}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs text-slate-500">
                                    Paid by{' '}
                                    <span className="font-medium text-slate-700">
                                      {expense.paidBy.userId === user?.id
                                        ? 'You'
                                        : expense.paidBy.name}
                                    </span>{' '}
                                    · {formatMinor(expense.amountMinor, group.currency)}
                                  </p>
                                </div>
                              </button>

                              <div className="flex items-center gap-3">
                                <div className="text-right">
                                  {myDelta > 0 ? (
                                    <>
                                      <p className="text-[11px] font-medium text-emerald-600">
                                        You lent
                                      </p>
                                      <p className="text-sm font-bold text-emerald-600">
                                        {formatMinor(myDelta, group.currency)}
                                      </p>
                                    </>
                                  ) : myDelta < 0 ? (
                                    <>
                                      <p className="text-[11px] font-medium text-rose-600">
                                        You borrowed
                                      </p>
                                      <p className="text-sm font-bold text-rose-600">
                                        {formatMinor(Math.abs(myDelta), group.currency)}
                                      </p>
                                    </>
                                  ) : (
                                    <p className="text-xs font-medium text-slate-400">
                                      {myPaid > 0 ? 'Paid for self' : 'Not involved'}
                                    </p>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedExpenseId(expanded ? null : expense.id)
                                  }
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                  aria-label={expanded ? 'Collapse details' : 'Expand details'}
                                >
                                  {expanded ? (
                                    <ChevronUp className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {expanded && (
                              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                  <span>
                                    Added by {expense.createdBy.name} · Split among{' '}
                                    {expense.splits.length}{' '}
                                    {expense.splits.length === 1 ? 'person' : 'people'}
                                  </span>

                                  {canManage && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingExpense(expense);
                                          setExpenseModalOpen(true);
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                      >
                                        <Pencil className="h-3 w-3" />
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deleteExpenseMutation.isPending}
                                        onClick={() => handleDeleteExpense(expense)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        Delete
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                                  {expense.splits.map((s) => (
                                    <li
                                      key={s.userId}
                                      className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs"
                                    >
                                      <span className="font-medium text-slate-800">
                                        {s.userId === user?.id ? `${s.name} (You)` : s.name}
                                      </span>
                                      <span className="font-semibold text-slate-700">
                                        {formatMinor(s.owedMinor, group.currency)}
                                        {expense.splitType === 'PERCENTAGE' &&
                                          s.inputValue !== null && (
                                            <span className="ml-1 font-normal text-slate-400">
                                              ({s.inputValue}%)
                                            </span>
                                          )}
                                        {expense.splitType === 'SHARES' &&
                                          s.inputValue !== null && (
                                            <span className="ml-1 font-normal text-slate-400">
                                              ({s.inputValue} sh)
                                            </span>
                                          )}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}

                {pagination && pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                    <span>
                      Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={pagination.page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={!pagination.hasMore}
                        onClick={() => setPage((p) => p + 1)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {activeTab === 'balances' && (
          <div className="mt-6 space-y-6">
            <div className="grid gap-6 lg:grid-cols-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Simplified settle-up plan
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Minimum transfers needed so everyone reaches zero balance.
                    </p>
                  </div>
                </div>

                {balancesQuery.isLoading ? (
                  <div className="mt-4 space-y-2.5">
                    {[1, 2].map((k) => (
                      <div key={k} className="h-14 animate-pulse rounded-xl bg-slate-100" />
                    ))}
                  </div>
                ) : suggestions.length === 0 ? (
                  <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
                    <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                    <p className="mt-2 text-sm font-bold text-emerald-900">
                      Everyone is settled up!
                    </p>
                    <p className="mt-0.5 text-xs text-emerald-700">
                      No pending payments between group members.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {suggestions.map((s) => {
                      const involvesMe =
                        s.fromUser.userId === user?.id || s.toUser.userId === user?.id;
                      const iPay = s.fromUser.userId === user?.id;

                      return (
                        <li
                          key={`${s.fromUser.userId}-${s.toUser.userId}`}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                            involvesMe
                              ? 'border-emerald-200 bg-emerald-50/40'
                              : 'border-slate-200 bg-slate-50/40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 text-sm">
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 text-xs font-semibold text-rose-800">
                              {getInitials(s.fromUser.name)}
                            </div>
                            <span className="font-semibold text-slate-900">
                              {iPay ? 'You' : s.fromUser.name}
                            </span>
                            <ArrowRight className="h-4 w-4 text-slate-400" />
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                              {getInitials(s.toUser.name)}
                            </div>
                            <span className="font-semibold text-slate-900">
                              {s.toUser.userId === user?.id ? 'You' : s.toUser.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-3">
                            <span className="text-sm font-bold text-slate-900">
                              {formatMinor(s.amountMinor, group.currency)}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setSettlePrefill({
                                  fromUserId: s.fromUser.userId,
                                  toUserId: s.toUser.userId,
                                  amountMinor: s.amountMinor,
                                });
                                setSettleModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                            >
                              <HandCoins className="h-3.5 w-3.5" />
                              Settle up
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
                <h2 className="text-base font-bold text-slate-900">Net balances</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Each member&apos;s overall position in {group.currency}.
                </p>

                <ul className="mt-4 divide-y divide-slate-100">
                  {memberBalances.map((m) => (
                    <li
                      key={m.userId}
                      className="flex items-center justify-between gap-2 py-3 text-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                          {getInitials(m.name)}
                        </div>
                        <div>
                          <span className="font-medium text-slate-900">
                            {m.userId === user?.id ? `${m.name} (You)` : m.name}
                          </span>
                        </div>
                      </div>

                      {m.netBalanceMinor > 0 ? (
                        <div className="text-right">
                          <span className="block text-xs font-bold text-emerald-600">
                            +{formatMinor(m.netBalanceMinor, group.currency)}
                          </span>
                          <span className="text-[11px] text-slate-400">is owed</span>
                        </div>
                      ) : m.netBalanceMinor < 0 ? (
                        <div className="text-right">
                          <span className="block text-xs font-bold text-rose-600">
                            -{formatMinor(Math.abs(m.netBalanceMinor), group.currency)}
                          </span>
                          <span className="text-[11px] text-slate-400">owes</span>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">Settled</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Recorded settlements</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    History of payments logged in this group.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  {settlements.length} {settlements.length === 1 ? 'payment' : 'payments'}
                </span>
              </div>

              {settlementsQuery.isLoading ? (
                <div className="mt-4 h-16 animate-pulse rounded-xl bg-slate-100" />
              ) : settlements.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
                  No settlements recorded yet.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {settlements.map((s) => {
                    const canUndo =
                      isOwner ||
                      s.fromUser.userId === user?.id ||
                      s.toUser.userId === user?.id;

                    return (
                      <li
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      >
                        <div>
                          <p className="text-sm text-slate-800">
                            <span className="font-semibold text-slate-900">
                              {s.fromUser.userId === user?.id ? 'You' : s.fromUser.name}
                            </span>{' '}
                            paid{' '}
                            <span className="font-semibold text-slate-900">
                              {s.toUser.userId === user?.id ? 'You' : s.toUser.name}
                            </span>{' '}
                            <span className="font-bold text-emerald-700">
                              {formatMinor(s.amountMinor, group.currency)}
                            </span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {new Date(s.createdAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                            {s.note ? ` · "${s.note}"` : ''}
                          </p>
                        </div>

                        {canUndo && (
                          <button
                            type="button"
                            disabled={undoSettlementMutation.isPending}
                            onClick={() => handleUndoSettlement(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Undo
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
              <h2 className="text-base font-bold text-slate-900">Group members</h2>
              <p className="mt-1 text-xs text-slate-500">
                Members can only leave or be removed when their group balance is settled to zero.
              </p>

              {memberError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                >
                  {memberError}
                </div>
              )}

              <ul className="mt-5 divide-y divide-slate-100">
                {group.members.map((member) => {
                  const isSelf = member.userId === user?.id;
                  const isSoleOwner = member.role === 'OWNER' && ownerCount <= 1;
                  const canAct = (isOwner || isSelf) && !isSoleOwner;
                  const settled = member.netBalanceMinor === 0;

                  return (
                    <li
                      key={member.userId}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                          {getInitials(member.name)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {member.name}
                            </span>
                            {isSelf && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                You
                              </span>
                            )}
                            {member.role === 'OWNER' && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                                Owner
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">{member.email}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`text-xs font-semibold ${
                            member.netBalanceMinor > 0
                              ? 'text-emerald-600'
                              : member.netBalanceMinor < 0
                                ? 'text-rose-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {member.netBalanceMinor > 0
                            ? `+${formatMinor(member.netBalanceMinor, group.currency)}`
                            : member.netBalanceMinor < 0
                              ? formatMinor(member.netBalanceMinor, group.currency)
                              : 'Settled'}
                        </span>

                        {canAct && (
                          <button
                            type="button"
                            disabled={!settled || removeMemberMutation.isPending}
                            title={
                              settled
                                ? isSelf
                                  ? 'Leave group'
                                  : 'Remove member'
                                : 'Balance must be zero before removing'
                            }
                            onClick={() => removeMemberMutation.mutate(member.userId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {isSelf ? 'Leave' : 'Remove'}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900">Add by email</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Add anyone who already has a SplitEasy account.
                </p>

                <form
                  onSubmit={addMemberForm.handleSubmit((values) =>
                    addMemberMutation.mutate(values),
                  )}
                  className="mt-4 space-y-3"
                  noValidate
                >
                  <div>
                    <input
                      type="email"
                      placeholder="friend@example.com"
                      className="block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      {...addMemberForm.register('email')}
                    />
                    {addMemberForm.formState.errors.email && (
                      <p className="mt-1 text-xs text-rose-600">
                        {addMemberForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={addMemberMutation.isPending}
                    className="flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {addMemberMutation.isPending ? 'Adding…' : 'Add member'}
                  </button>
                </form>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900">Share invite link</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Generate a 7-day link so friends can sign up and join directly.
                </p>

                {inviteData ? (
                  <div className="mt-4 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={inviteUrl}
                        className="block w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyInvite()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Expires {new Date(inviteData.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => inviteMutation.mutate()}
                    disabled={inviteMutation.isPending}
                    className="mt-4 flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                  >
                    {inviteMutation.isPending ? 'Generating…' : 'Generate invite link'}
                  </button>
                )}
              </section>
            </div>
          </div>
        )}

        {activeTab === 'activity' && (
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Activity feed</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Audit log of expenses, settlements, and membership changes.
                </p>
              </div>
              {activityPagination && (
                <span className="text-xs font-medium text-slate-500">
                  {activityPagination.total}{' '}
                  {activityPagination.total === 1 ? 'event' : 'events'}
                </span>
              )}
            </div>

            {activityQuery.isLoading ? (
              <div className="mt-4 space-y-3">
                {[1, 2, 3].map((k) => (
                  <div key={k} className="h-14 animate-pulse rounded-xl bg-slate-100" />
                ))}
              </div>
            ) : activityQuery.isError ? (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/40 p-6 text-center">
                <p className="text-sm font-semibold text-rose-700">
                  Could not load activity history.
                </p>
                <button
                  type="button"
                  onClick={() => void activityQuery.refetch()}
                  className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Retry
                </button>
              </div>
            ) : activities.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 py-10 text-center">
                <Activity className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-700">No activity yet</p>
              </div>
            ) : (
              <>
                <ul className="mt-4 divide-y divide-slate-100">
                  {activities.map((item) => {
                    const desc = describeActivity(item, user?.id);
                    const Icon = desc.icon;
                    return (
                      <li key={item.id} className="flex items-start gap-3.5 py-3.5">
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${desc.toneClass}`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-800">{desc.summary}</p>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {new Date(item.createdAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {activityPagination && activityPagination.totalPages > 1 && (
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
                    <span>
                      Page {activityPagination.page} of {activityPagination.totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={activityPagination.page <= 1}
                        onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={!activityPagination.hasMore}
                        onClick={() => setActivityPage((p) => p + 1)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {user && (
        <>
          <ExpenseModal
            open={expenseModalOpen}
            onClose={() => {
              setExpenseModalOpen(false);
              setEditingExpense(null);
            }}
            group={group}
            editingExpense={editingExpense}
            currentUserId={user.id}
          />

          <SettleUpModal
            open={settleModalOpen}
            onClose={() => {
              setSettleModalOpen(false);
              setSettlePrefill(null);
            }}
            group={group}
            currentUserId={user.id}
            prefill={settlePrefill}
          />
        </>
      )}
    </div>
  );
}
