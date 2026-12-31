import { lazy, Suspense, useEffect } from "react";
import { useTranslation } from "../i18n";
import { Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";
import { PublicLayout } from "../components/layout/public-layout";
import { LoginPage } from "../features/auth/components/login-form";
import { SetupPage } from "../features/auth/components/setup-page";
import { useAuth } from "../hooks/use-auth";

const SettingsPage = lazy(() => import("../features/settings/settings-page").then(m => ({ default: m.SettingsPage })));
const UsageLogsPage = lazy(() => import("../features/usage-logs/components/usage-logs-page").then(m => ({ default: m.UsageLogsPage })));
const MainLayout = lazy(() => import("../components/layout/main-layout").then(m => ({ default: m.MainLayout })));
const DashboardPage = lazy(() => import("../features/dashboard/components/dashboard-page").then(m => ({ default: m.DashboardPage })));
const ApiKeysPage = lazy(() => import("../features/auth/components/api-keys-page").then(m => ({ default: m.ApiKeysPage })));
const CredentialCreatePage = lazy(() => import("../features/credentials/components/credential-create-page").then(m => ({ default: m.CredentialCreatePage })));
const CredentialEditPage = lazy(() => import("../features/credentials/components/credential-edit-page").then(m => ({ default: m.CredentialEditPage })));
const CredentialListPage = lazy(() => import("../features/credentials/components/credential-list-page").then(m => ({ default: m.CredentialListPage })));
const ExecPage = lazy(() => import("../features/servers/components/exec-page").then(m => ({ default: m.ExecPage })));
const ServerCreatePage = lazy(() => import("../features/servers/components/server-create-page").then(m => ({ default: m.ServerCreatePage })));
const ServerDetailPage = lazy(() => import("../features/servers/components/server-detail-page").then(m => ({ default: m.ServerDetailPage })));
const ServerEditPage = lazy(() => import("../features/servers/components/server-edit-page").then(m => ({ default: m.ServerEditPage })));
const ServerListPage = lazy(() => import("../features/servers/components/server-list-page").then(m => ({ default: m.ServerListPage })));
const ServiceCreatePage = lazy(() => import("../features/services/components/service-create-page").then(m => ({ default: m.ServiceCreatePage })));
const ServiceEditPage = lazy(() => import("../features/services/components/service-edit-page").then(m => ({ default: m.ServiceEditPage })));
const ServiceListPage = lazy(() => import("../features/services/components/service-list-page").then(m => ({ default: m.ServiceListPage })));
const TerminalPage = lazy(() => import("../features/terminal/components/terminal-page").then(m => ({ default: m.TerminalPage })));

function ProtectedRoute() {
  const { isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

function MonitoringRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/servers/${id}`} replace />;
}

function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <div className="text-center">
      <h1 className="text-6xl font-bold tracking-tight text-foreground">
        {t("notFound.title")}
      </h1>
      <p className="mt-4 text-muted-foreground">{t("notFound.message")}</p>
      <Link
        to="/"
        className="mt-6 inline-block font-medium text-link hover:text-link-hover"
      >
        {t("notFound.goHome")}
      </Link>
    </div>
  );
}

const pageTitles: Record<string, string> = {
  "": "nav.dashboard",
  servers: "nav.servers",
  services: "nav.services",
  credentials: "nav.credentials",
  "api-keys": "nav.apiKeys",
  settings: "nav.settings",
  "usage-logs": "nav.usageLogs",
  login: "auth.signIn",
  setup: "auth.createAccount",
};

export function AppRouter() {
  const { pathname } = useLocation();
  const { lang, t } = useTranslation();
  useEffect(() => {
    // Use section names only to keep hosts and search terms out of tab titles.
    const section = pathname.split("/")[1];
    const label = Object.hasOwn(pageTitles, section) ? pageTitles[section] : "notFound.title";
    document.title = `${t(label)} · ${t("app.name")}`;
    document.documentElement.lang = lang;
  }, [pathname, lang, t]);

  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      }
    >
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/servers" element={<ServerListPage />} />
            <Route path="/servers/new" element={<ServerCreatePage />} />
            <Route path="/servers/:id" element={<ServerDetailPage />} />
            <Route path="/servers/:id/edit" element={<ServerEditPage />} />
            <Route path="/servers/:id/exec" element={<ExecPage />} />
            <Route path="/servers/:id/terminal" element={<TerminalPage />} />
            <Route path="/servers/:id/monitoring" element={<MonitoringRedirect />} />
            <Route path="/credentials" element={<CredentialListPage />} />
            <Route path="/credentials/new" element={<CredentialCreatePage />} />
            <Route path="/credentials/:id/edit" element={<CredentialEditPage />} />
            <Route path="/services" element={<ServiceListPage />} />
            <Route path="/services/new" element={<ServiceCreatePage />} />
            <Route path="/services/:id/edit" element={<ServiceEditPage />} />
            <Route path="/api-keys" element={<ApiKeysPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/usage-logs" element={<UsageLogsPage />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
