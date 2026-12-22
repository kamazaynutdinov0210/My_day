import { ValidationPipe } from '@nestjs/common';
import type { ArgumentsHost, ArgumentMetadata } from '@nestjs/common';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { validationExceptionFactory } from '../../common/validation';
import { CreateTagDto } from './create-tag.dto';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `tags/dto`, shim + record like ADR-022).
 * `CreateTagDto` has no functions: its behavior is the global `ValidationPipe` of
 * `app.setup.ts` (same options here) followed by `HttpExceptionFilter` for the 400. This
 * function runs both for the body of `POST /api/tags` (`@Body() dto: CreateTagDto`), so the
 * recording holds the transformed DTO or the exact status and JSON body Nest sends.
 * It is async because `ValidationPipe.transform` is. Not imported by the app; delete it with
 * the bridge at cut-over.
 */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: false },
  exceptionFactory: validationExceptionFactory,
});

const filter = new HttpExceptionFilter();

/** What `@Body()` passes to the pipe for `create(..., @Body() dto: CreateTagDto)`. */
const metadata: ArgumentMetadata = { type: 'body', metatype: CreateTagDto, data: undefined };

export async function validateCreateTagBody(body: unknown): Promise<Record<string, unknown>> {
  try {
    const dto: unknown = await pipe.transform(body, metadata);
    // The service reads the DTO's own properties; spread keeps them as they are.
    return { ok: true, dto: typeof dto === 'object' && dto !== null ? { ...dto } : dto };
  } catch (exception) {
    const sent: { status?: number; body?: unknown } = {};
    const response = {
      status(code: number) {
        sent.status = code;
        return response;
      },
      json(value: unknown) {
        // Express `res.json` sends JSON.stringify(value).
        sent.body = JSON.parse(JSON.stringify(value)) as unknown;
        return response;
      },
    };
    const host = {
      switchToHttp: () => ({ getResponse: () => response }),
    } as unknown as ArgumentsHost;
    filter.catch(exception, host);
    return { ok: false, status: sent.status, body: sent.body };
  }
}
