import { writeFileSync } from 'node:fs';
import { PERMISSIONS, ROLES, ROLE_PERMISSIONS } from '../src/lib/rbac';

// Generates docs/rbac-matrix.md straight from the code so the doc can never drift.
const head = `| Permission | ${ROLES.join(' | ')} |\n|---|${ROLES.map(() => ':-:').join('|')}|`;
const rows = PERMISSIONS.map((p) => `| \`${p}\` | ${ROLES.map((r) => (ROLE_PERMISSIONS[r].includes(p) ? '✔' : '')).join(' | ')} |`);
writeFileSync('../docs/rbac-matrix.md', `# RBAC permission matrix (generated — run \`npm run docs:rbac\` in BE/)\n\nEMPLOYEE has no role permissions; every user may use \`/me/*\` self-service endpoints for their own data.\n\n${head}\n${rows.join('\n')}\n`);
console.log('docs/rbac-matrix.md written');
