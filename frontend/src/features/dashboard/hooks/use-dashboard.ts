import { useQuery } from "../../../lib/query";
import { getServersWithMetrics } from "../api";

export const DASHBOARD_INTERVAL_MS = 5_000;

export function useDashboardData() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: getServersWithMetrics,
    refetchInterval: DASHBOARD_INTERVAL_MS,
    staleTime: 3_000,
  });
}
