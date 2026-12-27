// For tests only (not deployed, as its name has more than one dot).

/** Whether a Convex validator takes a value: enough of them for what the engine saves. */
export function accepts(validator: any, value: any): boolean {
  switch (validator.kind) {
    case 'object':
      return (
        typeof value === 'object' && value !== null &&
        Object.keys(value).every((k) => k in validator.fields) &&
        Object.entries<any>(validator.fields).every(([k, f]) => (value[k] === undefined ? f.isOptional === 'optional' : accepts(f, value[k])))
      );
    case 'array':
      return Array.isArray(value) && value.every((x) => accepts(validator.element, x));
    case 'union':
      return validator.members.some((m: any) => accepts(m, value));
    case 'literal':
      return value === validator.value;
    case 'float64':
      return typeof value === 'number';
    case 'id':
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    default:
      throw new Error(`Not known here: ${validator.kind}`);
  }
}
