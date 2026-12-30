import { Body, Controller, Get, Module, Param, Post, Res } from '@nestjs/common';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import { all } from '../../db/connection';
import type { Ctx as C } from '../../lib/audit';
import type { AuthUser } from '../../lib/auth';
import { can } from '../../lib/rbac';
import { Ctx, CurrentUser, id, InjectDb, Ok, Perms } from '../../nest/core';
import { batchDetail, cancelRetryBatch, createRetryBatch, dispatchBatch, failedLines, generateBankFile, getBatch, ingestSettlement, REASON_CODES, signBatch, submitBatch, verifySignatures } from './batchService';
import { addAdjustments, computeRun, createRun, listRuns, lockRun, runDetail } from './engine';
import { listOwnPayslips, overrideRelease, payslip, releaseRun } from './payslips';

const ver = z.object({ expectedVersion: z.number().int().optional() });
const fmt = z.enum(['CSV', 'FIXED', 'XML']);

@Controller('payroll')
class PayrollController {
  constructor(@InjectDb() private db: DB) {}

  // ---- Runs
  @Perms('payroll:read') @Get('runs') runs() { return listRuns(this.db); }
  @Perms('payroll:prepare') @Post('runs') create(@Body() b: unknown, @Ctx() c: C) { return createRun(this.db, c, z.object({ period: z.string() }).parse(b).period); }
  @Perms('payroll:read') @Get('runs/:id') run(@Param('id') p: string) { return runDetail(this.db, id(p)); }

  @Perms('payroll:prepare') @Ok() @Post('runs/:id/adjustments')
  adjust(@Param('id') p: string, @Body() b: any, @Ctx() c: C) {
    const items = z.array(z.object({ employeeId: z.number().int(), kind: z.enum(['EARNING', 'DEDUCTION', 'UNPAID_DAYS']), name: z.string().min(1),
      amountCents: z.number().int().nonnegative().optional(), days: z.number().nonnegative().optional(), taxable: z.boolean().optional() })).parse(b?.items);
    return addAdjustments(this.db, c, id(p), items);
  }
  @Perms('payroll:read') @Get('runs/:id/adjustments')
  adjustments(@Param('id') p: string) { return all(this.db, 'SELECT a.*, e.full_name FROM payroll_adjustments a JOIN employees e ON e.id=a.employee_id WHERE run_id=?', id(p)); }

  @Perms('payroll:prepare') @Ok() @Post('runs/:id/compute') compute(@Param('id') p: string, @Ctx() c: C) { return computeRun(this.db, c, id(p)); }
  @Perms('payroll:prepare') @Ok() @Post('runs/:id/lock') lock(@Param('id') p: string, @Ctx() c: C) { return lockRun(this.db, c, id(p)); }
  @Perms('payroll:prepare') @Post('runs/:id/bank-file')
  bankFile(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) { return generateBankFile(this.db, c, id(p), z.object({ format: fmt.default('CSV') }).parse(b ?? {}).format); }
  @Perms('payroll:release') @Ok() @Post('runs/:id/release') release(@Param('id') p: string, @Ctx() c: C) { return releaseRun(this.db, c, id(p)); }
  @Perms('payroll:release-override') @Ok() @Post('runs/:id/release-override')
  override(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) {
    const x = z.object({ employeeId: z.number().int(), reason: z.string() }).parse(b);
    return overrideRelease(this.db, c, id(p), x.employeeId, x.reason);
  }
  @Perms('payroll:read') @Get('runs/:id/failures') failures(@Param('id') p: string) { return { reasonCodes: REASON_CODES, lines: failedLines(this.db, id(p)) }; }

  @Perms('payroll:retry-create') @Post('runs/:id/retry-batches')
  retry(@Param('id') p: string, @Body() body: unknown, @Ctx() c: C) {
    const b = z.object({
      reason: z.string(), idempotencyKey: z.string().min(8), format: fmt.optional(),
      fixes: z.array(z.object({ payrollLineId: z.number().int(), bankName: z.string().optional(), bankBranch: z.string().optional(), accountNo: z.string().optional(),
        phone: z.string().optional(), amountCents: z.number().int().optional() })),
    }).parse(body);
    return createRetryBatch(this.db, c, id(p), b); // replayed key => same batch + `replayed: true`
  }

  // ---- Batches (original + retry)
  @Perms('payroll:read') @Get('batches/:id') batch(@Param('id') p: string) { return batchDetail(this.db, id(p)); }
  @Perms('payroll:read') @Get('batches/:id/file')
  file(@Param('id') p: string, @Res() reply: any) {
    const b = getBatch(this.db, id(p));
    const ext = b.file_format === 'CSV' ? 'csv' : b.file_format === 'XML' ? 'xml' : 'txt';
    reply.type(b.file_format === 'XML' ? 'application/xml' : 'text/plain').header('X-File-SHA256', b.file_hash)
      .header('Content-Disposition', `attachment; filename="${b.reference}.${ext}"`).send(b.file_content);
  }
  @Perms('payroll:read') @Get('batches/:id/verify')
  verify(@Param('id') p: string) { const b = getBatch(this.db, id(p)); return { reference: b.reference, hash: b.file_hash, signatures: verifySignatures(this.db, b.id) }; }

  @Perms('payroll:prepare') @Ok() @Post('batches/:id/submit') submit(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) { return submitBatch(this.db, c, id(p), ver.parse(b ?? {}).expectedVersion); }
  @Perms('payroll:sign-checker', 'payroll:sign-approver') @Ok() @Post('batches/:id/sign') sign(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) { return signBatch(this.db, c, id(p), ver.parse(b ?? {}).expectedVersion); }
  @Perms('payroll:dispatch') @Ok() @Post('batches/:id/dispatch') dispatch(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) { return dispatchBatch(this.db, c, id(p), ver.parse(b ?? {}).expectedVersion); }

  @Perms('payroll:settlement-log') @Ok() @Post('batches/:id/settlement')
  settlement(@Param('id') p: string, @Body() body: unknown, @Ctx() c: C) {
    const b = z.object({ reference: z.string().min(3), lines: z.array(z.object({ batchLineId: z.number().int().optional(), employeeId: z.number().int().optional(),
      status: z.enum(['SUCCESS', 'FAILED']), bankRef: z.string().optional(), reasonCode: z.string().optional(), reasonText: z.string().optional() })).min(1) }).parse(body);
    return ingestSettlement(this.db, c, id(p), b);
  }
  @Perms('payroll:retry-create') @Ok() @Post('batches/:id/cancel')
  cancel(@Param('id') p: string, @Body() b: unknown, @Ctx() c: C) { return cancelRetryBatch(this.db, c, id(p), z.object({ reason: z.string() }).parse(b).reason); }
}

@Controller()
class PayslipController {
  constructor(@InjectDb() private db: DB) {}
  @Get('me/payslips') mine(@CurrentUser() u: AuthUser) { return u.employeeId ? listOwnPayslips(this.db, u.employeeId) : []; }
  /** Employees see only released payslips; privileged readers (payroll:read) may preview any locked line. */
  @Get('payslips/:lineId') one(@Param('lineId') p: string, @CurrentUser() u: AuthUser) { return payslip(this.db, id(p), { employeeId: u.employeeId, privileged: can(u.role, 'payroll:read') }); }
}

@Module({ controllers: [PayrollController, PayslipController] })
export class PayrollModule {}
