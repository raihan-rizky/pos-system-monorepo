// ============================================================
// RBAC Permission Map - compatibility facade
// ============================================================

import {
  ALL_ROLES,
  EDITABLE_ROLES,
  buildDefaultRolePermissions,
  canRoleAccessPage,
  isValidRole,
} from "@/features/rbac/helpers/rbac-core";
import type { ResourceAction, Role } from "@/features/rbac/helpers/rbac-core";

export type { Role };
export type Action = ResourceAction;

const DEFAULT_PERMISSIONS = buildDefaultRolePermissions();



/**
 * Check if a role can access a given page path.
 * Runtime settings are loaded separately for server/client contexts.
 */
export function canAccessPage(role: Role, path: string): boolean {
  return canRoleAccessPage(role, path, DEFAULT_PERMISSIONS);
}


/**
 * Default landing page per role - used for redirects after login
 * or when a user tries to access a page they don't have access to.
 */
export const DEFAULT_PAGE: Record<Role, string> = {
  OWNER: "/dashboard",
  ADMIN: "/dashboard",
  CASHIER: "/pos",
  SALES: "/pos",
  INVENTORY: "/inventory",
};

export { ALL_ROLES, EDITABLE_ROLES, isValidRole };
