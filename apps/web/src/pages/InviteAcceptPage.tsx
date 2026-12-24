import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Users } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getApiErrorMessage } from '../api/auth';
import { acceptInviteApi } from '../api/groups';
import { AppHeader } from '../components/AppHeader';
import { useToast } from '../components/ToastContext';

export function InviteAcceptPage() {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const acceptMutation = useMutation({
    mutationFn: () => acceptInviteApi(token),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['me'] }),
      ]);
      toast.success(
        res.alreadyMember
          ? `You are already a member of "${res.groupName}"`
          : `Joined "${res.groupName}"`,
      );
      navigate(`/groups/${res.groupId}`, { replace: true });
    },
  });

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />

      <main className="mx-auto flex max-w-md flex-col items-center px-6 py-16">
        <div className="w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <Users className="h-6 w-6" />
          </div>

          <h1 className="mt-4 text-xl font-bold text-slate-900">Group invitation</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            You&apos;ve been invited to join a shared expense group on SplitEasy.
          </p>

          {acceptMutation.isError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            >
              {getApiErrorMessage(acceptMutation.error, 'This invite link is invalid or expired')}
            </div>
          )}

          <button
            type="button"
            onClick={() => acceptMutation.mutate()}
            disabled={!token || acceptMutation.isPending}
            className="mt-6 flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {acceptMutation.isPending ? 'Joining group…' : 'Accept invite & join group'}
          </button>

          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to dashboard
          </Link>
        </div>
      </main>
    </div>
  );
}
