import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';

const CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
};

/** Safe, non-leaking messages for framework/body-parser 4xx errors. */
const CLIENT_STATUS_MESSAGES: Record<number, string> = {
  400: 'Malformed request body',
  413: 'Request payload too large',
  415: 'Unsupported media type',
};

/**
 * Body-parser errors (e.g. PayloadTooLargeError for the 512 KB limit in
 * app.setup.ts) are plain Errors carrying a 4xx `status`/`statusCode`, not
 * Nest HttpExceptions. Map those to their real status instead of 500; any
 * other unknown error stays a generic 500.
 */
export function clientStatusForUnknownException(exception: unknown): number | null {
  if (!exception || typeof exception !== 'object') return null;
  const record = exception as Record<string, unknown>;
  if (record.type === 'entity.too.large') return 413;
  const status = typeof record.status === 'number' ? record.status : record.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}

export function buildErrorBody(status: number, payload: unknown) {
  const obj = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {};
  const rawMessage = typeof payload === 'string' ? payload : obj.message;
  const message = Array.isArray(rawMessage)
    ? rawMessage.join(', ')
    : typeof rawMessage === 'string'
      ? rawMessage
      : status >= 500
        ? 'Internal server error'
        : 'Request failed';
  const code = typeof obj.code === 'string' ? obj.code : (CODES[status] ?? 'INTERNAL_ERROR');
  const details = Array.isArray(obj.details) ? obj.details : undefined;

  return { success: false as const, error: { code, message, ...(details ? { details } : {}) } };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const isHttp = exception instanceof HttpException;
    const mappedStatus = isHttp ? null : clientStatusForUnknownException(exception);
    const status = isHttp ? exception.getStatus() : (mappedStatus ?? HttpStatus.INTERNAL_SERVER_ERROR);
    if (!isHttp && !mappedStatus) {
      this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    }

    const payload = isHttp
      ? exception.getResponse()
      : mappedStatus
        ? { message: CLIENT_STATUS_MESSAGES[mappedStatus] ?? 'Request failed' }
        : undefined;
    response.status(status).json(buildErrorBody(status, payload));
  }
}
