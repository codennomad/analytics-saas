import { describe, it, expect } from 'vitest';
import { requirePermission, ForbiddenError } from '@analytics/rbac';
import type { Role, Permission, RequestWithUser } from '@analytics/rbac';

function buildMockRequest(opts: { role: string }): RequestWithUser {
  return {
    user: {
      role: opts.role as Role,
      userId: 'user-test',
      organizationId: 'org-test',
    },
  };
}

describe('RBAC - requirePermission', () => {
  const cases: Array<{ role: string; perm: string; allowed: boolean }> = [
    { role: 'owner',   perm: 'project:delete',  allowed: true  },
    { role: 'admin',   perm: 'project:delete',  allowed: false },
    { role: 'editor',  perm: 'analytics:read',  allowed: true  },
    { role: 'viewer',  perm: 'api_key:manage',  allowed: false },
    { role: 'billing', perm: 'billing:manage',  allowed: true  },
    { role: 'viewer',  perm: 'billing:manage',  allowed: false },
  ];

  it.each(cases)('role=$role perm=$perm → allowed=$allowed', async ({ role, perm, allowed }) => {
    const req = buildMockRequest({ role });
    if (allowed) {
      await expect(requirePermission(perm as Permission)(req)).resolves.not.toThrow();
    } else {
      await expect(requirePermission(perm as Permission)(req)).rejects.toThrow(ForbiddenError);
    }
  });
});
