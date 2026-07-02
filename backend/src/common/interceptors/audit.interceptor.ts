import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditService } from '../../modules/audit/audit.service';
import { AUDIT_KEY, AuditMeta } from '../decorators/audit.decorator';
import { AuthUser } from '../decorators/current-user.decorator';

/**
 * Journalise les actions sensibles marquées par @Audit() après succès du
 * handler. Append-only — n'échoue jamais la requête si l'audit plante.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<AuditMeta | undefined>(
      AUDIT_KEY,
      context.getHandler(),
    );
    if (!meta) return next.handle();

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUser | undefined;
    const entityId = req.params?.id ?? null;

    return next.handle().pipe(
      tap(() => {
        void this.audit
          .record({
            userId: user?.userId ?? null,
            organizationId: user?.organizationId ?? null,
            action: meta.action,
            entityType: meta.entityType,
            entityId,
            details: {
              method: req.method,
              path: req.route?.path ?? req.url,
              body: this.sanitize(req.body),
            },
          })
          .catch(() => undefined);
      }),
    );
  }

  /** Évite de journaliser des secrets éventuels. */
  private sanitize(body: unknown): Record<string, unknown> {
    if (!body || typeof body !== 'object') return {};
    const clone = { ...(body as Record<string, unknown>) };
    delete clone.password;
    return clone;
  }
}
