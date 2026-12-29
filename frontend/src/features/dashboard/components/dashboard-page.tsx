import { Plus, RefreshCw, Timer } from "lucide-react";
import { Link } from "react-router-dom";

import { Button, buttonVariants } from "../../../components/ui/button";
import { useTranslation } from "../../../i18n";
import { cn } from "../../../lib/utils";
import { DASHBOARD_INTERVAL_MS, useDashboardData } from "../hooks/use-dashboard";
import { DashboardGrid } from "./dashboard-grid";

export function DashboardPage() {
  const { data: servers, isLoading, isError, error, isFetching, refetch } = useDashboardData();
  const { t } = useTranslation();

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("dashboard.title")}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground sm:text-sm">
            <Timer className="size-3.5" />
            {t("dashboard.refreshInterval", { seconds: DASHBOARD_INTERVAL_MS / 1000 })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="size-10 text-muted-foreground"
            onClick={() => refetch()}
            disabled={isFetching}
            title={t("dashboard.refresh")}
            aria-label={t("dashboard.refresh")}
          >
            <RefreshCw className={cn("size-4", isFetching && "motion-safe:animate-spin")} />
          </Button>
          {servers && servers.length > 0 && (
            <Link
              to="/servers/new"
              aria-label={t("dashboard.addServer")}
              className={cn(buttonVariants(), "h-10 px-3 sm:px-4")}
            >
              <Plus className="size-4" />
              <span className="max-[360px]:sr-only">{t("dashboard.addServer")}</span>
            </Link>
          )}
        </div>
      </div>
      <DashboardGrid
        servers={servers}
        isLoading={isLoading}
        isError={isError}
        isFetching={isFetching}
        error={error}
        refetch={refetch}
      />
    </div>
  );
}
