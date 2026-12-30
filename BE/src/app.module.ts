import { Controller, DynamicModule, Get, INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { DB } from './db/connection';
import { AdminModule } from './modules/admin/admin.module';
import { AssetsModule } from './modules/assets/assets.module';
import { AuthModule } from './modules/auth/auth.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { PayrollModule } from './modules/payroll/payroll.module';
import { ReportsModule } from './modules/reports/reports.module';
import { StaffModule } from './modules/staff/staff.module';
import { CoreModule, Public } from './nest/core';

@Controller()
class HealthController { @Public() @Get('health') health() { return { ok: true }; } }

@Module({ controllers: [HealthController] })
export class AppModule {
  static forRoot(db: DB): DynamicModule {
    return { module: AppModule, imports: [CoreModule.forRoot(db), AuthModule, AdminModule, StaffModule, PayrollModule, ReportsModule, OnboardingModule, AssetsModule] };
  }
}

/** NestJS on the Fastify adapter (materially higher req/s than Express). */
export async function createApp(db: DB): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.forRoot(db), new FastifyAdapter({ trustProxy: true }), { logger: ['error', 'warn'] });
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableCors();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
export type { INestApplication };
