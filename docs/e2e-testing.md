# End-to-end test guide: a real December payroll close

This guide walks the whole system through one realistic month-end, with every role doing only what its job allows. Run it after a fresh seed. It takes about 30 minutes in the UI.

**The story.** It is December 2026. Alice Njeri joined on 1 Dec and has not yet accepted her laptop. David Mutiso resigned and is leaving on 20 Dec with an unreturned laptop. HR prepares the December run, finance approves it in two signatures, the bank rejects two payments, the failures are retried without paying anyone twice, and payslips go out. An auditor then checks that the record is intact.

## 0. Setup

Needs Node 22.5 or newer (built-in `node:sqlite`).

```bash
# Terminal 1: backend (API on :4000)
cd BE && npm install && npm run seed && npm run dev

# Terminal 2: app (UI on :5173)
cd FE && npm install && npm run dev

# Terminal 3 (optional): landing page (:3000)
cd LP && npm install && npm run dev
```

`npm run seed` wipes `BE/data/hrms.db` and recreates the demo data, so run it again any time you want a clean slate. **Restart the backend after any change to `BE/src/lib/rbac.ts`**, because permissions are loaded at start.

Open http://localhost:5173. Every demo password is `Passw0rd!`. Use a separate private window per role, or sign out between steps. The login page has role chips.

| Person | Login | Role | Does in this scenario |
|---|---|---|---|
| Grace Wanjiru | `hrm@demo.ke` | HR_MANAGER | Prepares the run, releases payslips |
| Peter Kamau | `preparer@demo.ke` | PAYROLL_PREPARER | Can also prepare; used for the negative tests |
| Faith Chebet | `checker@demo.ke` | FINANCE_CHECKER | First signature, dispatch, settlement |
| Felix Mwangi | `approver@demo.ke` | FINANCE_APPROVER | Second signature |
| Hassan Omar | `hro@demo.ke` | HR_OFFICER | Retries failed lines |
| Daniel Otieno | `linemanager@demo.ke` | LINE_MANAGER | Onboarding and asset requests |
| Alice Njeri | `alice@demo.ke` | EMPLOYEE | Payslip, P9A, laptop acceptance |
| Amina Auditor | `auditor@demo.ke` | AUDITOR | Read-only verification |

Seeded staff worth knowing: Alice (basic 85,000, with allowances), Brian (60,000, basic-only profile, so his on-file allowance must be ignored), Cynthia (45,000), David (120,000, **offboarding, laptop not returned**), Daniel (180,000), Grace (250,000), Peter (90,000).

---

## Scenario A: Onboard a new joiner and issue assets

1. **hrm**: *Staff* > add an employee (staff no `E008`, department Engineering, manager Daniel Otieno, status ONBOARDING, a bank account, tick "create login"). Add a contract effective 2026-12-01 with a reason.
2. **linemanager**: *Onboarding* > create a checklist for the new joiner from the "Engineering new joiner" template. Tick the first item.
   - **Expect:** the tick saves instantly and shows who ticked it and when. Progress percentage updates.
3. **linemanager**: *Assets* > request a laptop for the new joiner with a justification.
4. **hro** or **hrm**: *Assets* > approve the request, then assign a free laptop (AST-0002 is taken by David, so register a new one if none is free).
5. **the new joiner** (log in with the password set in step 1): accept the handover.
   - **Expect:** assignment moves from PENDING_ACCEPTANCE to ACCEPTED.
6. Check the seeded case too: **alice** sees a pending handover for the MacBook (AST-0001). Accept it.

**Negative checks**
- **alice** cannot tick another employee's checklist item (403).
- **linemanager** cannot create a checklist for someone who is not their direct report (403).
- **linemanager** cannot approve their own asset request (403).

## Scenario B: Prepare the December run (maker)

Sign in as **hrm** (or **preparer**; both hold `payroll:prepare`).

1. *Payroll runs* > create period `2026-12`.
2. Open the run console. Add adjustments:
   - Alice: an EARNING "Sign-on bonus", taxable, 20,000.
   - Cynthia: an UNPAID_DAYS entry, 3 days.
   - Brian: a DEDUCTION "Salary advance recovery", 5,000.
