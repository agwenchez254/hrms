import bcrypt from 'bcryptjs';
import { existsSync, rmSync } from 'node:fs';
import { config } from '../config';
import { one, run, type DB, openDb } from './connection';
import { seedBaseline } from '../statutory/config';
import { audit, SYSTEM_CTX } from '../lib/audit';

export const DEMO_PASSWORD = 'Passw0rd!';
const K = (n: number) => n * 100; // KES -> cents

/** Idempotent-ish demo seed for an empty DB (used by `npm run seed` and the integration tests). */
export function seedDemo(db: DB) {
  seedBaseline(db, '2026-01-01');
  const hash = bcrypt.hashSync(DEMO_PASSWORD, process.env.VITEST ? 4 : 10);
  const user = (email: string, name: string, role: string) => run(db, 'INSERT INTO users(email,password_hash,full_name,role) VALUES(?,?,?,?)', email, hash, name, role).id;

  const u = {
    superadmin: user('superadmin@demo.ke', 'Sam Super', 'SUPER_ADMIN'),
    sysadmin: user('sysadmin@demo.ke', 'Sia System', 'SYSTEM_ADMIN'),
    hrm: user('hrm@demo.ke', 'Grace Wanjiru', 'HR_MANAGER'),
    hro: user('hro@demo.ke', 'Hassan Omar', 'HR_OFFICER'),
    lm: user('linemanager@demo.ke', 'Daniel Otieno', 'LINE_MANAGER'),
    prep: user('preparer@demo.ke', 'Peter Kamau', 'PAYROLL_PREPARER'),
    chk: user('checker@demo.ke', 'Faith Chebet', 'FINANCE_CHECKER'),
    apr: user('approver@demo.ke', 'Felix Mwangi', 'FINANCE_APPROVER'),
    aud: user('auditor@demo.ke', 'Amina Auditor', 'AUDITOR'),
    alice: user('alice@demo.ke', 'Alice Njeri', 'EMPLOYEE'),
    brian: user('brian@demo.ke', 'Brian Kiptoo', 'EMPLOYEE'),
  };

  const emp = (no: string, name: string, userId: number | null, dept: string, title: string, mgr: number | null, start: string, bank: string, acct: string, status = 'ACTIVE') =>
    run(db, `INSERT INTO employees(user_id,staff_no,full_name,national_id,kra_pin,nssf_no,shif_no,email,phone,department,job_title,manager_id,start_date,status,bank_name,bank_branch,account_no,mpesa_phone)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, userId, no, name, `3${no.slice(-3)}00000`, `A00${no.slice(-3)}000Z`, `NSSF${no.slice(-3)}`, `SHA${no.slice(-3)}`,
      `${name.split(' ')[0].toLowerCase()}@demo.ke`, `07000000${no.slice(-2)}`, dept, title, mgr, start, status, bank, 'Nairobi CBD', acct, `07000000${no.slice(-2)}`).id;

  const e = {
    hrm: emp('E001', 'Grace Wanjiru', u.hrm, 'HR', 'HR Manager', null, '2022-01-10', 'KCB', '1100000001'),
    lm: emp('E002', 'Daniel Otieno', u.lm, 'Engineering', 'Engineering Manager', null, '2022-03-01', 'Equity', '1100000002'),
    alice: emp('E003', 'Alice Njeri', u.alice, 'Engineering', 'Software Engineer', null, '2026-12-01', 'KCB', '1100000003'),
    brian: emp('E004', 'Brian Kiptoo', u.brian, 'Engineering', 'QA Analyst', null, '2025-06-01', 'Co-op', '1100000004'),
    cynthia: emp('E005', 'Cynthia Achieng', null, 'Engineering', 'Support Associate', null, '2025-09-15', 'NCBA', '1100000005'),
    david: emp('E006', 'David Mutiso', null, 'Engineering', 'Developer', null, '2024-02-01', 'Equity', '1100000006'),
    prep: emp('E007', 'Peter Kamau', u.prep, 'Finance', 'Payroll Officer', null, '2023-05-01', 'KCB', '1100000007'),
  };
  for (const k of ['alice', 'brian', 'cynthia', 'david'] as const) run(db, 'UPDATE employees SET manager_id=? WHERE id=?', e.lm, (e as any)[k]);

  const contract = (empId: number, basic: number, profile: string, allowances: [string, string, number, number, number][], ins = 0, mortgage = 0) => {
    const cid = run(db, 'INSERT INTO contracts(employee_id,effective_from,basic_cents,pay_profile,insurance_premium_cents,mortgage_interest_cents,created_by) VALUES(?,?,?,?,?,?,?)',
      empId, '2026-01-01', K(basic), profile, K(ins), K(mortgage), u.hrm).id;
    for (const [n, kind, amt, taxable, pens] of allowances) run(db, 'INSERT INTO contract_allowances(contract_id,name,kind,amount_cents,taxable,pensionable) VALUES(?,?,?,?,?,?)', cid, n, kind, K(amt), taxable, pens);
  };
  contract(e.hrm, 250_000, 'WITH_ALLOWANCES', [['House allowance', 'CASH', 40_000, 1, 0], ['Company car', 'BENEFIT_IN_KIND', 20_000, 1, 0]], 20_000, 10_000);
  contract(e.lm, 180_000, 'WITH_ALLOWANCES', [['House allowance', 'CASH', 30_000, 1, 0], ['Airtime reimbursement', 'REIMBURSEMENT', 3_000, 0, 0]], 12_000);
  contract(e.alice, 85_000, 'WITH_ALLOWANCES', [['House allowance', 'CASH', 15_000, 1, 1], ['Transport', 'CASH', 5_000, 0, 0]]);
  contract(e.brian, 60_000, 'WITHOUT_ALLOWANCES', [['House allowance', 'CASH', 10_000, 1, 0]]); // basic-only profile: allowance on file is ignored
  contract(e.cynthia, 45_000, 'WITH_ALLOWANCES', [['Lunch', 'CASH', 5_000, 1, 0]]);
  contract(e.david, 120_000, 'WITHOUT_ALLOWANCES', []);
  contract(e.prep, 90_000, 'WITH_ALLOWANCES', [['Per diem', 'PER_DIEM', 4_000, 1, 0]]);

  // Onboarding template + a live checklist for Alice created by her line manager
  const t = run(db, 'INSERT INTO onboarding_templates(name,created_by) VALUES(?,?)', 'Engineering new joiner', u.hrm).id;
  [['Sign employment contract', 'HR', 0], ['Laptop & access card issued', 'HR', 1], ['Team introductions', 'MANAGER', 1], ['Set 30/60/90 day goals', 'MANAGER', 7], ['Complete security training', 'EMPLOYEE', 14]]
    .forEach(([title, who, off], i) => run(db, 'INSERT INTO onboarding_template_items(template_id,title,default_assignee,due_offset_days,sort) VALUES(?,?,?,?,?)', t, title, who, off, i));
  const cl = run(db, 'INSERT INTO onboarding_checklists(employee_id,template_id,created_by) VALUES(?,?,?)', e.alice, t, u.lm).id;
  [['Sign employment contract', u.hro, '2026-12-01'], ['Laptop & access card issued', u.hro, '2026-12-02'], ['Team introductions', u.lm, '2026-12-02'], ['Set 30/60/90 day goals', u.lm, '2026-12-08'], ['Complete security training', u.alice, '2026-12-15']]
    .forEach(([title, assignee, due], i) => run(db, 'INSERT INTO onboarding_items(checklist_id,title,assignee_user_id,due_date,sort) VALUES(?,?,?,?,?)', cl, title, assignee, due, i));

  // Assets
  const asset = (tag: string, serial: string, type: string, model: string, value: number) => run(db, 'INSERT INTO assets(tag,serial_no,type,make_model,value_cents) VALUES(?,?,?,?,?)', tag, serial, type, model, K(value)).id;
  const a = { l1: asset('AST-0001', 'C02XK1', 'LAPTOP', 'MacBook Pro 14"', 280_000), l2: asset('AST-0002', 'C02XK2', 'LAPTOP', 'Dell XPS 13', 180_000), m1: asset('AST-0003', 'MON-8841', 'MONITOR', 'Dell U2723QE', 70_000),
    p1: asset('AST-0004', 'IMEI-3501', 'PHONE', 'Samsung A55', 45_000), c1: asset('AST-0005', 'CARD-7712', 'ACCESS_CARD', 'HID Prox', 1_500), v1: asset('AST-0006', 'KDA 123X', 'VEHICLE', 'Toyota Hilux', 5_200_000) };
  const assign = (asset: number, emp: number, accepted: boolean) => {
    run(db, 'INSERT INTO asset_assignments(asset_id,employee_id,assigned_by,condition_out,handover_status,accepted_at) VALUES(?,?,?,?,?,?)', asset, emp, u.hrm, 'NEW', accepted ? 'ACCEPTED' : 'PENDING_ACCEPTANCE', accepted ? '2026-12-02' : null);
    run(db, `UPDATE assets SET status='ASSIGNED' WHERE id=?`, asset);
  };
  assign(a.l1, e.alice, false); assign(a.m1, e.alice, true); assign(a.l2, e.david, true);
  // David is leaving: final pay is held until his laptop is returned.
  run(db, `UPDATE employees SET status='OFFBOARDING', end_date='2026-12-20', final_pay_cleared=0 WHERE id=?`, e.david);

  audit(db, SYSTEM_CTX, { action: 'DEMO_SEEDED', entityType: 'system', entityId: 'seed' });
  return { users: u, employees: e, assets: a };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('db/seed.ts')) {
  for (const f of [config.dbPath, config.dbPath + '-wal', config.dbPath + '-shm']) if (existsSync(f)) rmSync(f);
  const db = openDb(config.dbPath);
  seedDemo(db);
  console.log(`Seeded ${config.dbPath}. Login with any *@demo.ke user, password "${DEMO_PASSWORD}"`);
  console.log(one<any>(db, 'SELECT COUNT(*) n FROM employees').n, 'employees');
}
