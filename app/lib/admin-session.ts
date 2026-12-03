/**
 * Admin session helpers shared by the client-side manager components.
 *
 * The admin pages only check that a token exists; if the token has expired the
 * API returns 401/403. Clearing the stale session and returning to the login
 * page avoids leaving the user on a screen that silently fails to load or save.
 */
export function isUnauthorized(status: number): boolean {
  return status === 401 || status === 403;
}

export function expireAdminSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem("adminToken");
  localStorage.removeItem("adminRole");
  window.location.assign("/admin/login");
}
