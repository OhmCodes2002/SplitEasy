import { formatMinor } from '@spliteasy/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Crown,
  HandCoins,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getMeApi } from '../api/auth';
import { listGroupsApi } from '../api/groups';
import { useAuth } from '../auth/AuthContext';
import { AppHeader } from '../components/AppHeader';
import { CreateGroupModal } from '../components/CreateGroupModal';

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: getMeApi,
  });

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: listGroupsApi,
  });

  const summary = meQuery.data?.summary ?? {
    totalOwedMinor: 0,
    totalOweMinor: 0,
    netBalanceMinor: 0,
  };

  const groups = groupsQuery.data ?? [];
  const uniqueCurrencies = [...new Set(groups.map((g) => g.currency))];
  const summaryCurrency = uniqueCurrencies.length === 1 ? uniqueCurrencies[0]! : 'INR';

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />

      <main className="mx-auto max-w-5xl px-6 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Hi, {user?.name?.split(' ')[0] ?? 'there'}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Here is your overall balance across active groups.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            New group
          </button>
        </div>

        <section className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>You are owed</span>
              <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-emerald-600">
              {meQuery.isLoading ? '…' : formatMinor(summary.totalOwedMinor, summaryCurrency)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>You owe</span>
              <ArrowUpRight className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-rose-600">
              {meQuery.isLoading ? '…' : formatMinor(summary.totalOweMinor, summaryCurrency)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Net balance</span>
              <Wallet className="h-4 w-4 text-slate-500" />
            </div>
            <p
              className={`mt-2 text-2xl font-bold ${
                summary.netBalanceMinor > 0
                  ? 'text-emerald-600'
                  : summary.netBalanceMinor < 0
                    ? 'text-rose-600'
                    : 'text-slate-900'
              }`}
            >
              {meQuery.isLoading ? '…' : formatMinor(summary.netBalanceMinor, summaryCurrency)}
            </p>
          </div>
        </section>

        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Your groups</h2>
            <span className="text-xs font-medium text-slate-500">
              {groups.length} {groups.length === 1 ? 'group' : 'groups'}
            </span>
          </div>

          {groupsQuery.isLoading ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {[1, 2].map((key) => (
                <div
                  key={key}
                  className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
                />
              ))}
            </div>
          ) : groupsQuery.isError ? (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-rose-700">
                Could not load your groups right now.
              </p>
              <button
                type="button"
                onClick={() => void groupsQuery.refetch()}
                className="mt-3 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Retry
              </button>
            </div>
          ) : groups.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <Users className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">No groups yet</h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                Create a group for roommates, trips, or dinners and invite friends by email or link.
              </p>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Create your first group
              </button>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {groups.map((group) => {
                const net = group.myNetBalanceMinor;
                return (
                  <div
                    key={group.id}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                  >
                    <Link
                      to={`/groups/${group.id}`}
                      className="flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900 group-hover:text-emerald-700">
                            {group.name}
                          </h3>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {group.currency}
                          </span>
                          {group.role === 'OWNER' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                              <Crown className="h-3 w-3" />
                              Owner
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}
                        </p>
                      </div>
                      <ChevronRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                    </Link>

                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                      {net > 0 ? (
                        <>
                          <span className="text-slate-500">
                            You are owed{' '}
                            <strong className="font-semibold text-emerald-600">
                              {formatMinor(net, group.currency)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate(`/groups/${group.id}?tab=balances`)}
                            className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:text-emerald-700"
                          >
                            <HandCoins className="h-3.5 w-3.5" />
                            Balances
                          </button>
                        </>
                      ) : net < 0 ? (
                        <>
                          <span className="text-slate-500">
                            You owe{' '}
                            <strong className="font-semibold text-rose-600">
                              {formatMinor(Math.abs(net), group.currency)}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate(`/groups/${group.id}?tab=balances`)}
                            className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:text-rose-700"
                          >
                            <HandCoins className="h-3.5 w-3.5" />
                            Settle up
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="text-slate-500">Status</span>
                          <span className="font-medium text-slate-600">Settled up</span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <CreateGroupModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
