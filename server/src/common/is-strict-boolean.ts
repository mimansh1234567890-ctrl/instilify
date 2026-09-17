import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

/**
 * A boolean that has to arrive as a boolean.
 *
 * The global pipe runs with `enableImplicitConversion`, which coerces each
 * value toward the property's declared TypeScript type. For a field declared
 * `boolean` that means the string `"false"` arrives as `true`, because that is
 * what `Boolean("false")` is.
 *
 * It is not a hypothetical. `PATCH /account/privacy` with
 * `{"discoverable": "false"}` returned 200 and left the creator discoverable —
 * they asked to be hidden, were told it worked, and stayed visible. HTML form
 * values, query strings and several HTTP clients all send booleans as strings,
 * so this is the ordinary shape of the mistake rather than an exotic one.
 *
 * Implicit conversion stays on: plenty of numeric query parameters depend on
 * it, and turning it off globally to fix booleans would be a much larger blast
 * radius than the bug. Instead this reads the value straight off the untouched
 * source object, so `IsBoolean` sees what the client actually sent.
 */
export function IsStrictBoolean() {
  return applyDecorators(
    Transform(({ obj, key }) => (obj as Record<string, unknown>)?.[key], { toClassOnly: true }),
    IsBoolean(),
  );
}
