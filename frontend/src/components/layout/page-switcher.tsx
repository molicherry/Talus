import { ArrowUpRight, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useTranslation } from "../../i18n";
import { Dialog } from "../ui/dialog";
import { useNavigationGroups } from "./navigation";

export function PageSwitcher() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const groups = useNavigationGroups();
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const term = query.trim().toLowerCase();
  const items = groups.flatMap(group => group.items).filter(
    item => t(item.label).toLowerCase().includes(term) || item.to.slice(1).includes(term),
  );
  const selected = Math.min(index, items.length - 1);
  const selectedId = selected >= 0 ? `${listId}-${selected}` : undefined;

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented || event.isComposing || event.repeat ||
        !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
        event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")
      ) return;
      // Editors and remote shells own their keyboard shortcuts.
      if (event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable], .xterm, [role=textbox]")) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onShortcut);
    return () => document.removeEventListener("keydown", onShortcut);
  }, []);

  const close = () => {
    setOpen(false);
    setIndex(0);
    setQuery("");
  };

  const go = (to: string) => {
    close();
    navigate(to);
  };

  return (
    <>
      <button
        type="button"
        className="touch-target flex min-w-0 items-center gap-2 rounded-lg p-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:w-64 sm:border sm:border-border sm:bg-background sm:px-3"
        aria-label={t("header.jump")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
      >
        <Search className="size-[17px] shrink-0" />
        <span className="hidden truncate sm:block">{t("header.jump")}</span>
        <kbd aria-hidden="true" className="ml-auto hidden rounded border border-border bg-card px-1.5 font-sans text-[11px] leading-5 sm:block">
          {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}
        </kbd>
      </button>
      <Dialog open={open} onClose={close} title={t("header.jump")} initialFocusRef={input}>
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={input}
            role="combobox"
            autoComplete="off"
            aria-autocomplete="list"
            aria-label={t("header.searchPages")}
            aria-controls={listId}
            aria-expanded="true"
            aria-activedescendant={selectedId}
            placeholder={t("header.searchPages")}
            value={query}
            onChange={event => { setQuery(event.target.value); setIndex(0); }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || !items.length) return;
              if (event.key === "Enter") {
                event.preventDefault();
                go(items[selected].to);
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next = (selected + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                setIndex(next);
                document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
          />
        </div>
        <ul id={listId} role="listbox" aria-label={t("header.jump")} className="max-h-[45dvh] space-y-1 overflow-y-auto">
          {items.map(({ to, icon: Icon, label }, i) => (
            <li
              id={`${listId}-${i}`}
              key={to}
              role="option"
              aria-selected={selected === i}
              onClick={() => go(to)}
              onMouseMove={() => setIndex(i)}
              className="touch-target flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm aria-selected:bg-primary-subtle aria-selected:text-link"
            >
              <Icon className="size-4" />
              {t(label)}
              {selected === i && <ArrowUpRight className="ml-auto size-4" />}
            </li>
          ))}
        </ul>
        {items.length === 0 && <p role="status" className="py-5 text-center text-sm text-muted-foreground">{t("header.noPages")}</p>}
      </Dialog>
    </>
  );
}
