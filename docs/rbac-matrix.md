# RBAC permission matrix (generated — run `npm run docs:rbac` in BE/)

EMPLOYEE has no role permissions; every user may use `/me/*` self-service endpoints for their own data.

| Permission | SUPER_ADMIN | SYSTEM_ADMIN | HR_MANAGER | HR_OFFICER | LINE_MANAGER | PAYROLL_PREPARER | FINANCE_CHECKER | FINANCE_APPROVER | EMPLOYEE | AUDITOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `admin:users` | ✔ | ✔ |  |  |  |  |  |  |  |  |
| `admin:role-assign` | ✔ | ✔ |  |  |  |  |  |  |  |  |
| `admin:config:write` | ✔ | ✔ |  |  |  |  |  |  |  |  |
| `admin:config:approve` | ✔ | ✔ |  |  |  |  |  |  |  |  |
| `config:read` | ✔ | ✔ | ✔ | ✔ |  | ✔ | ✔ | ✔ |  | ✔ |
| `audit:read` | ✔ | ✔ |  |  |  |  |  |  |  | ✔ |
| `staff:read` | ✔ | ✔ | ✔ | ✔ |  | ✔ |  |  |  | ✔ |
| `staff:write` |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `contract:write` |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `payroll:read` |  |  | ✔ | ✔ |  | ✔ | ✔ | ✔ |  | ✔ |
| `payroll:prepare` |  |  | ✔ |  |  | ✔ |  |  |  |  |
| `payroll:sign-checker` |  |  |  |  |  |  | ✔ |  |  |  |
| `payroll:sign-approver` |  |  |  |  |  |  |  | ✔ |  |  |
| `payroll:dispatch` |  |  |  |  |  |  | ✔ |  |  |  |
| `payroll:settlement-log` |  |  |  |  |  |  | ✔ |  |  |  |
| `payroll:retry-create` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  |
| `payroll:release` |  |  | ✔ |  |  |  |  |  |  |  |
| `payroll:release-override` |  |  |  |  |  |  |  | ✔ |  |  |
| `report:statutory` |  |  | ✔ | ✔ |  | ✔ | ✔ | ✔ |  | ✔ |
| `p9a:read-any` |  |  | ✔ | ✔ |  | ✔ |  | ✔ |  | ✔ |
| `onboarding:template:write` |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `onboarding:checklist:manage` |  |  | ✔ | ✔ | ✔ |  |  |  |  |  |
| `onboarding:read-any` |  |  | ✔ | ✔ |  |  |  |  |  | ✔ |
| `asset:manage` |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `asset:read-all` |  |  | ✔ | ✔ |  |  |  |  |  | ✔ |
| `asset:read-team` |  |  |  |  | ✔ |  |  |  |  |  |
| `asset:request` |  |  |  |  | ✔ |  |  |  |  |  |
| `asset:request-decide` |  |  | ✔ | ✔ |  |  |  |  |  |  |
| `offboarding:manage` |  |  | ✔ | ✔ |  |  |  |  |  |  |
