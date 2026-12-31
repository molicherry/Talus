import { ArrowUpCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink } from "react-router-dom";

import { ReleaseUpdateDialog } from "../../features/updates/components/release-update-dialog";
import { useReleaseUpdate } from "../../features/updates/hooks/use-release-update";
import { useTranslation } from "../../i18n";
import { cn } from "../../lib/utils";
import { Dialog } from "../ui/dialog";
import { Logo } from "../ui/logo";
import { useNavigationGroups } from "./navigation";

const VERSION = import.meta.env.VITE_APP_VERSION || "dev";
// Match the header's Tailwind lg breakpoint, including custom browser font sizes.
const DESKTOP_QUERY = "(min-width: 64rem)";

interface SidebarProps {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
}

export function Sidebar({ open, collapsed, onClose }: SidebarProps) {
  const { t } = useTranslation();
  const groups = useNavigationGroups();
  const { data: updateStatus } = useReleaseUpdate();
  const [openedVersion, setOpenedVersion] = useState<string | null>(null);
  const updateButton = useRef<HTMLButtonElement>(null);
  const release = updateStatus?.update_available ? updateStatus.latest_release : null;
  const releaseVersion = release?.version ?? null;
  const releaseOpen = releaseVersion !== null && openedVersion === releaseVersion;
  const currentVersion = updateStatus?.current_version ?? VERSION;

  useEffect(() => {
    setOpenedVersion(null);
  }, [releaseVersion]);

  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (desktop && open) onClose();
  }, [desktop, open, onClose]);

  const compact = desktop && collapsed;
  const brand = (
    <span className="flex items-center gap-3 text-xl font-semibold tracking-tight text-white">
      <span className="brand-tile grid size-9 shrink-0 place-items-center rounded-xl">
        <Logo className="size-5" />
      </span>
      <span className={cn("transition-opacity", compact && "opacity-0")}>{t("app.name")}</span>
    </span>
  );
  const content = (
    <>
      <nav
        aria-label={t("nav.main")}
        className="min-h-0 flex-1 space-y-6 overflow-x-hidden overflow-y-auto px-3 py-6"
      >
        {groups.map(group => (
          <div key={group.label} className="space-y-1">
            <div className="mb-2 flex h-5 items-center px-3.5">
              <span className={cn(
                "whitespace-nowrap text-[11px] font-semibold uppercase tracking-widest text-sidebar-muted transition-opacity",
                compact && "sr-only",
              )}>
                {t(group.label)}
              </span>
              {compact && <span className="h-px w-full bg-sidebar-border" aria-hidden="true" />}
            </div>
            {group.items.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                aria-label={t(label)}
                onClick={onClose}
                className={({ isActive }) => cn(
                  "touch-target group relative flex h-11 items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors focus-visible:outline-sky-300",
                  isActive
                    ? "bg-sidebar-active text-sidebar-active-foreground ring-1 ring-inset ring-sky-300/15"
                    : "text-sidebar-foreground hover:bg-white/[0.07] hover:text-white",
                )}
              >
                <Icon className="size-[18px] shrink-0 transition-colors group-aria-[current=page]:text-sky-300" />
                <span
                  aria-hidden="true"
                  className={compact
                    ? "sidebar-tooltip fixed left-20 z-50 hidden whitespace-nowrap rounded-md bg-slate-950 px-3 py-2 text-xs text-white shadow-dropdown group-hover:block group-focus-visible:block"
                    : "truncate"}
                >
                  {t(label)}
                </span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className={cn(
        "flex shrink-0 items-center justify-between gap-2 border-t border-sidebar-border py-3",
        compact ? "flex-col px-2" : "px-5",
      )}>
        <div className={cn("flex min-w-0 items-center gap-2", compact && "flex-col")}>
          <p className={cn("truncate text-xs font-medium text-sidebar-muted", compact && "max-w-14 text-[10px]")} title={currentVersion}>{currentVersion}</p>
          <span aria-live="polite" aria-atomic="true" className="sr-only">
            {release ? t("releaseUpdate.viewVersion", { version: release.version }) : ""}
          </span>
          {release && (
            <button
              ref={updateButton}
              type="button"
              aria-label={t("releaseUpdate.viewVersion", { version: release.version })}
              aria-haspopup="dialog"
              aria-expanded={releaseOpen}
              aria-controls="release-update-dialog"
              title={t("releaseUpdate.viewVersion", { version: release.version })}
              onClick={() => setOpenedVersion(release.version)}
              className="touch-target inline-flex shrink-0 items-center justify-center rounded-md bg-sky-400/15 px-2 py-1 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-400/25 focus-visible:outline-sky-300"
            >
              {compact ? <ArrowUpCircle className="size-4" /> : t("releaseUpdate.badge")}
            </button>
          )}
        </div>
        <a
          href="https://github.com/molicherry/Talus"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("app.githubRepository")}
          title={t("app.githubRepository")}
          className="touch-target inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-sky-300"
        >
          <svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4" aria-hidden="true">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
        </a>
      </div>
    </>
  );

  return (
    <>
      {!desktop ? (
        <Dialog
          id="mobile-navigation"
          open={open}
          onClose={onClose}
          title={brand}
          className="sidebar-surface m-0 mr-auto h-dvh max-h-none w-72 max-w-[calc(100vw-3rem)] rounded-none border-0 bg-sidebar"
          contentClassName="flex h-full flex-col p-0"
        >
          {content}
        </Dialog>
      ) : (
        <aside
          id="desktop-navigation"
          className={cn(
            "sidebar-surface sticky top-0 z-40 flex h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out",
            compact ? "w-18" : "w-60",
          )}
        >
          <div className="flex h-16 shrink-0 items-center overflow-hidden border-b border-sidebar-border pl-[1.125rem]">
            {brand}
          </div>
          {content}
        </aside>
      )}
      {release && (
        <ReleaseUpdateDialog
          open={releaseOpen}
          onClose={() => setOpenedVersion(null)}
          currentVersion={currentVersion}
          release={release}
          returnFocusRef={updateButton}
        />
      )}
    </>
  );
}
