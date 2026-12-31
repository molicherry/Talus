import { Search, SearchX, X } from "lucide-react";
import { useRef } from "react";

import { Button } from "../../../components/ui/button";
import { useTranslation } from "../../../i18n";

interface ServerSearchProps {
  value: string;
  onChange: (value: string) => void;
}

export function ServerSearch({ value, onChange }: ServerSearchProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex h-10 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 shadow-xs transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20 sm:w-64">
      <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <input
        type="search"
        ref={input}
        autoComplete="off"
        aria-label={t("server.search")}
        placeholder={t("server.search")}
        value={value}
        onChange={event => onChange(event.target.value)}
        className="min-w-0 flex-1 appearance-none bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label={t("server.clearSearch")}
          className="touch-target -mr-2 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => { onChange(""); input.current?.focus(); }}
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function NoMatchingServers({ onReset }: { onReset: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-2xl border border-dashed border-border-hover bg-card px-5 py-10 text-center">
      <SearchX className="mx-auto size-7 text-muted-foreground" />
      <p role="status" className="my-3 text-sm font-medium">{t("server.noMatches")}</p>
      <Button type="button" variant="outline" onClick={onReset}>{t("server.resetFilters")}</Button>
    </div>
  );
}
