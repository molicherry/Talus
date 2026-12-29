import { RefreshError } from "../../../components/ui/refresh-error";
import { AlertTriangle, Pencil, Server, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { translateApiError } from "../../../lib/api-error";
import { Button } from "../../../components/ui/button";
import { ConfirmDialog } from "../../../components/ui/confirm-dialog";
import { StatusIndicator } from "../../../components/ui/status-indicator";
import { TBody, Table, TableCard, Td, Th, THead } from "../../../components/ui/table";
import { useTranslation } from "../../../i18n";
import { toast } from "../../../lib/toast";
import type { QueryResult } from "../../../lib/query";
import type { ServerSummary } from "../../../types/models";
import { useDeleteServer } from "../hooks/use-servers";
import { filterServers } from "../lib/filter-servers";
import { NoMatchingServers } from "./server-search";
import { AgentMonitoringStatus } from "./monitoring-status";

interface ServerListProps {
  result: QueryResult<ServerSummary[]>;
  search: string;
  onReset: () => void;
}

export function ServerList({ result, search, onReset }: ServerListProps) {
  const navigate = useNavigate();
  const { data: servers, isLoading, isError, error, isFetching, refetch } = result;
  const deleteMutation = useDeleteServer();
  const { t } = useTranslation();

  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);

  const handleDelete = () => {
    if (deleteTarget === null || deleteMutation.isPending) return;
    deleteMutation.mutate(deleteTarget.id, {
      onSuccess: () => {
        toast.success(t("server.toast.deleted"));
        setDeleteTarget(null);
      },
      onError: () => {
        toast.error(t("server.toast.deleteFailed"));
        setDeleteTarget(null);
      },
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {["sk-1", "sk-2", "sk-3"].map((id) => (
          <div key={id} className="h-14 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }

  if (isError && servers === undefined) {
    return (
      <div className="rounded-2xl border border-danger/20 bg-danger-subtle p-8 text-center">
        <p className="text-sm text-danger">{translateApiError(error, t, t("server.loadError"))}</p>
        <Button type="button" variant="outline" onClick={() => refetch()} className="mt-4">
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  const refreshError = (
    <RefreshError error={error} isFetching={isFetching} onRetry={() => refetch()} />
  );

  if (!servers || servers.length === 0) {
    return (
      <>
        {refreshError}
        <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center">
          <Server className="mx-auto mb-3 size-7 text-muted-foreground" />
          <p className="text-muted-foreground">{t("server.emptyState")}</p>
        </div>
      </>
    );
  }

  const results = filterServers(servers, search);
  return (
    <>
      {refreshError}
      {results.length === 0 ? <NoMatchingServers onReset={onReset} /> : (
        <TableCard className="resource-list">
          <Table>
            <THead>
              <tr>
                <Th>{t("server.name")}</Th>
                <Th>{t("server.host")}</Th>
                <Th>{t("server.status.column")}</Th>
                <Th align="right">
                  {t("common.actions")}
                </Th>
              </tr>
            </THead>
            <TBody>
              {results.map((server) => (
                <tr key={server.id} className="transition-colors hover:bg-muted/40">
                  <Td>
                    <button
                      type="button"
                      onClick={() => navigate(`/servers/${server.id}`)}
                      className="text-left text-sm font-semibold text-link transition-colors hover:text-link-hover hover:underline"
                    >
                      {server.name}
                    </button>
                    <span className="ml-2 inline-flex rounded-full bg-muted px-2 py-0.5 align-middle text-[11px] text-muted-foreground">
                      {t(`server.connection.${server.connection.mode}`)}
                    </span>
                    {(server.host_key_mismatch || server.host_key_unverified) && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-warning-subtle px-2 py-0.5 align-middle text-[11px] font-medium text-warning">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {t(server.host_key_unverified ? "server.hostKey.firstBadge" : "server.hostKey.badge")}
                      </span>
                    )}
                  </Td>
                  <Td mobileLabel={t("server.host")} className="text-muted-foreground">{server.host}</Td>
                  <Td mobileLabel={t("server.status.column")}>
                    <StatusIndicator status={server.status} size="sm" showLabel badge />
                    <AgentMonitoringStatus status={server.monitoring} compact />
                  </Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => navigate(`/servers/${server.id}/edit`)}
                        className="touch-target inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        aria-label={t("server.ariaEdit", { name: server.name })}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ id: server.id, name: server.name })}
                        className="touch-target inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-danger-subtle hover:text-danger"
                        aria-label={t("server.ariaDelete", { name: server.name })}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </Td>
                </tr>
              ))}
            </TBody>
          </Table>
        </TableCard>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("server.deleteTitle")}
        message={t("server.deleteMessageNamed", { name: deleteTarget?.name ?? "" })}
        confirmLabel={t("common.delete")}
        isPending={deleteMutation.isPending}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
