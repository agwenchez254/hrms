import { beforeAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection';
import { computePay, nssf, shif, taxOnBands } from '../src/statutory/calc';
import { loadConfigAt, seedBaseline } from '../src/statutory/config';
import type { StatutoryConfig } from '../src/statutory/types';

const K = (n: number) => Math.round(n * 100);
let cfg: StatutoryConfig;
beforeAll(() => { const db = openDb(':memory:'); seedBaseline(db, '2026-01-01'); cfg = loadConfigAt(db, '2026-06-30').cfg; });

describe('PAYE bands', () => {
  it('is zero at zero', () => expect(taxOnBands(0, cfg.paye.bands)).toBe(0));
  it('10% band', () => expect(taxOnBands(K(24_000), cfg.paye.bands)).toBe(K(2_400)));
  it('crosses into 25% band', () => expect(taxOnBands(K(32_333), cfg.paye.bands)).toBe(K(2_400) + K(8_333) * 0.25));
  it('30% band', () => expect(taxOnBands(K(89_750), cfg.paye.bands)).toBe(2_170_835));
  it('top band (35% above 800k)', () => expect(taxOnBands(K(1_000_000), cfg.paye.bands)).toBe(31_228_335));
});

describe('NSSF', () => {
  it('6% below the lower limit', () => expect(nssf(K(5_000), cfg.nssf).employee).toBe(K(300)));
  it('tier I only at LEL (9,000)', () => { const n = nssf(K(9_000), cfg.nssf); expect([n.tier1, n.tier2]).toEqual([K(540), 0]); });
  it('tier I + II between limits', () => { const n = nssf(K(20_000), cfg.nssf); expect([n.tier1, n.tier2, n.employee]).toEqual([K(540), K(660), K(1_200)]); });
  it('caps at upper limit: max 6,480', () => { const n = nssf(K(500_000), cfg.nssf); expect(n.employee).toBe(K(6_480)); expect(n.employer).toBe(K(6_480)); });
  it('zero for zero pensionable pay', () => expect(nssf(0, cfg.nssf).employee).toBe(0));
});

describe('SHIF', () => {
  it('applies the 300 minimum floor', () => expect(shif(K(5_000), cfg.shif)).toBe(K(300)));
  it('2.75% above floor', () => expect(shif(K(100_000), cfg.shif)).toBe(K(2_750)));
  it('has no cap', () => expect(shif(K(1_000_000), cfg.shif)).toBe(K(27_500)));
  it('zero when unpaid', () => expect(shif(0, cfg.shif)).toBe(0));
});

describe('computePay', () => {
  const base = { profile: 'WITHOUT_ALLOWANCES' as const, basic: K(100_000), allowances: [] };
  it('basic only: full worked example', () => {
    const b = computePay(base, cfg);
    expect(b).toMatchObject({ gross: K(100_000), nssfEe: K(6_000), shif: K(2_750), ahlEe: K(1_500), taxable: K(89_750), taxCharged: 2_170_835, paye: 1_930_835 });
    expect(b.net).toBe(K(100_000) - K(6_000) - K(2_750) - K(1_500) - 1_930_835);
    expect(b.ahlEr).toBe(K(1_500)); expect(b.nssfEr).toBe(K(6_000));
  });
  it('PAYE never negative: personal relief exceeds tax', () => expect(computePay({ ...base, basic: K(20_000) }, cfg).paye).toBe(0));
  it('WITHOUT_ALLOWANCES ignores contract allowances; WITH includes them', () => {
    const allowances = [{ name: 'House', kind: 'CASH' as const, amount: K(20_000), taxable: true, pensionable: false }];
    expect(computePay({ ...base, allowances }, cfg).gross).toBe(K(100_000));
    expect(computePay({ ...base, profile: 'WITH_ALLOWANCES', allowances }, cfg).gross).toBe(K(120_000));
  });
  it('benefit-in-kind is taxed but not paid in cash; reimbursements are untaxed pass-through', () => {
    const p = { ...base, profile: 'WITH_ALLOWANCES' as const, allowances: [
      { name: 'Car', kind: 'BENEFIT_IN_KIND' as const, amount: K(10_000), taxable: true, pensionable: false },
      { name: 'Airtime', kind: 'REIMBURSEMENT' as const, amount: K(3_000), taxable: false, pensionable: false }] };
    const b = computePay(p, cfg), plain = computePay(base, cfg);
    expect(b.gross).toBe(K(110_000));
    expect(b.reimbursements).toBe(K(3_000));
    expect(b.shif).toBe(K(3_025));
    expect(b.net).toBe(b.gross - K(10_000) + K(3_000) - b.nssfEe - b.shif - b.ahlEe - b.paye);
    expect(b.paye).toBeGreaterThan(plain.paye);
  });
  it('per-diem above the exempt ceiling becomes taxable', () => {
    const b = computePay({ ...base, profile: 'WITH_ALLOWANCES', allowances: [{ name: 'PD', kind: 'PER_DIEM', amount: K(5_000), taxable: true, pensionable: false }] }, cfg);
    expect(b.reimbursements).toBe(K(2_000)); expect(b.gross).toBe(K(103_000));
  });
  it('insurance relief is 15% of premium, capped at 5,000', () => {
    const lo = computePay({ ...base, insurancePremium: K(10_000) }, cfg), hi = computePay({ ...base, insurancePremium: K(100_000) }, cfg);
    expect(lo.insuranceRelief).toBe(K(1_500)); expect(hi.insuranceRelief).toBe(K(5_000));
    expect(hi.paye).toBe(1_930_835 - K(5_000));
  });
  it('mortgage interest deduction is capped before taxing', () => {
    const b = computePay({ ...base, mortgageInterest: K(80_000) }, cfg);
    expect(b.mortgageDeduction).toBe(K(30_000)); expect(b.taxable).toBe(K(89_750) - K(30_000));
  });
  it('unpaid days and proration reduce basic', () => {
    expect(computePay({ ...base, unpaidDays: 3 }, cfg).basic).toBe(K(90_000));
    expect(computePay({ ...base, prorate: 0.5 }, cfg).basic).toBe(K(50_000));
  });
  it('flags non-positive net', () => {
    expect(computePay({ ...base, basic: K(10_000), otherDeductions: [{ name: 'loan', amount: K(50_000) }] }, cfg).warnings).toContain('NON_POSITIVE_NET');
  });
});

describe('effective dating', () => {
  it('picks the latest ACTIVE version on/before the date and ignores PENDING', () => {
    const db = openDb(':memory:'); seedBaseline(db, '2026-01-01');
    db.prepare(`INSERT INTO statutory_config(key,effective_from,value_json,status) VALUES('SHIF','2026-07-01',?,'ACTIVE')`).run(JSON.stringify({ rate: 0.03, minMonthly: 30000, deductibleFromTax: true }));
    db.prepare(`INSERT INTO statutory_config(key,effective_from,value_json,status) VALUES('SHIF','2026-09-01',?,'PENDING')`).run(JSON.stringify({ rate: 0.09, minMonthly: 1, deductibleFromTax: true }));
    expect(loadConfigAt(db, '2026-06-30').cfg.shif.rate).toBe(0.0275);
    expect(loadConfigAt(db, '2026-10-31').cfg.shif.rate).toBe(0.03);
  });
});
