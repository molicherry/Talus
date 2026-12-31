import type { Server } from "../../../types/models";

// Match only visible identifiers. Keep the API's order and its cached objects intact.
export function filterServers<T extends Pick<Server, "name" | "host">>(servers: T[], query: string): T[] {
  const term = query.trim().toLowerCase();
  if (!term) return servers;
  return servers.filter(server =>
    server.name.toLowerCase().includes(term) || server.host.toLowerCase().includes(term),
  );
}
