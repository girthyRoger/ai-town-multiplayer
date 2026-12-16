// Normalising scores across candidates, for ranking memories (built-in characters' in
// agent/memory.ts, players' in playerMemory/store.ts).

export function makeRange(values: number[]) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return [min, max] as const;
}

export function normalize(value: number, range: readonly [number, number]) {
  const [min, max] = range;
  // When every candidate has the same value (often true for importance) the
  // range is zero. Dividing by it would make every overall score NaN.
  if (max === min) return 0;
  return (value - min) / (max - min);
}