3. **Compute**. Check each line shows gross, NSSF, SHIF, housing levy, PAYE and net.
   - **Expect (Brian):** his House allowance is *not* in gross because of the basic-only pay profile.
   - **Expect (David):** his line is flagged **HELD** (offboarding, laptop not returned). He must not appear in the bank file.
4. **Lock** the run.
   - **Expect:** adjustments can no longer be changed. Trying to add one returns an error.
5. **Generate bank file** (CSV) then **Submit for approval**.
   - **Expect:** the file has a SHA-256 hash and the batch is PENDING_APPROVAL. Alice, Brian, Cynthia and the others are in it; David is not.

**Negative checks (segregation of duties)**
- As **hrm** or **preparer**, try *Sign*: rejected 403. Try *Dispatch*: 403. Try the early-release override: 403.
- As **hro**, try to create a run: 403 (HR officers cannot prepare).

## Scenario C: Two signatures, then dispatch (checkers)

1. **approver** tries to sign first: rejected (out of order; the checker signs first).
2. **checker**: *Sign*. Run shows one signature.
3. **checker** tries to sign again: rejected.
4. **approver**: *Sign*. Batch becomes APPROVED.
5. **checker**: *Verify* the batch. The file hash and both HMAC signatures must verify.
6. **checker**: *Mark dispatched to bank*.
   - **Expect:** batch DISPATCHED. The file is now immutable.

**Negative check:** whoever created the batch cannot sign it (`SELF_APPROVAL_BLOCKED`). To see it, sign in as the person who submitted and try *Sign*; if that person holds a signing permission the system still blocks it.

## Scenario D: Bank response with partial failures

1. **checker**: *Log settlement*. Use a reference such as `KCB-DEC-2026-001`. Mark most lines SUCCESS with a bank reference. Mark two lines FAILED with reason codes (for example an invalid account for Brian and a closed account for Cynthia).
   - **Expect:** the run becomes **PARTIALLY_SETTLED**, not SETTLED.
2. Submit the **same settlement again with the same reference**.
   - **Expect:** no change and no duplicate records (idempotent).
3. **hro**: open *Reconciliation & retry*. Tick the two failed lines, correct the account number or phone, enter a reason, and create the retry batch.
   - **Expect:** a new batch holding only those two lines. The successful lines are untouched and cannot be selected.
4. Try to create the retry again with the same idempotency key.
   - **Expect:** the same batch is returned with `replayed: true`, not a second batch.
5. **checker** signs, **approver** signs, **checker** dispatches the retry batch, then logs a SUCCESS settlement for both lines.
   - **Expect:** run becomes **SETTLED**.

**The money-safety check.** In the settlement for the retry batch, try to mark an already-PAID employee as paid again. The system must refuse. The database has a unique index that makes a second live payment for one payroll line impossible, so this holds even if the application code were wrong.

## Scenario E: Release payslips and statutory documents

1. Before release, sign in as **alice** and open *Payslips*.
   - **Expect:** `403 PAYSLIP_NOT_RELEASED`.
2. **hrm**: *Release payslips* (allowed only because the run is SETTLED).
3. **alice**: open the payslip. Check gross, each statutory line, and net against the run console.
4. **alice**: download her P9A as PDF and CSV for 2026.
5. **hrm / checker**: download the PAYE return CSV and the statutory remittance CSV for the run. Confirm NSSF, SHIF, housing levy and PAYE totals equal the sum across lines.

**Early release check:** on a second run that is not settled, only **approver** can use the release override, and it demands a written reason.

## Scenario F: Offboarding gate

1. **hrm**: open David Mutiso's clearance.
   - **Expect:** final pay not cleared, because laptop AST-0002 is still assigned.
2. Run a fresh run for a later period (`2027-01`). David's line is HELD again.
3. **hro** or **hrm**: *Assets* > mark AST-0002 returned with its condition.
4. Clear David's offboarding.
   - **Expect:** final pay cleared. He can be included from the next run.

## Scenario G: Statutory rule change (config maker-checker)

1. **hrm** or **sysadmin** (`sysadmin@demo.ke`): propose a new effective-dated statutory config version.
2. The **same person** tries to approve it: rejected. A **different** authorised admin (`superadmin@demo.ke`) approves.
3. Create a new run for a later period and confirm it snapshots the new version. The December run is unchanged.

