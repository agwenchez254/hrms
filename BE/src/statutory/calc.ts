import { pct, sum } from '../lib/money';
import type { PayBreakdown, PayInput, PayeBand, StatutoryConfig } from './types';

/** Graduated tax on monthly taxable pay (cents). */
export function taxOnBands(taxable: number, bands: PayeBand[]): number {
  let tax = 0, lower = 0;
  for (const b of bands) {
    const upper = b.upTo ?? Infinity;
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * b.rate;
    if (taxable <= upper) break;
    lower = upper;
  }
  return Math.round(tax);
}

/** NSSF: rate × pensionable earnings, floored at 0 and capped at the Upper Earnings Limit. Tier I/II split for reporting. */
export function nssf(pensionable: number, c: StatutoryConfig['nssf']) {
  const base = Math.max(0, Math.min(pensionable, c.upperLimit));
  const t1Base = Math.min(base, c.lowerLimit);
  const t2Base = Math.max(0, base - c.lowerLimit);
  const tier1 = pct(t1Base, c.rate), tier2 = pct(t2Base, c.rate);
  return { tier1, tier2, employee: tier1 + tier2, employer: pct(t1Base, c.employerRate) + pct(t2Base, c.employerRate) };
}

export const shif = (gross: number, c: StatutoryConfig['shif']) => (gross <= 0 ? 0 : Math.max(c.minMonthly, pct(gross, c.rate)));
export const ahl = (gross: number, c: StatutoryConfig['ahl']) => ({ employee: pct(Math.max(0, gross), c.employeeRate), employer: pct(Math.max(0, gross), c.employerRate) });

/**
 * Monthly payslip computation. Order (see docs/statutory-spec.md):
 * gross -> NSSF/SHIF/AHL -> allowable deductions -> taxable pay -> PAYE bands -> reliefs -> net.
 * WITHOUT_ALLOWANCES ignores every contract allowance (basic-only) but still honours ad-hoc payroll adjustments.
 */
export function computePay(input: PayInput, cfg: StatutoryConfig): PayBreakdown {
  const warnings: string[] = [];
  const factor = input.prorate ?? 1;
  const scale = (n: number) => Math.round(n * factor);
  const basicFull = scale(input.basic);
  const basic = basicFull - Math.round((basicFull * (input.unpaidDays ?? 0)) / 30);

  const allowances = input.profile === 'WITH_ALLOWANCES' ? input.allowances : [];
  const allowanceLines: PayBreakdown['allowanceLines'] = [];
  let cashAllowances = 0, nonTaxableCash = 0, benefitsInKind = 0, reimbursements = 0, pensionableExtra = 0, perDiemTotal = 0;
  for (const a of allowances) {
    const amt = scale(a.amount);
    if (a.kind === 'CASH') {
      if (a.taxable) cashAllowances += amt; else nonTaxableCash += amt;
      if (a.pensionable) pensionableExtra += amt;
    } else if (a.kind === 'BENEFIT_IN_KIND') benefitsInKind += amt;       // taxable, not paid in cash
    else if (a.kind === 'REIMBURSEMENT') reimbursements += amt;           // non-taxable pass-through
    else if (a.kind === 'PER_DIEM') perDiemTotal += amt;
    allowanceLines.push({ name: a.name, kind: a.kind, amount: amt, taxable: a.kind === 'BENEFIT_IN_KIND' || (a.kind === 'CASH' && a.taxable) });
  }
  // Per-diem up to the exempt ceiling is non-taxable; the excess is taxable cash.
  const perDiemExempt = Math.min(perDiemTotal, cfg.reliefs.perDiemExemptMonthly);
  const perDiemExcess = perDiemTotal - perDiemExempt;
  reimbursements += perDiemExempt;
  cashAllowances += perDiemExcess;

  const extraTaxableEarnings = sum((input.extraEarnings ?? []).filter((e) => e.taxable).map((e) => e.amount));
  const extraNonTaxableEarnings = sum((input.extraEarnings ?? []).filter((e) => !e.taxable).map((e) => e.amount));

  const gross = basic + cashAllowances + benefitsInKind + extraTaxableEarnings;
  const pensionable = basic + pensionableExtra;

  const n = nssf(pensionable, cfg.nssf);
  const shifAmt = shif(gross, cfg.shif);
  const a = ahl(gross, cfg.ahl);
  const mortgageDeduction = Math.min(input.mortgageInterest ?? 0, cfg.reliefs.mortgageInterestMaxMonthly);

  const allowable =
    (cfg.nssfDeductibleFromTax ? n.employee : 0) + (cfg.shif.deductibleFromTax ? shifAmt : 0) +
    (cfg.ahl.deductibleFromTax ? a.employee : 0) + mortgageDeduction;
  const taxable = Math.max(0, gross - allowable);
  const taxCharged = taxOnBands(taxable, cfg.paye.bands);
  const insuranceRelief = Math.min(pct(input.insurancePremium ?? 0, cfg.reliefs.insuranceRate), cfg.reliefs.insuranceMaxMonthly);
  const personalRelief = gross > 0 ? cfg.paye.personalReliefMonthly : 0;
  const paye = Math.max(0, taxCharged - personalRelief - insuranceRelief);

  const otherDeductions = sum((input.otherDeductions ?? []).map((d) => d.amount));
  const net = gross - benefitsInKind + nonTaxableCash + reimbursements + extraNonTaxableEarnings
    - n.employee - shifAmt - a.employee - paye - otherDeductions;
  if (net <= 0) warnings.push('NON_POSITIVE_NET');

  return {
    profile: input.profile, basic, cashAllowances, nonTaxableCash, benefitsInKind, reimbursements,
    extraTaxableEarnings, extraNonTaxableEarnings, gross, pensionable,
    nssfTier1: n.tier1, nssfTier2: n.tier2, nssfEe: n.employee, nssfEr: n.employer,
    shif: shifAmt, ahlEe: a.employee, ahlEr: a.employer, mortgageDeduction,
    taxable, taxCharged, personalRelief, insuranceRelief, paye, otherDeductions,
    nita: cfg.nita.perEmployeeMonthly, net, allowanceLines, warnings,
  };
}
