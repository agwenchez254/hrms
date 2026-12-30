import { toCsv } from '../../lib/csv';
import { toDecimal } from '../../lib/money';

export type BankFormat = 'CSV' | 'FIXED' | 'XML';
export interface BankRow { lineRef: string; staffNo: string; name: string; bank: string; branch: string; account: string; phone: string; amountCents: number }

const pad = (s: string, n: number) => (s ?? '').slice(0, n).padEnd(n, ' ');
const padL = (s: string, n: number) => (s ?? '').slice(-n).padStart(n, '0');
const xml = (s: string) => (s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Deterministic serialisation: same rows => same bytes => same SHA-256. */
export function buildBankFile(format: BankFormat, reference: string, rows: BankRow[]): string {
  const total = rows.reduce((s, r) => s + r.amountCents, 0);
  if (format === 'CSV') {
    return toCsv([['reference', 'line_ref', 'staff_no', 'name', 'bank', 'branch', 'account', 'phone', 'amount_kes', 'narration'],
      ...rows.map((r) => [reference, r.lineRef, r.staffNo, r.name, r.bank, r.branch, r.account, r.phone, toDecimal(r.amountCents), `SALARY ${reference}`]),
      ['TOTAL', String(rows.length), '', '', '', '', '', '', toDecimal(total), '']]);
  }
  if (format === 'FIXED') {
    const head = `H${pad(reference, 20)}${padL(String(rows.length), 6)}${padL(String(total), 15)}`;
    const body = rows.map((r) => `D${pad(r.lineRef, 16)}${pad(r.name, 30)}${pad(r.bank, 12)}${pad(r.branch, 12)}${pad(r.account || r.phone, 20)}${padL(String(r.amountCents), 15)}`);
    return [head, ...body].join('\n') + '\n';
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<PaymentBatch reference="${xml(reference)}" count="${rows.length}" total="${toDecimal(total)}" currency="KES">\n` +
    rows.map((r) => `  <Payment ref="${xml(r.lineRef)}"><Staff>${xml(r.staffNo)}</Staff><Name>${xml(r.name)}</Name><Bank>${xml(r.bank)}</Bank><Branch>${xml(r.branch)}</Branch><Account>${xml(r.account)}</Account><Phone>${xml(r.phone)}</Phone><Amount>${toDecimal(r.amountCents)}</Amount></Payment>`).join('\n') +
    '\n</PaymentBatch>\n';
}
