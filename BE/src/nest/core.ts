import 'reflect-metadata';
import { CallHandler, CanActivate, Catch, createParamDecorator, DynamicModule, ExceptionFilter, ExecutionContext, Global, HttpCode, HttpException,
  Inject, Injectable, Module, NestInterceptor, SetMetadata, ArgumentsHost } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, Reflector } from '@nestjs/core';
import { of, tap, type Observable } from 'rxjs';
import { ZodError, z } from 'zod';
import type { DB } from '../db/connection';
import { one, run } from '../db/connection';
import { ctxOf, resolveUser } from '../lib/auth';
import { forbidden, HttpError } from '../lib/errors';
import { sha256 } from '../lib/hash';
import { can, type Permission } from '../lib/rbac';

// NOTE: tsx/esbuild does not emit decorator metadata, so every injection below uses an explicit @Inject token.
export const DB_TOKEN = 'DB';
export const InjectDb = () => Inject(DB_TOKEN);

export const PUBLIC = 'isPublic', PERMS = 'perms';
export const Public = () => SetMetadata(PUBLIC, true);
/** Route requires ANY of the listed permissions. */
export const Perms = (...p: Permission[]) => SetMetadata(PERMS, p);
export const Ok = () => HttpCode(200);

export const CurrentUser = createParamDecorator((_d: unknown, c: ExecutionContext) => c.switchToHttp().getRequest().user);
export const Ctx = createParamDecorator((_d: unknown, c: ExecutionContext) => ctxOf(c.switchToHttp().getRequest()));
export const id = (v: unknown) => z.coerce.number().int().positive().parse(v);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@InjectDb() private db: DB, @Inject(Reflector) private reflector: Reflector) {}
  canActivate(c: ExecutionContext) {
    const targets = [c.getHandler(), c.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    const req = c.switchToHttp().getRequest();
    req.user = resolveUser(this.db, req.headers.authorization);
    const perms = this.reflector.getAllAndOverride<Permission[]>(PERMS, targets);
    if (perms?.length && !perms.some((p) => can(req.user.role, p))) throw forbidden(`Role ${req.user.role} lacks permission ${perms.join(' | ')}`, 'RBAC_DENIED');
    return true;
  }
}

/** `Idempotency-Key` header: mutating request executes once per (key,user); replays return the stored body. */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@InjectDb() private db: DB) {}
  intercept(c: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = c.switchToHttp().getRequest(), reply = c.switchToHttp().getResponse();
    const key = req.headers['idempotency-key'] as string | undefined;
    if (!key || !['POST', 'PUT', 'PATCH'].includes(req.method) || !req.user) return next.handle();
    const reqHash = sha256(req.method + req.url + JSON.stringify(req.body ?? {}));
    const prior = one<any>(this.db, 'SELECT * FROM idempotency_keys WHERE key=? AND user_id=?', key, req.user.id);
    if (prior) {
      if (prior.request_hash !== reqHash) throw new HttpError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key reused with a different request');
      reply.header('Idempotent-Replay', 'true');
      return of(JSON.parse(prior.response_json));
    }
    const status = Reflect.getMetadata('__httpCode__', c.getHandler()) ?? (req.method === 'POST' ? 201 : 200);
    return next.handle().pipe(tap((body) => {
      try { run(this.db, 'INSERT OR IGNORE INTO idempotency_keys(key,user_id,method,path,request_hash,status,response_json) VALUES(?,?,?,?,?,?,?)',
        key, req.user.id, req.method, req.url, reqHash, status, JSON.stringify(body ?? null)); } catch { /* best effort */ }
    }));
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse();
    const send = (s: number, code: string, message: string, details?: unknown) => reply.status(s).send({ error: { code, message, details } });
    if (err instanceof HttpError) return send(err.status, err.code, err.message, err.details);
    if (err instanceof ZodError) return send(400, 'VALIDATION', 'Invalid request', err.issues);
    if (err instanceof HttpException) return send(err.getStatus(), err.getStatus() === 404 ? 'NOT_FOUND' : 'HTTP_ERROR', err.message);
    const msg = String((err as Error)?.message ?? err);
    if (/UNIQUE constraint/i.test(msg)) return send(409, 'CONFLICT', msg);
    if (/(is locked|immutable|append-only|can never change|versioned|FOREIGN KEY)/i.test(msg)) return send(409, 'INTEGRITY_GUARD', msg);
    if ((err as any)?.statusCode >= 400 && (err as any).statusCode < 500) return send((err as any).statusCode, 'BAD_REQUEST', msg); // fastify parser errors
    console.error(err);
    return send(500, 'INTERNAL', 'Internal server error');
  }
}

@Global()
@Module({})
export class CoreModule {
  static forRoot(db: DB): DynamicModule {
    return {
      module: CoreModule,
      providers: [{ provide: DB_TOKEN, useValue: db }, { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }, { provide: APP_FILTER, useClass: AllExceptionsFilter }],
      exports: [DB_TOKEN],
    };
  }
}
