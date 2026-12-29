import { Loader2 } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { Outlet } from "react-router-dom";

import { useTranslation } from "../../i18n";
import { prefetchRoutes } from "../../lib/prefetch-routes";
import { RouteErrorBoundary } from "../ui/error-boundary";
import { Header } from "./header";
import { PageTransition } from "./page-transition";
import { Sidebar } from "./sidebar";
import { UpdateBanner } from "./update-banner";

const COLLAPSE_KEY = "talus-sidebar-collapsed";

function storedCollapse() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "true";
  } catch {
    return false;
  }
}

export function MainLayout() {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(storedCollapse);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const toggleSidebar = () => {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(COLLAPSE_KEY, String(!collapsed));
    } catch {
      // Keep the in-memory preference if storage is unavailable.
    }
  };

  // The document scrolls, so own its header offset for this layout's lifetime.
  // Apply before paint/anchor effects; cleanup also covers SPA navigation to login.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add("talus-app-layout");
    return () => root.classList.remove("talus-app-layout");
  }, []);

  // Warm the lazy route chunks in the background once the app shell mounts
  // (after login), so first visits to other sections are instant.
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => prefetchRoutes(), { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(prefetchRoutes, 1000);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        onClick={event => {
          event.preventDefault();
          const main = document.getElementById("main-content");
          main?.focus({ preventScroll: true });
          main?.scrollIntoView({ block: "start" });
        }}
        className="sr-only z-50 rounded-lg bg-card text-sm font-medium text-link shadow-dropdown focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-2"
      >
        {t("header.skipToContent")}
      </a>
      <Sidebar collapsed={collapsed} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          collapsed={collapsed}
          onToggleSidebar={toggleSidebar}
          sidebarOpen={sidebarOpen}
          onOpenSidebar={() => setSidebarOpen(true)}
        />
        <UpdateBanner />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:p-8">
          <RouteErrorBoundary>
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              }
            >
              <PageTransition><Outlet /></PageTransition>
            </Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
    </div>
  );
}
