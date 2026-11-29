/** One localized message attached to a request field. */
export interface FieldMessage {
  field: string;
  message: string;
}

/**
 * Groups messages by field name on a null-prototype object.
 *
 * A field literally named "toString" or "constructor" must allocate its own
 * list: on a plain object `??=` would read the inherited member, leave it in
 * place, and the following `push` would throw.
 */
export function groupByField(entries: FieldMessage[]): Record<string, string[]> {
  const out = Object.create(null) as Record<string, string[]>;
  for (const { field, message } of entries) {
    (out[field] ??= []).push(message);
  }
  return out;
}
