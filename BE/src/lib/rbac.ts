export const ROLES = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'HR_MANAGER', 'HR_OFFICER', 'LINE_MANAGER', 'PAYROLL_PREPARER',
  'FINANCE_CHECKER', 'FINANCE_APPROVER', 'EMPLOYEE', 'AUDITOR'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'admin:users', 'admin:role-assign', 'admin:config:write', 'admin:config:approve', 'config:read', 'audit:read',
  'staff:read', 'staff:write', 'contract:write',
  'payroll:read', 'payroll:prepare', 'payroll:sign-checker', 'payroll:sign-approver', 'payroll:dispatch',
  'payroll:settlement-log', 'payroll:retry-create', 'payroll:release', 'payroll:release-override',
  'report:statutory', 'p9a:read-any',
  'onboarding:template:write', 'onboarding:checklist:manage', 'onboarding:read-any',
  'asset:manage', 'asset:read-all', 'asset:read-team', 'asset:request', 'asset:request-decide', 'offboarding:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ADMIN: Permission[] = ['admin:users', 'admin:role-assign', 'admin:config:write', 'admin:config:approve', 'config:read', 'audit:read', 'staff:read'];
const HR_OFFICER: Permission[] = ['staff:read', 'staff:write', 'contract:write', 'payroll:read', 'payroll:retry-create', 'p9a:read-any', 'report:statutory',
  'config:read', 'onboarding:template:write', 'onboarding:checklist:manage', 'onboarding:read-any',
  'asset:manage', 'asset:read-all', 'asset:request-decide', 'offboarding:manage'];

/**
 * Single source of truth. A role that can prepare payroll never holds anything that moves money or bypasses the
 * settlement gate: no checker/approver signature, no dispatch, no early-release override (segregation of duties).
 * HR_MANAGER prepares runs and releases payslips once finance has settled the run; the override stays with finance.
 */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: ADMIN,
  SYSTEM_ADMIN: ADMIN,
  HR_MANAGER: [...HR_OFFICER, 'payroll:prepare', 'payroll:release'],
  HR_OFFICER,
  LINE_MANAGER: ['onboarding:checklist:manage', 'asset:request', 'asset:read-team'],
  PAYROLL_PREPARER: ['staff:read', 'payroll:read', 'payroll:prepare', 'report:statutory', 'p9a:read-any', 'config:read'],
  FINANCE_CHECKER: ['payroll:read', 'payroll:sign-checker', 'payroll:dispatch', 'payroll:settlement-log', 'payroll:retry-create', 'report:statutory', 'config:read'],
  FINANCE_APPROVER: ['payroll:read', 'payroll:sign-approver', 'payroll:release-override', 'report:statutory', 'p9a:read-any', 'config:read'],
  EMPLOYEE: [],
  AUDITOR: ['audit:read', 'config:read', 'staff:read', 'payroll:read', 'report:statutory', 'p9a:read-any', 'asset:read-all', 'onboarding:read-any'],
};

export const can = (role: string, p: Permission) => (ROLE_PERMISSIONS[role as Role] ?? []).includes(p);
export const permissionsOf = (role: string) => ROLE_PERMISSIONS[role as Role] ?? [];
