// All amounts in cents. Rates are decimals (0.0275 = 2.75%).
export interface PayeBand { upTo: number | null; rate: number } // upTo = cumulative monthly upper bound; null = no limit
export interface StatutoryConfig {
  paye: { bands: PayeBand[]; personalReliefMonthly: number };
  nssf: { rate: number; employerRate: number; lowerLimit: number; upperLimit: number };
  shif: { rate: number; minMonthly: number; deductibleFromTax: boolean };
  ahl: { employeeRate: number; employerRate: number; deductibleFromTax: boolean };
  reliefs: {
    insuranceRate: number; insuranceMaxMonthly: number;       // insurance relief: 15% of premium, capped
    mortgageInterestMaxMonthly: number;                       // deduction from taxable pay
    perDiemExemptMonthly: number;                             // non-taxable per-diem ceiling
  };
  nssfDeductibleFromTax: boolean;
  nita: { perEmployeeMonthly: number };
  remittance: { dueDayOfNextMonth: number };
}

export type AllowanceKind = 'CASH' | 'BENEFIT_IN_KIND' | 'REIMBURSEMENT' | 'PER_DIEM';
export interface AllowanceInput { name: string; kind: AllowanceKind; amount: number; taxable: boolean; pensionable: boolean }
export interface PayInput {
  profile: 'WITH_ALLOWANCES' | 'WITHOUT_ALLOWANCES';
  basic: number;
  allowances: AllowanceInput[];
  prorate?: number;                    // 0..1 for joiners/leavers
  unpaidDays?: number;                 // attendance: basic reduced by basic/30 per day
  extraEarnings?: { name: string; amount: number; taxable: boolean }[];
  otherDeductions?: { name: string; amount: number }[];
  insurancePremium?: number;
  mortgageInterest?: number;
}

export interface PayBreakdown {
  profile: string; basic: number; cashAllowances: number; nonTaxableCash: number; benefitsInKind: number; reimbursements: number;
  extraTaxableEarnings: number; extraNonTaxableEarnings: number;
  gross: number; pensionable: number;
  nssfTier1: number; nssfTier2: number; nssfEe: number; nssfEr: number;
  shif: number; ahlEe: number; ahlEr: number; mortgageDeduction: number;
  taxable: number; taxCharged: number; personalRelief: number; insuranceRelief: number; paye: number;
  otherDeductions: number; nita: number; net: number;
  allowanceLines: { name: string; kind: string; amount: number; taxable: boolean }[];
  warnings: string[];
}
