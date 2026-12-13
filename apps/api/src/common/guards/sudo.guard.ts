import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { isSudoFresh } from '../sudo';
import type { AuthenticatedRequest } from '../decorators/current-user.decorator';

/**
 * Step-up guard for sensitive operations (V2-09). Passes when the session
 * completed POST /auth/sudo within the last 10 minutes, OR when the request
 * itself carries an equivalent fresh credential in the body (`password`, or
 * the literal `confirm: "DELETE"` used by Google-only account deletion) —
 * those endpoints still verify the credential in their service layer, so the
 * body path is never weaker than the sudo path. Endpoints without a body
 * credential (2FA setup) therefore effectively require sudo.
 *
 * Must run after SessionAuthGuard (it reads `request.user`).
 */
@Injectable()
export class SudoGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest & { body?: Record<string, unknown> }>();
    if (isSudoFresh(request.user?.sudoVerifiedAt)) return true;

    const body = request.body ?? {};
    const hasBodyStepUp =
      typeof body.password === 'string' && body.password.length > 0 ||
      body.confirm === 'DELETE';
    if (hasBodyStepUp) return true;

    throw new ForbiddenException('Step-up verification required: POST /auth/sudo first, or re-enter your password');
  }
}
