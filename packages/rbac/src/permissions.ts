export type Role = 'owner' | 'admin' | 'editor' | 'viewer' | 'billing';

/**
 * Permission matrix — maps each permission to the roles that may exercise it.
 * CRITICAL: This is the single source of truth for access control.
 */
export const PERMISSIONS = {
  'project:create': ['owner', 'admin'],
  'project:delete': ['owner'],
  'project:read': ['owner', 'admin', 'editor', 'viewer'],
  'analytics:read': ['owner', 'admin', 'editor', 'viewer'],
  'analytics:export': ['owner', 'admin', 'editor'],
  'api_key:manage': ['owner', 'admin'],
  'billing:manage': ['owner', 'billing'],
  'member:invite': ['owner', 'admin'],
  'member:remove': ['owner'],
  'alert:manage': ['owner', 'admin', 'editor'],
  'settings:manage': ['owner', 'admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export class ForbiddenError extends Error {
  readonly code = 'FORBIDDEN';
  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export interface RequestWithUser {
  user?: {
    role: Role;
    userId: string;
    organizationId: string;
  };
}

/**
 * Checks whether the given role has the specified permission.
 * Pure function — no side effects.
 */
export function hasPermission(role: Role, permission: Permission): boolean {
  const allowed = PERMISSIONS[permission] as readonly string[];
  return allowed.includes(role);
}

/**
 * Middleware factory — returns a function that throws ForbiddenError
 * if the request's user role is not authorized for the given permission.
 *
 * Usage: `requirePermission('project:delete')(req)`
 */
export function requirePermission(permission: Permission) {
  return async (req: RequestWithUser): Promise<void> => {
    const userRole = req.user?.role;
    if (!userRole || !hasPermission(userRole, permission)) {
      throw new ForbiddenError(`Permission denied: ${permission}`);
    }
  };
}
