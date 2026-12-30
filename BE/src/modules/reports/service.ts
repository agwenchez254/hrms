import PDFDocument from 'pdfkit';
import type { DB } from '../../db/connection';
import { all, one } from '../../db/connection';
import { toCsv } from '../../lib/csv';
import { notFound } from '../../lib/errors';
import { toDecimal } from '../../lib/money';

const d = toDecimal;

/** Monthly PAYE schedule (iTax P10-style rows) + employer remittance summary for one run. */
export function payeSchedule(db: DB, runId: number) {
  const r = one<any>(db, 'SELECT * FROM payroll_runs WHERE id=?', runId);
  if (!r) throw notFound('Payroll run');
  const cfg = r.config_json ? JSON.parse(r.config_json).cfg : null;
  const rows = all<any>(db, `SELECT l.*, e.full_name, e.staff_no, e.kra_pin, e.nssf_no, e.shif_no FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE run_id=? ORDER BY e.staff_no`, runId)
    .map((l) => ({ ...l, b: JSON.parse(l.breakdown_json) }));
  const t = (f: (x: any) => number) => rows.reduce((s, x) => s + f(x), 0);
  const [y, m] = r.period.split('-').map(Number);
  const due = new Date(Date.UTC(y, m, cfg?.remittance?.dueDayOfNextMonth ?? 9)).toISOString().slice(0, 10);
  const remittance = {
    period: r.period, dueDate: due, employees: rows.length,
    paye: t((x) => x.b.paye), nssfEmployee: t((x) => x.b.nssfEe), nssfEmployer: t((x) => x.b.nssfEr),
    shif: t((x) => x.b.shif), ahlEmployee: t((x) => x.b.ahlEe), ahlEmployer: t((x) => x.b.ahlEr), nita: t((x) => x.b.nita),
  };
  return { run: { id: r.id, period: r.period, status: r.status }, rows, remittance };
}

export function payeScheduleCsv(db: DB, runId: number) {
  const { rows } = payeSchedule(db, runId);
  return toCsv([['staff_no', 'name', 'kra_pin', 'gross', 'nssf', 'shif', 'ahl', 'taxable_pay', 'tax_charged', 'personal_relief', 'insurance_relief', 'paye'],
    ...rows.map((x) => [x.staff_no, x.full_name, x.kra_pin, d(x.b.gross), d(x.b.nssfEe), d(x.b.shif), d(x.b.ahlEe), d(x.b.taxable), d(x.b.taxCharged), d(x.b.personalRelief), d(x.b.insuranceRelief), d(x.b.paye)])]);
}

export function remittanceCsv(db: DB, runId: number) {
  const { remittance: r } = payeSchedule(db, runId);
  return toCsv([['levy', 'employee_share', 'employer_share', 'total', 'due_date'],
    ['PAYE (KRA)', d(r.paye), '0.00', d(r.paye), r.dueDate],
    ['NSSF', d(r.nssfEmployee), d(r.nssfEmployer), d(r.nssfEmployee + r.nssfEmployer), r.dueDate],
    ['SHIF (SHA)', d(r.shif), '0.00', d(r.shif), r.dueDate],
    ['Affordable Housing Levy', d(r.ahlEmployee), d(r.ahlEmployer), d(r.ahlEmployee + r.ahlEmployer), r.dueDate],
    ['NITA', '0.00', d(r.nita), d(r.nita), r.dueDate]]);
}

const APPROVED = `('SENT_TO_BANK_AWAITING_DISBURSEMENT','PARTIALLY_SETTLED','SETTLED','RELEASED')`;

