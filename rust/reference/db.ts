// The in-memory database of the tests, with rows found by their id at once and rows of a saved town loaded as they are.
export function memoryDb() {
  const tables = new Map<string, Map<string, any>>();
  const byId = new Map<string, any>();
  let n = 0;
  const table = (name: string) => tables.get(name) ?? (tables.set(name, new Map()), tables.get(name)!);
  const rows = (name: string) => [...table(name).values()];
  const put = (name: string, row: any) => { row._id ??= `${name}:${++n}`; row._creationTime ??= Date.now(); table(name).set(row._id, row); byId.set(row._id, row); return row._id; };
  const ops: Record<string, (a: any, b: any) => boolean> = {
    eq: (a, b) => a === b, gt: (a, b) => a > b, gte: (a, b) => a >= b,
    lt: (a, b) => a === undefined || a < b, lte: (a, b) => a === undefined || a <= b,
  };
  const db = {
    get: async (id: string) => structuredClone(byId.get(id) ?? null),
    insert: async (name: string, doc: any) => put(name, structuredClone(doc)),
    patch: async (id: string, fields: any) => { const row = byId.get(id); for (const [k, v] of Object.entries(structuredClone(fields))) if (v === undefined) delete row[k]; else row[k] = v; },
    system: { get: async (id: string) => structuredClone(byId.get(id) ?? null) },
    normalizeId: (name: string, id: string) => (table(name).has(id) ? id : null),
    replace: async (id: string, doc: any) => { const row = byId.get(id); for (const k of Object.keys(row)) if (!k.startsWith('_')) delete row[k]; Object.assign(row, structuredClone(doc)); },
    delete: async (id: string) => { byId.delete(id); for (const t of tables.values()) t.delete(id); },
    query: (name: string) => {
      const conditions: Array<(d: any) => boolean> = [];
      let desc = false;
      const q: any = {};
      for (const [op, test] of Object.entries(ops)) q[op] = (field: string, value: any) => (conditions.push((d) => test(d[field], value)), q);
      const value = (e: any) => (typeof e === 'function' ? e : () => e);
      const f: any = { field: (field: string) => (d: any) => d[field] };
      for (const [op, test] of Object.entries(ops)) f[op] = (a: any, b: any) => (d: any) => test(value(a)(d), value(b)(d));
      const result = () => { const list = rows(name).filter((d) => conditions.every((c) => c(d))); return desc ? list.reverse() : list; };
      const chain: any = {
        withIndex: (_: string, range?: (q: any) => any) => (range?.(q), chain),
        filter: (p: (q: any) => any) => (conditions.push((d) => !!p(f)(d)), chain),
        order: (o: string) => ((desc = o === 'desc'), chain),
        first: async () => structuredClone(result()[0] ?? null),
        unique: async () => structuredClone(result()[0] ?? null),
        take: async (k: number) => structuredClone(result().slice(0, k)),
        collect: async () => structuredClone(result()),
        async *[Symbol.asyncIterator]() { yield* structuredClone(result()); },
      };
      return chain;
    },
  };
  return { db, rows, load: (name: string, docs: any[]) => [...docs].sort((a, b) => a._creationTime - b._creationTime).forEach((d) => put(name, d)) };
}
