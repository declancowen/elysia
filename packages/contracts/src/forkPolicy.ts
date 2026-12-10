/** Company fork policy. Keep upstream implementations available for merging. */
export const SINGLE_PROVIDER_UI = true;
export const APP_NAME = "Elysia";
export const APP_DATA_DIRECTORY = ".elysia";
export const CONNECTIONS_ENABLED = false;
export const NITRO_MOBILE_ENABLED = false;
export const EXTERNAL_USAGE_SOURCES_ENABLED = false;
// Also blocks diagnostic exports and mobile crash dispatch, regardless of saved settings.
export const UPSTREAM_ANALYTICS_ENABLED = false;
export const isEnabledProviderDriver = (driver: string): boolean => driver === "claudeAgent";

export const isConnectionsRpcMethod = (method: string): boolean =>
  method.startsWith("cloud.") ||
  method.startsWith("peerLinks.") ||
  method.startsWith("guestShare.") ||
  method.startsWith("threadHandoff.") ||
  method === "subscribeDiscoveredLocalServers" ||
  method === "subscribeAuthAccess";

export const isConnectionsHttpPath = (path: string): boolean =>
  path === "/.well-known/oauth-protected-resource" ||
  path === "/.well-known/oauth-protected-resource/mcp" ||
  path === "/.well-known/oauth-authorization-server" ||
  path.startsWith("/oauth/mcp/") ||
  path.startsWith("/api/connect/") ||
  path === "/api/guest" ||
  path.startsWith("/api/guest/") ||
  path.startsWith("/api/t3-connect/") ||
  path.startsWith("/api/auth/pairing-") ||
  path === "/api/auth/clients" ||
  path.startsWith("/api/auth/clients/");
