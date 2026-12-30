import type { DB } from '../db/connection';
import { all, one, run } from '../db/connection';
import type { StatutoryConfig } from './types';

/**
 * Baseline values — VERIFY against current KRA / SHA / NSSF / AHL circulars before production use.
 * Seeded as effective-dated rows; they are NOT read from code at runtime (only from statutory_config).
 */
export const BASELINE_2026: Record<string, unknown> = {
  PAYE: { bands: [
    { upTo: 2_400_000, rate: 0.10 }, { upTo: 3_233_300, rate: 0.25 }, { upTo: 50_000_000, rate: 0.30 },
    { upTo: 80_000_000, rate: 0.325 }, { upTo: null, rate: 0.35 }], personalReliefMonthly: 240_000 },
  NSSF: { rate: 0.06, employerRate: 0.06, lowerLimit: 900_000, upperLimit: 10_800_000, deductibleFromTax: true },
  SHIF: { rate: 0.0275, minMonthly: 30_000, deductibleFromTax: true },
  AHL: { employeeRate: 0.015, employerRate: 0.015, deductibleFromTax: true },
  RELIEFS: { insuranceRate: 0.15, insuranceMaxMonthly: 500_000, mortgageInterestMaxMonthly: 3_000_000, perDiemExemptMonthly: 200_000 },
  NITA: { perEmployeeMonthly: 5_000 },
  REMITTANCE: { dueDayOfNextMonth: 9 },
};
export const CONFIG_KEYS = Object.keys(BASELINE_2026);

/** Latest ACTIVE version of each key whose effective_from <= date. Returns config + version ids (for the run snapshot). */
export function loadConfigAt(db: DB, date: string): { cfg: StatutoryConfig; versions: Record<string, number> } {
  const v: Record<string, any> = {}, versions: Record<string, number> = {};
  for (const key of CONFIG_KEYS) {
    const row = one<any>(db, `SELECT id,value_json FROM statutory_config WHERE key=? AND status='ACTIVE' AND effective_from<=?
                              ORDER BY effective_from DESC, id DESC LIMIT 1`, key, date);
    if (!row) throw new Error(`No ACTIVE statutory config for ${key} effective on ${date}`);
    v[key] = JSON.parse(row.value_json); versions[key] = row.id;
  }
  const cfg: StatutoryConfig = {
    paye: v.PAYE,
    nssf: { rate: v.NSSF.rate, employerRate: v.NSSF.employerRate, lowerLimit: v.NSSF.lowerLimit, upperLimit: v.NSSF.upperLimit },
    nssfDeductibleFromTax: v.NSSF.deductibleFromTax,
    shif: v.SHIF, ahl: v.AHL, reliefs: v.RELIEFS, nita: v.NITA, remittance: v.REMITTANCE,
  };
  return { cfg, versions };
}

export const listConfig = (db: DB) => all(db, 'SELECT * FROM statutory_config ORDER BY key, effective_from DESC, id DESC');

export function seedBaseline(db: DB, effectiveFrom = '2026-01-01') {
  for (const [key, value] of Object.entries(BASELINE_2026)) {
    if (!one(db, 'SELECT 1 FROM statutory_config WHERE key=? AND effective_from=?', key, effectiveFrom))
      run(db, `INSERT INTO statutory_config(key,effective_from,value_json,status,source_note,reason) VALUES(?,?,?,'ACTIVE',?,?)`,
        key, effectiveFrom, JSON.stringify(value), '2026 baseline - verify vs KRA/SHA/NSSF circulars', 'initial seed');
  }
}
