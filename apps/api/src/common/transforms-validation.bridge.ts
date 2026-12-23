import type { ValidationError } from '@nestjs/common';
import { toArray as originalToArray } from './transforms';
import { flattenValidationErrors, validationExceptionFactory } from './validation';

/**
 * Rust-port bridge shim (rust/MAP.md claim for `common/transforms.ts` + `common/validation.ts`).
 * Not imported by the app; delete it with the bridge at cut-over.
 *
 * - `toArray` takes class-transformer's `TransformFnParams` and reads only `value`, so the
 *   bridge passes the value. In the app it is what Express 5's default `simple` query parser
 *   (`querystring.parse`) gives: a string, an array for a repeated key, or nothing.
 * - `flattenValidationErrors` / `validationExceptionFactory` take class-validator's
 *   `ValidationError` tree: `[{ property, constraints?, children? }]`, `constraints` an object
 *   whose values are messages (or `null`), `children` such an array (or `null`). Anything else
 *   throws `TypeError: invalid scenario`. `parent` is a string, or left out for its default `''`.
 */

const INVALID = 'invalid scenario';

function fail(): never {
  throw new TypeError(INVALID);
}

function errorsOf(value: unknown): ValidationError[] {
  if (!Array.isArray(value)) fail();
  return value.map((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) fail();
    const node = item as Record<string, unknown>;
    for (const key of Object.keys(node)) if (!['property', 'constraints', 'children'].includes(key)) fail();
    if (typeof node.property !== 'string') fail();
    const { constraints, children } = node;
    if (constraints !== undefined && constraints !== null) {
      if (typeof constraints !== 'object' || Array.isArray(constraints)) fail();
      if (!Object.values(constraints).every((m) => typeof m === 'string')) fail();
    }
    const error = { property: node.property } as ValidationError;
    if (constraints !== undefined) error.constraints = constraints as Record<string, string>;
    if (children !== undefined) error.children = children === null ? (null as never) : errorsOf(children);
    return error;
  });
}

/** `toArray({ value })`. */
export function toArray(value: unknown): unknown {
  return originalToArray({ value } as Parameters<typeof originalToArray>[0]);
}

/** `flattenValidationErrors(errors, parent)`; `parent` left out (`undefined`) takes the default `''`. */
export function flattenValidationErrorsOf(errors: unknown, parent?: string): unknown {
  if (parent !== undefined && typeof parent !== 'string') fail();
  return flattenValidationErrors(errorsOf(errors), parent);
}

/** `validationExceptionFactory(errors)`: the exception's status, response, message and name. */
export function validationExceptionOf(errors: unknown): unknown {
  const exception = validationExceptionFactory(errorsOf(errors));
  return {
    status: exception.getStatus(),
    response: exception.getResponse(),
    message: exception.message,
    name: exception.name,
  };
}
