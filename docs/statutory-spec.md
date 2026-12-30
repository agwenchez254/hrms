# Kenya statutory calculation specification

All values below live in the effective-dated, versioned `statutory_config` table (keys `PAYE, NSSF, SHIF, AHL, RELIEFS, NITA, REMITTANCE`). A run reads the versions effective at **period end**, and stores them in `payroll_runs.config_json` (snapshot). Changes are *proposed* by one admin and *approved* by another, and take effect only from their `effective_from`.

> The 2026 baseline seeded by `seedBaseline()` **must be verified against current KRA / SHA / NSSF / AHL circulars before production use.** Nothing is hard-coded in calculation code.

| Item | Baseline (monthly, KES) |
|---|---|
| PAYE bands | 10% to 24,000 · 25% to 32,333 · 30% to 500,000 · 32.5% to 800,000 · 35% above |
| Personal relief | 2,400 |
| NSSF | 6% employee + 6% employer on pensionable pay; LEL 9,000 (Tier I), UEL 108,000 → max 6,480 each |
| SHIF | 2.75% of gross, minimum 300, no cap; deductible from taxable pay |
| AHL | 1.5% employee + 1.5% employer on gross; deductible |
| Insurance relief | 15% of premiums, max 5,000 |
| Mortgage interest | deduction from taxable pay, max 30,000 |
| Per-diem | non-taxable up to 2,000/month (config); excess taxable |
| NITA | 50 per employee (employer) |
| Remittance due | 9th of following month |

## Pay profiles
* **WITHOUT_ALLOWANCES** — basic salary only. Contract allowances are ignored (ad-hoc payroll adjustments still apply).
* **WITH_ALLOWANCES** — each allowance has a `kind`:
  * `CASH` (`taxable`, `pensionable` flags) — taxable cash adds to gross; non-taxable cash is paid but not in gross.
  * `BENEFIT_IN_KIND` — taxable (in gross/taxable pay) but **not paid in cash** (deducted from net).
  * `REIMBURSEMENT` — untaxed pass-through added to net.
  * `PER_DIEM` — exempt up to the configured ceiling, excess is taxable cash.

## Computation order (`statutory/calc.ts › computePay`)
1. `basic = basicContract × proration − unpaidDays × basic/30`
2. `gross = basic + taxable cash allowances + benefits-in-kind + taxable ad-hoc earnings`
3. `pensionable = basic + pensionable allowances`
4. `NSSF = 6% × min(pensionable, UEL)` (Tier I on first LEL, Tier II on the rest); employer matches.
5. `SHIF = max(300, 2.75% × gross)`; `AHL = 1.5% × gross` (employer 1.5%).
6. `allowable = NSSF(ee) + SHIF + AHL + min(mortgage interest, cap)` (each only if flagged deductible in config)
7. `taxable = max(0, gross − allowable)`
8. `taxCharged = Σ band slices`; `PAYE = max(0, taxCharged − personalRelief − min(15%×premium, 5,000))`
9. `net = gross − BIK + non-taxable cash + reimbursements + non-taxable earnings − NSSF − SHIF − AHL − PAYE − other deductions`
10. Net ≤ 0 → line is **held** (`NON_POSITIVE_NET`), excluded from the bank file. Offboarding staff with unreturned assets are held (`CLEARANCE_PENDING`); no bank details → `MISSING_BANK_DETAILS`.

Worked example (basic 100,000, no allowances): NSSF 6,000 · SHIF 2,750 · AHL 1,500 · taxable 89,750 · tax 21,708.35 · PAYE 19,308.35 (unit-tested).

## Outputs
* `GET /api/reports/paye/:runId` (+`/csv`) — PAYE schedule per employee and employer remittance summary (PAYE, NSSF, SHIF, AHL, NITA with due date); `/reports/remittance/:runId/csv`.
* `GET /api/p9a/:employeeId?year=` (+`/csv`, `/pdf`) — annual P9A card from approved/disbursed runs (employees: released payslips only). Column mapping approximates the KRA template — **reconcile with the current KRA P9A before filing.**

// TODO: remaining fields — housing-benefit/quarters valuation, post-retirement medical fund relief, defined-contribution (non-NSSF) pension cap rules.
