// For tests only (not deployed, as its name has more than one dot): whether plain data is what the database and the queue take.

/** Where a value is not what a validator takes, as Convex checks it: undefined is a field that is not there. */
export function wrong(validator: any, value: any, at = ''): string[] {
  switch (validator.kind) {
    case 'any':
      return [];
    case 'union': {
      const tries = validator.members.map((m: any) => wrong(m, value, at));
      return tries.some((t: string[]) => !t.length) ? [] : [`${at}: none of the union`, ...tries.flat()];
    }
    case 'literal':
      return value === validator.value ? [] : [`${at}: ${JSON.stringify(value)}`];
    case 'array':
      return Array.isArray(value) ? value.flatMap((v, i) => wrong(validator.element, v, `${at}[${i}]`)) : [`${at}: no array`];
    case 'object':
      return typeof value === 'object' && value ? wrongFields(validator.fields, value, at) : [`${at}: no object`];
    case 'float64':
      return typeof value === 'number' ? [] : [`${at}: no number`];
    case 'boolean':
    case 'string':
      return typeof value === validator.kind ? [] : [`${at}: no ${validator.kind}`];
    case 'id':
      return typeof value === 'string' ? [] : [`${at}: no id`];
    default:
      return [`${at}: a ${validator.kind}, which this test does not know`];
  }
}
export function wrongFields(fields: Record<string, any>, value: any, at = ''): string[] {
  const extra = Object.keys(value).filter((k) => value[k] !== undefined && !Object.hasOwn(fields, k)).map((k) => `${at}.${k}: not in the validator`);
  return [
    ...extra,
    ...Object.entries(fields).flatMap(([k, field]) => (value[k] === undefined ? (field.isOptional === 'optional' ? [] : [`${at}.${k}: missing`]) : wrong(field, value[k], `${at}.${k}`))),
  ];
}
