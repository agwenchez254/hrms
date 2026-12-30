import { Controller, Get, Module, Param, Query, Res } from '@nestjs/common';
import { z } from 'zod';
import type { DB } from '../../db/connection';
import type { AuthUser } from '../../lib/auth';
import { forbidden } from '../../lib/errors';
import { can } from '../../lib/rbac';
import { CurrentUser, id, InjectDb, Perms } from '../../nest/core';
import { p9a, p9aCsv, p9aPdf, payeSchedule, payeScheduleCsv, remittanceCsv } from './service';

@Controller()
class ReportsController {
  constructor(@InjectDb() private db: DB) {}

  @Perms('report:statutory') @Get('reports/paye/:runId') paye(@Param('runId') p: string) { return payeSchedule(this.db, id(p)); }
  @Perms('report:statutory') @Get('reports/paye/:runId/csv') payeCsv(@Param('runId') p: string, @Res() r: any) { r.type('text/csv').send(payeScheduleCsv(this.db, id(p))); }
  @Perms('report:statutory') @Get('reports/remittance/:runId/csv') remit(@Param('runId') p: string, @Res() r: any) { r.type('text/csv').send(remittanceCsv(this.db, id(p))); }

  /** P9A: employees see only their own, from released payslips; privileged roles see any approved/disbursed run. */
  private card(empId: string, year: unknown, u: AuthUser) {
    const e = id(empId), y = z.coerce.number().int().min(2000).max(2100).parse(year ?? new Date().getFullYear());
    const privileged = can(u.role, 'p9a:read-any');
    if (!privileged && u.employeeId !== e) throw forbidden('You can only view your own P9A');
    return p9a(this.db, e, y, !privileged);
  }
  @Get('p9a/:employeeId') p9a(@Param('employeeId') e: string, @Query('year') y: string, @CurrentUser() u: AuthUser) { return this.card(e, y, u); }
  @Get('p9a/:employeeId/csv') csv(@Param('employeeId') e: string, @Query('year') y: string, @CurrentUser() u: AuthUser, @Res() r: any) {
    r.type('text/csv').header('Content-Disposition', 'attachment; filename="P9A.csv"').send(p9aCsv(this.card(e, y, u)));
  }
  @Get('p9a/:employeeId/pdf') async pdf(@Param('employeeId') e: string, @Query('year') y: string, @CurrentUser() u: AuthUser, @Res() r: any) {
    const buf = await p9aPdf(this.card(e, y, u));
    r.type('application/pdf').header('Content-Disposition', 'attachment; filename="P9A.pdf"').send(buf);
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
