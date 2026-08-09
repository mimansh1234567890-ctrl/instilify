import { CallHandler, ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

/**
 * Makes BigInt survive the trip to JSON.
 *
 * Money is stored in BigInt minor units, and `JSON.stringify` throws outright
 * on a BigInt — "Do not know how to serialize a BigInt". Without this, every
 * endpoint that returns a wallet, campaign or invoice returns a 500 instead.
 *
 * BigInt becomes Number rather than String, so the API keeps returning
 * numbers and clients do not have to parse. That is safe for money here:
 * Number holds integers up to 2^53, which is about ₹90 trillion in paise —
 * several orders of magnitude past any amount this platform will see. It would
 * not be safe for an id, which is why ids are strings in this schema.
 *
 * The values are still *minor units* on the wire. The app divides by 100 at
 * the display edge and nowhere else.
 */
@Injectable()
export class BigIntSerializerInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(convert));
  }
}

function convert(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value === null || typeof value !== 'object') return value;

  // Leave anything with its own representation alone. Walking a Date or a
  // Buffer would turn it into a bag of numbered keys.
  if (value instanceof Date || Buffer.isBuffer(value)) return value;

  if (Array.isArray(value)) return value.map(convert);

  // Only plain objects from here. A class instance with getters would be
  // flattened into a plain object, losing behaviour the caller relied on.
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = convert(v);
  return out;
}
