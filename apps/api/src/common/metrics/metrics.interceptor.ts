import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

/** Records every HTTP request (method, route pattern, status, duration). */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const startedAt = performance.now();

    return next.handle().pipe(
      tap({
        next: () => this.record(req, res, startedAt),
        error: () => this.record(req, res, startedAt),
      }),
    );
  }

  private record(req: Request, res: Response, startedAt: number): void {
    // req.route.path is the matched pattern (e.g. "/tasks/:id"); combined
    // with baseUrl it includes the global "api" prefix. Raw URLs are never
    // used as labels, so "/tasks/<id>" cannot explode cardinality.
    const routePath = req.route?.path ? `${req.baseUrl ?? ''}${req.route.path}` : undefined;
    const route = routePath && routePath.length > 0 ? routePath : req.path;
    this.metrics.recordHttpRequest(
      req.method,
      route,
      res.statusCode,
      performance.now() - startedAt,
    );
  }
}