## Scenario H: Auditor sign-off

Sign in as **auditor**.
1. Open the run, batches, signatures, retry trail and the audit log. Everything is read-only; any write returns 403.
2. Call the audit verification endpoint (below) or use the *Reports/Audit* page.
   - **Expect:** `ok: true`, hash chain intact.
3. Reconcile: for the run, sum of PAID lines across the original and retry batches equals the sum of net pay for all non-held lines. No line has more than one live payment.

---

## Scripted smoke test (API)

For a quick regression run without clicking. Needs `curl` and `jq`. POST bodies must be JSON (at least `{}`).

```bash
API=http://localhost:4000/api
login() { curl -s $API/auth/login -H 'content-type: application/json' -d "{\"email\":\"$1@demo.ke\",\"password\":\"Passw0rd!\"}" | jq -r .token; }
call()  { local t=$1 m=$2 p=$3 b=${4:-'{}'}; curl -s -X $m "$API$p" -H "authorization: Bearer $t" -H 'content-type: application/json' -d "$b"; }

HRM=$(login hrm); CHK=$(login checker); APR=$(login approver); AUD=$(login auditor); ALICE=$(login alice)

RUN=$(call $HRM POST /payroll/runs '{"period":"2026-12"}' | jq -r .id)
call $HRM POST /payroll/runs/$RUN/compute  >/dev/null
call $HRM POST /payroll/runs/$RUN/lock     >/dev/null
call $HRM POST /payroll/runs/$RUN/bank-file '{"format":"CSV"}' | jq .
call $HRM GET  /payroll/runs/$RUN | jq '{status, batches}'
```

Read the batch id from the run detail, then continue:

```bash
B=<batch id>
call $HRM POST /payroll/batches/$B/submit
call $HRM POST /payroll/batches/$B/sign       | jq .error.code   # expect a 403 forbidden code
call $CHK POST /payroll/batches/$B/sign       | jq .
call $APR POST /payroll/batches/$B/sign       | jq .
call $CHK GET  /payroll/batches/$B/verify     | jq .
call $CHK POST /payroll/batches/$B/dispatch   | jq .
call $ALICE GET /me/payslips                  | jq .error.code    # expect PAYSLIP_NOT_RELEASED or empty until release
call $AUD GET  /audit/verify                  | jq .
```

The automated suite covers the same rules and is the faster check: `cd BE && npm test` (48 tests: statutory edge cases, run lifecycle, retries and double-pay prevention, RBAC, onboarding, assets).

## Pass/fail checklist

| # | Check | Pass when |
|---|---|---|
| 1 | Preparer cannot sign or dispatch | 403 for hrm and preparer |
| 2 | Signing order enforced | approver before checker is rejected |
| 3 | Batch creator cannot sign own batch | `SELF_APPROVAL_BLOCKED` |
| 4 | Held employee excluded | David absent from bank file |
| 5 | Basic-only profile honoured | Brian's allowance not in gross |
| 6 | Locked run is immutable | adjustment after lock is rejected |
| 7 | Settlement replay is safe | same reference creates no duplicates |
| 8 | Retry replay is safe | same key returns `replayed: true` |
| 9 | No double payment | second live payment for a PAID line refused |
| 10 | Payslips gated | 403 before release, visible after |
| 11 | Totals reconcile | remittance CSV equals sum of lines |
| 12 | Config maker-checker | proposer cannot approve own change |
| 13 | Audit chain intact | `/audit/verify` returns ok |
| 14 | Auditor is read-only | every write returns 403 |

## Reset and troubleshooting

- **Start over:** stop the backend, `cd BE && npm run seed`, start it again.
- **403 for a user who should have access:** restart the backend (permissions load at start), then sign out and in.
- **Empty-body POST fails:** Fastify rejects an empty JSON body; send `{}`.
- **Landing page shows a 500 or stale styles:** stop its dev server, delete `LP/.next`, run `npm run dev` again.
- **Statutory figures:** the rates in the seed are a baseline. Verify them against current KRA, SHA, NSSF and AHL notices before trusting any amount outside a demo.
