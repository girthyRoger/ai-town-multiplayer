import { FieldConfig, unpackSampleRecord } from '../../convex/engine/historicalObject';
import { useMemo } from 'react';

/**
 * `value` as it was at `historicalTime`, a time in the step that `history` is of. `value` is as it was at the end of that step, and
 * a field without a history did not change in it.
 */
export function useHistoricalValue<T extends Record<string, number>>(
  fields: FieldConfig,
  historicalTime: number | undefined,
  value: T | undefined,
  history: ArrayBuffer | undefined,
): T | undefined {
  const sampleRecord = useMemo(() => {
    if (!history) {
      return undefined;
    }
    if (!(history instanceof ArrayBuffer)) {
      throw new Error(`Expected ArrayBuffer, found ${typeof history}`);
    }
    return unpackSampleRecord(fields, history);
  }, [fields, history]);
  if (!value || !historicalTime || !sampleRecord) {
    return value;
  }
  const then: Record<string, number> = {};
  for (const [name, { initialValue, samples }] of Object.entries(sampleRecord)) {
    then[name] = initialValue;
    for (const sample of samples) {
      if (sample.time > historicalTime) break;
      then[name] = sample.value;
    }
  }
  return { ...value, ...then };
}
