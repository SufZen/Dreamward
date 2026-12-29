import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProposalRow } from '@dreamward/shared';
import { api } from '@/lib/api';

interface ProposalsResponse {
  items: ProposalRow[];
  pendingCount: number;
}

const pendingProposals = {
  queryKey: ['proposals'],
  queryFn: () => api.get<ProposalsResponse>('/proposals?status=pending'),
  refetchInterval: 30_000,
};

export function usePendingCount() {
  return useQuery({ ...pendingProposals, select: (d) => d.pendingCount });
}

export function usePendingAgentDrafts() {
  return useQuery({
    queryKey: ['proposals', 'external'],
    queryFn: () => api.get<ProposalsResponse>('/proposals?source=external&status=pending'),
    refetchInterval: 30_000,
    select: (d) => d.items,
  });
}

/** Invalidate every feature a proposal could have changed, so the UI updates live. */
function invalidateAll(qc: ReturnType<typeof useQueryClient>) {
  for (const key of [
    ['proposals'],
    ['goals'],
    ['goals-summary'],
    ['journal'],
    ['life-vision'],
    ['content-blocks'],
    ['actions'],
    ['categories'],
  ]) {
    qc.invalidateQueries({ queryKey: key });
  }
  qc.invalidateQueries({ queryKey: ['category'] }); // any category detail
}

export function useResolveProposal() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['proposals'] });
  const approve = useMutation({
    mutationFn: ({ id, source }: ProposalRow) => api.post<ProposalRow>(`/proposals/${id}/approve`, source ? {
      reviewedDraft: id,
      offsetMinutes: -new Date(source.sourceDate + 'T12:00:00').getTimezoneOffset(),
    } : undefined),
    onSuccess: () => invalidateAll(qc),
    onError: refresh,
  });
  const reject = useMutation({
    mutationFn: ({ id }: ProposalRow) => api.post<ProposalRow>(`/proposals/${id}/reject`),
    onSettled: refresh,
  });
  return { approve, reject };
}
