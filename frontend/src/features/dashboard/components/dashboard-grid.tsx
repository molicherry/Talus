import { useState } from "react";

import { RefreshError } from "../../../components/ui/refresh-error";
import { translateApiError } from "../../../lib/api-error";
import { Button } from "../../../components/ui/button";
import { useTranslation } from "../../../i18n";
import type { Server } from "../../../types/models";
import { NoMatchingServers, ServerSearch } from "../../servers/components/server-search";
import { filterServers } from "../../servers/lib/filter-servers";
import { DashboardEmpty } from "./dashboard-empty";
import { DashboardSummary, type StatusFilter } from "./dashboard-summary";
import { ServerCard } from "./server-card";
import { ServerCardSkeleton } from "./server-card-skeleton";

const grid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-4";

interface DashboardGridProps {
  servers: Server[] | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  error: Error | null;
  refetch: () => void;
}

export function DashboardGrid({ servers, isLoading, isError, isFetching, error, refetch }: DashboardGridProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");

  if (isLoading) {
    return (
      <>
        <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl sm:h-[90px] border border-border bg-card" />
          ))}
        </div>
        <div className="mb-4 h-10" />
        <div className={grid}>
          <ServerCardSkeleton />
          <ServerCardSkeleton />
          <ServerCardSkeleton />
        </div>
      </>
    );
  }

  if (isError && servers === undefined) {
    return (
      <div className="rounded-2xl border border-danger/20 bg-danger-subtle p-8 text-center">
        <p className="text-sm text-danger">
          {translateApiError(error, t, t("server.loadError"))}
        </p>
        <Button type="button" variant="outline" onClick={() => refetch()} className="mt-4">
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  const refreshError = <RefreshError error={error} isFetching={isFetching} onRetry={refetch} />;

  if (!servers || servers.length === 0) {
    return <>{refreshError}<DashboardEmpty /></>;
  }

  const results = filterServers(servers, search).filter(({ status }) => {
    if (filter === "all") return true;
    if (filter === "other") return status !== "online" && status !== "offline";
    return status === filter;
  });

  return (
    <>
      {refreshError}
      <DashboardSummary servers={servers} filter={filter} onFilter={setFilter} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-base font-semibold tracking-tight sm:text-lg">{t("dashboard.subtitle")}</h2>
          <span role="status" className="text-xs text-muted-foreground tabular-nums">
            {filter !== "all" || search.trim()
              ? t("dashboard.results", { count: results.length, total: servers.length })
              : null}
          </span>
        </div>
        <ServerSearch value={search} onChange={setSearch} />
      </div>
      {results.length > 0 ? (
        <div className={grid}>
          {results.map(server => <ServerCard key={server.id} server={server} />)}
        </div>
      ) : (
        <NoMatchingServers onReset={() => { setFilter("all"); setSearch(""); }} />
      )}
    </>
  );
}
