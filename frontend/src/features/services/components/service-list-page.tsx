import { Plus } from "lucide-react";
import { buttonVariants } from "../../../components/ui/button";
import { cn } from "../../../lib/utils";
import { Link } from "react-router-dom";
import { useTranslation } from "../../../i18n";
import { ServiceList } from "./service-list";

export function ServiceListPage() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("nav.services")}</h1>
        <Link
          to="/services/new"
          className={cn(buttonVariants(), "h-10 px-3 sm:px-4")}
        >
          <Plus className="h-4 w-4" />
          {t("service.add")}
        </Link>
      </div>
      <ServiceList />
    </div>
  );
}
