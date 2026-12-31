import {
  FileClock, Fingerprint, KeyRound, LayoutDashboard, Network, Server, Settings,
} from "lucide-react";

import { useAuth } from "../../hooks/use-auth";

const workspace = [
  { to: "/", label: "nav.dashboard", icon: LayoutDashboard },
  { to: "/servers", label: "nav.servers", icon: Server },
  { to: "/services", label: "nav.services", icon: Network },
];

const credentials = { to: "/credentials", label: "nav.credentials", icon: KeyRound };
const adminItems = [
  { to: "/api-keys", label: "nav.apiKeys", icon: Fingerprint },
  { to: "/settings", label: "nav.settings", icon: Settings },
];
const logs = { to: "/usage-logs", label: "nav.usageLogs", icon: FileClock };

// The drawer, desktop rail and page switcher share the same permission checks.
export function useNavigationGroups() {
  const { canViewUsageLogs, isAdmin } = useAuth();
  return [
    { label: "nav.workspace", items: workspace },
    { label: "nav.management", items: [
      credentials,
      ...(isAdmin ? adminItems : []),
      ...(canViewUsageLogs ? [logs] : []),
    ] },
  ];
}
