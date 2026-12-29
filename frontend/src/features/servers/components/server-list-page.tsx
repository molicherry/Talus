import { Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { buttonVariants } from "../../../components/ui/button";
import { useTranslation } from "../../../i18n";
import { cn } from "../../../lib/utils";
import { useServers } from "../hooks/use-servers";
import { ServerList } from "./server-list";
import { ServerSearch } from "./server-search";

export function ServerListPage() {
  const { t } = useTranslation();
  const result = useServers();
  const [search, setSearch] = useState("");
  const count = result.data?.length ?? 0;
  const online = (result.data ?? []).filter(server => server.status === "online").length;
  const subtitle =
    count > 0 ? t("server.listSubtitleCount", { count, online }) : t("server.listSubtitle");

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("nav.servers")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {count > 0 && (
          <div className="order-last w-full md:order-none md:w-auto">
            <ServerSearch value={search} onChange={setSearch} />
          </div>
        )}
        <Link to="/servers/new" className={cn(buttonVariants(), "h-10 px-3 sm:px-4")}>
          <Plus className="size-4" />
          {t("server.add")}
        </Link>
      </div>
      <ServerList result={result} search={search} onReset={() => setSearch("")} />
    </div>
  );
}
