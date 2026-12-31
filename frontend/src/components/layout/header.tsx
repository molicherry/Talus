import { ChevronDown, KeyRound, LogOut, Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ChangePasswordDialog } from "../../features/auth/components/change-password-dialog";
import { useAuth } from "../../hooks/use-auth";
import { useTranslation } from "../../i18n";
import { clearAuthToken } from "../../lib/auth";
import { Button } from "../ui/button";
import { AppearanceControls } from "./appearance-controls";
import { PageSwitcher } from "./page-switcher";

interface HeaderProps {
  onOpenSidebar: () => void;
  sidebarOpen: boolean;
  collapsed: boolean;
  onToggleSidebar: () => void;
}

export function Header({ onOpenSidebar, sidebarOpen, collapsed, onToggleSidebar }: HeaderProps) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [showDropdown, setShowDropdown] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const toggleLabel = t(collapsed ? "header.expandSidebar" : "header.collapseSidebar");

  useEffect(() => {
    if (!showDropdown) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowDropdown(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showDropdown]);

  const handleLogout = () => {
    clearAuthToken();
    window.location.href = "/login";
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-card px-3 sm:gap-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-1 sm:gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onOpenSidebar}
          aria-label={t("header.openMenu")}
          aria-expanded={sidebarOpen}
          aria-controls="mobile-navigation"
          className="shrink-0 text-muted-foreground hover:text-foreground lg:hidden"
        >
          <Menu className="size-5" />
        </Button>
        <span className="truncate font-semibold tracking-tight sm:hidden">{t("app.name")}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-controls="desktop-navigation"
          aria-expanded={!collapsed}
          className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
        >
          <ToggleIcon className="size-[19px]" />
        </Button>
        <span className="mx-1 hidden h-5 w-px bg-border lg:block" aria-hidden="true" />
        <PageSwitcher />
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        <AppearanceControls />
        {user && (
          <div
            className="relative sm:ml-2 sm:border-l sm:border-border sm:pl-3"
            onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setShowDropdown(false);
            }}
          >
            <Button
              ref={menuButton}
              aria-expanded={showDropdown}
              aria-controls="user-actions"
              type="button"
              variant="ghost"
              onClick={() => setShowDropdown(!showDropdown)}
              aria-label={user.username}
              className="gap-2 rounded-full px-1 sm:rounded-lg sm:pr-2"
            >
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-primary-subtle text-sm font-semibold text-link ring-1 ring-inset ring-link/10">
                {Array.from(user.username)[0]?.toUpperCase()}
              </span>
              <span className="hidden max-w-40 truncate sm:inline">{user.username}</span>
              <ChevronDown className={`hidden size-3.5 text-muted-foreground transition-transform sm:block ${showDropdown ? "rotate-180" : ""}`} />
            </Button>
            {showDropdown && (
              <div
                id="user-actions"
                className="menu-enter absolute right-0 z-20 mt-2 w-52 rounded-xl border border-border bg-card-elevated p-1 shadow-dropdown"
              >
                <p className="truncate border-b border-border px-3 py-2 text-sm font-medium sm:hidden">{user.username}</p>
                <button
                  type="button"
                  onClick={() => {
                    setShowDropdown(false);
                    setShowPasswordModal(true);
                  }}
                  className="touch-target flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-foreground transition-colors hover:bg-secondary"
                >
                  <KeyRound className="size-4 text-muted-foreground" />
                  {t("auth.changePassword")}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="touch-target flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-danger transition-colors hover:bg-danger-subtle"
                >
                  <LogOut className="size-4" />
                  {t("header.logout")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {showPasswordModal && (
        <ChangePasswordDialog
          onClose={() => setShowPasswordModal(false)}
          returnFocusRef={menuButton}
        />
      )}
    </header>
  );
}
