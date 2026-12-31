import { Clock3, Cpu, HardDrive, MemoryStick, SquareTerminal } from "lucide-react";
import { Link } from "react-router-dom";

import { MetricBar } from "../../../components/ui/metric-bar";
import { StatusIndicator } from "../../../components/ui/status-indicator";
import { useTranslation } from "../../../i18n";
import { formatLocalTime } from "../../../lib/datetime";
import type { Server } from "../../../types/models";
import { AgentMonitoringStatus } from "../../servers/components/monitoring-status";

interface ServerCardProps {
  server: Server;
}

export function ServerCard({ server }: ServerCardProps) {
  const { t } = useTranslation();
  const status = server.status ?? "unknown";
  const lastSeen = formatLocalTime(server.last_seen);

  return (
    <article className="group relative flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-card transition-[box-shadow,border-color] duration-200 hover:border-border-hover hover:shadow-elevated focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background sm:p-5">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold tracking-tight text-foreground transition-colors group-hover:text-link">
            <Link
              to={`/servers/${server.id}`}
              title={server.name}
              className="after:absolute after:inset-0 focus-visible:outline-none"
            >
              {server.name}
            </Link>
          </h3>
          <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={server.host}>{server.host}</p>
        </div>
        <StatusIndicator status={status} size="sm" showLabel badge className="shrink-0" />
      </div>

      <div className="space-y-3">
        <MetricBar label={t("agentMonitor.sections.cpu")} value={server.latest_metrics?.cpu_percent ?? null} icon={Cpu} />
        <MetricBar label={t("agentMonitor.sections.memory")} value={server.latest_metrics?.memory_percent ?? null} icon={MemoryStick} />
        <MetricBar label={t("agentMonitor.sections.disk")} value={server.latest_metrics?.disk_percent ?? null} icon={HardDrive} />
      </div>
      <div className="mb-4 flex-1">
        <AgentMonitoringStatus status={server.monitoring} compact />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground tabular-nums">
          <Clock3 className="size-3.5 shrink-0" />
          <span className="truncate">{lastSeen ? t("server.lastSeen", { time: lastSeen }) : t("server.neverSeen")}</span>
        </span>
        {/* Keep shortcuts above the stretched detail link. */}
        <Link
          to={`/servers/${server.id}/terminal`}
          className="touch-target relative z-10 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-primary-subtle px-2.5 py-1.5 font-medium text-link transition-colors hover:bg-link hover:text-card"
        >
          <SquareTerminal className="size-3.5" />
          {t("server.terminal")}
        </Link>
      </div>
    </article>
  );
}