/** Annual/YTD P9A card. `releasedOnly` restricts to what an employee is allowed to see. */
export function p9a(db: DB, employeeId: number, year: number, releasedOnly: boolean) {
  const emp = one<any>(db, 'SELECT * FROM employees WHERE id=?', employeeId);
  if (!emp) throw notFound('Employee');
  const lines = all<any>(db, `SELECT l.*, r.period FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id
      WHERE l.employee_id=? AND r.period LIKE ? AND ${releasedOnly ? `(r.status='RELEASED' OR l.release_override=1)` : `r.status IN ${APPROVED}`} ORDER BY r.period`, employeeId, `${year}-%`);
  const months = lines.map((l) => {
    const b = JSON.parse(l.breakdown_json);
    const allowable = b.nssfEe + b.shif + b.ahlEe + b.mortgageDeduction;
    return { period: l.period, basic: b.basic, benefitsNonCash: b.benefitsInKind, quarters: 0, cashAllowances: b.cashAllowances + b.extraTaxableEarnings, gross: b.gross,
      definedContribution: b.nssfEe, shif: b.shif, ahl: b.ahlEe, ownerOccupiedInterest: b.mortgageDeduction, allowableDeductions: allowable,
      taxablePay: b.taxable, taxCharged: b.taxCharged, personalRelief: b.personalRelief, insuranceRelief: b.insuranceRelief, paye: b.paye };
  });
  const keys = ['basic', 'benefitsNonCash', 'quarters', 'cashAllowances', 'gross', 'definedContribution', 'shif', 'ahl', 'ownerOccupiedInterest', 'allowableDeductions', 'taxablePay', 'taxCharged', 'personalRelief', 'insuranceRelief', 'paye'] as const;
  const totals = Object.fromEntries(keys.map((k) => [k, months.reduce((s, m) => s + (m as any)[k], 0)]));
  return { employee: { id: emp.id, name: emp.full_name, staffNo: emp.staff_no, kraPin: emp.kra_pin }, year, months, totals,
    note: 'Layout approximates the KRA P9A card; reconcile column mapping with the current KRA template before filing.' };
}

const COLS: [string, string][] = [['period', 'Month'], ['basic', 'Basic'], ['benefitsNonCash', 'Benefits'], ['cashAllowances', 'Allowances'], ['gross', 'Gross'],
  ['definedContribution', 'NSSF'], ['shif', 'SHIF'], ['ahl', 'AHL'], ['ownerOccupiedInterest', 'Mortgage int.'], ['taxablePay', 'Taxable'],
  ['taxCharged', 'Tax charged'], ['personalRelief', 'Pers. relief'], ['insuranceRelief', 'Ins. relief'], ['paye', 'PAYE']];

export function p9aCsv(card: ReturnType<typeof p9a>) {
  const fmt = (k: string, v: any) => (k === 'period' ? v : d(v));
  return toCsv([['P9A', card.year, card.employee.name, card.employee.kraPin], COLS.map((c) => c[1]),
    ...card.months.map((m) => COLS.map(([k]) => fmt(k, (m as any)[k]))),
    ['TOTAL', ...COLS.slice(1).map(([k]) => d((card.totals as any)[k]))]]);
}

export function p9aPdf(card: ReturnType<typeof p9a>): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks)));
    doc.fontSize(14).text('KENYA REVENUE AUTHORITY - TAX DEDUCTION CARD (P9A)', { align: 'center' });
    doc.fontSize(9).text(`Employee: ${card.employee.name}   Staff No: ${card.employee.staffNo}   KRA PIN: ${card.employee.kraPin ?? '-'}   Year: ${card.year}`, { align: 'center' }).moveDown();
    const w = (doc.page.width - 60) / COLS.length;
    const row = (cells: string[], bold = false) => {
      const y = doc.y; doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
      cells.forEach((c, i) => doc.text(c, 30 + i * w, y, { width: w - 3, align: i ? 'right' : 'left' }));
      doc.y = y + 14;
    };
    row(COLS.map((c) => c[1]), true);
    for (const m of card.months) row(COLS.map(([k]) => (k === 'period' ? (m as any)[k] : d((m as any)[k]))));
    row(['TOTAL', ...COLS.slice(1).map(([k]) => d((card.totals as any)[k]))], true);
    doc.moveDown().font('Helvetica').fontSize(7).text(card.note);
    doc.end();
  });
}
