// For tests only (Convex skips files whose names have more than one dot, so this is not deployed).
// A small in-memory stand-in for the Convex database, enough for the engine's save, the event log
// and the town's player functions: index ranges and filters are applied as predicates, rows come in
// insertion order (or reversed).
export function memoryDb() {
  const tables = new Map<string, any[]>();
  let n = 0;
  const rows = (table: string) => tables.get(table) ?? [];
  const find = (id: string) => [...tables.values()].flat().find((d) => d._id === id);
  const db = {
    get: async (id: string) => structuredClone(find(id) ?? null),
    insert: async (table: string, doc: any) => {
      const row = { _id: `${table}:${++n}`, _creationTime: Date.now(), ...doc };
      tables.set(table, [...rows(table), row]);
      return row._id;
    },
    patch: async (id: string, fields: any) => void Object.assign(find(id), fields),
    // The backend's own tables, such as `_scheduled_functions`.
    system: { get: async (id: string) => structuredClone(find(id) ?? null) },
    normalizeId: (table: string, id: string) => (id.startsWith(`${table}:`) ? id : null),
    replace: async (id: string, doc: any) => {
      const row = find(id);
      for (const key of Object.keys(row)) if (!key.startsWith('_')) delete row[key];
      Object.assign(row, doc);
    },
    delete: async (id: string) => {
      for (const [table, list] of tables) tables.set(table, list.filter((d) => d._id !== id));
    },
    query: (table: string) => {
      const conditions: Array<(d: any) => boolean> = [];
      let desc = false;
      const q: any = {};
      const ops: Record<string, (a: any, b: any) => boolean> = {
        eq: (a, b) => a === b,
        gt: (a, b) => a > b,
        gte: (a, b) => a >= b,
        // A field that is absent sorts before all others, as in Convex.
        lt: (a, b) => a === undefined || a < b,
        lte: (a, b) => a === undefined || a <= b,
      };
      for (const [op, test] of Object.entries(ops)) {
        q[op] = (field: string, value: any) => (conditions.push((d) => test(field.split('.').reduce((at, part) => at?.[part], d), value)), q);
      }
      // .filter((q) => q.eq(q.field('x'), value)): comparisons of fields and values.
      type Expr = (d: any) => any;
      const value = (e: any): Expr => (typeof e === 'function' ? e : () => e);
      const f: any = { field: (name: string): Expr => (d) => d[name] };
      for (const [op, test] of Object.entries(ops)) {
        f[op] = (a: any, b: any): Expr => (d) => test(value(a)(d), value(b)(d));
      }
      const result = () => {
        const list = rows(table).filter((d) => conditions.every((c) => c(d)));
        return desc ? [...list].reverse() : list;
      };
      const chain: any = {
        withIndex: (_index: string, range?: (q: any) => any) => (range?.(q), chain),
        filter: (predicate: (q: any) => Expr) => (conditions.push((d) => !!predicate(f)(d)), chain),
        order: (order: string) => ((desc = order === 'desc'), chain),
        first: async () => structuredClone(result()[0] ?? null),
        unique: async () => structuredClone(result()[0] ?? null),
        take: async (k: number) => structuredClone(result().slice(0, k)),
        // The cursor is just the offset reached.
        paginate: async ({ cursor, numItems }: { cursor: string | null; numItems: number }) => {
          const from = Number(cursor ?? 0);
          const list = result();
          const to = Math.min(list.length, from + numItems);
          return {
            page: structuredClone(list.slice(from, to)),
            isDone: to >= list.length,
            continueCursor: String(to),
          };
        },
        collect: async () => structuredClone(result()),
        async *[Symbol.asyncIterator]() {
          yield* structuredClone(result());
        },
      };
      return chain;
    },
  };
  return { db, rows };
}
