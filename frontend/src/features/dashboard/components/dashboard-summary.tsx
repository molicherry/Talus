import { CircleCheck, CircleDashed, CircleOff, Server as ServerIcon } from "lucide-react";

import { useTranslation } from "../../../i18n";
import { cn } from "../../../lib/utils";
import type { Server } from "../../../types/models";

export type StatusFilter = "all" | "online" | "offline" | "other";

const tiles = {
  all: { label: "dashboard.summaryTotal", icon: ServerIcon, tone: "text-link", fill: "bg-primary-subtle" },
  online: { label: "dashboard.summaryOnline", icon: CircleCheck, tone: "text-success", fill: "bg-success-subtle" },
  offline: { label: "dashboard.summaryOffline", icon: CircleOff, tone: "text-danger", fill: "bg-danger-subtle" },
  other: { label: "dashboard.summaryOther", icon: CircleDashed, tone: "text-muted-foreground", fill: "bg-secondary" },
};

interface DashboardSummaryProps {
  servers: Server[];
  filter: StatusFilter;
  onFilter: (filter: StatusFilter) => void;
}

export function DashboardSummary({ servers, filter, onFilter }: DashboardSummaryProps) {
  const { t } = useTranslation();
  const counts = { all: servers.length, online: 0, offline: 0, other: 0 };
  for (const { status } of servers) {
    counts[status === "online" || status === "offline" ? status : "other"]++;
  }
  const filters: StatusFilter[] = ["all", "online", "offline"];
  // Keep an active filter reachable even when a refresh changes its count to zero.
  if (counts.other || filter === "other") filters.push("other");

  return (
    <div
      role="group"
      aria-label={t("dashboard.statusFilter")}
      className={cn(
        "mb-6 grid gap-2 sm:gap-4",
        filters.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3",
      )}
    >
      {filters.map(key => {
        const { label, icon: Icon, tone, fill } = tiles[key];
        const share = counts.all ? counts[key] / counts.all : 0;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => onFilter(filter === key ? "all" : key)}
            className={cn(
              "group flex min-w-0 flex-col items-start justify-center gap-1 rounded-xl border bg-card px-3 py-3 text-left shadow-card transition-[border-color,box-shadow,background-color] sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 sm:py-4",
              filter === key
                ? "border-ring/60 bg-primary-subtle/60 ring-1 ring-ring/15"
                : "border-border hover:border-border-hover hover:shadow-elevated",
            )}
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground sm:text-sm">
                <Icon className={cn("size-3.5 shrink-0 max-[360px]:hidden sm:hidden", tone)} />
                {t(label)}
              </span>
              <span className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl leading-7 font-semibold tracking-tight tabular-nums sm:text-[28px] sm:leading-8">
                  {counts[key]}
                </span>
                {key !== "all" && (
                  <span aria-hidden="true" className={cn("hidden text-xs font-medium tabular-nums md:inline", tone)}>
                    {Math.round(share * 100)}%
                  </span>
                )}
              </span>
            </span>
            <span aria-hidden="true" className={cn("relative hidden size-11 shrink-0 place-items-center rounded-full sm:grid", tone, fill)}>
              <Icon className="size-5" strokeWidth={1.8} />
              {key !== "all" && (
                <svg className="absolute -inset-1 size-[calc(100%+0.5rem)] -rotate-90" viewBox="0 0 40 40" fill="none">
                  <circle cx="20" cy="20" r="18" stroke="currentColor" strokeWidth="2" opacity="0.16" />
                  <circle
                    cx="20" cy="20" r="18" pathLength="100" stroke="currentColor" strokeWidth="2"
                    strokeDasharray="100" strokeDashoffset={100 * (1 - share)} strokeLinecap={share ? "round" : "butt"}
                    className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300"
                  />
                </svg>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
