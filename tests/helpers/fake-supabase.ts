import { vi } from "vitest";

export type ScriptResult = {
  data?: unknown;
  error?: { message: string } | null;
  count?: number | null;
};

export type DbCall = { table: string; method: string; args: unknown[] };

type Chain = PromiseLike<ScriptResult> & {
  select: (...args: unknown[]) => Chain;
  insert: (...args: unknown[]) => Chain;
  update: (...args: unknown[]) => Chain;
  upsert: (...args: unknown[]) => Chain;
  delete: (...args: unknown[]) => Chain;
  eq: (...args: unknown[]) => Chain;
  neq: (...args: unknown[]) => Chain;
  in: (...args: unknown[]) => Chain;
  not: (...args: unknown[]) => Chain;
  is: (...args: unknown[]) => Chain;
  or: (...args: unknown[]) => Chain;
  ilike: (...args: unknown[]) => Chain;
  match: (...args: unknown[]) => Chain;
  gte: (...args: unknown[]) => Chain;
  lte: (...args: unknown[]) => Chain;
  order: (...args: unknown[]) => Chain;
  limit: (...args: unknown[]) => Chain;
  range: (...args: unknown[]) => Chain;
  single: (...args: unknown[]) => Chain;
  maybeSingle: (...args: unknown[]) => Chain;
};

export interface FakeSupabase {
  from(table: string): Chain;
  auth: {
    admin: {
      createUser: ReturnType<typeof vi.fn>;
      deleteUser: ReturnType<typeof vi.fn>;
    };
  };
  calls: DbCall[];
  callsFor(table: string, method?: string): DbCall[];
}

/**
 * A fake Supabase service-role client.
 *
 * - Every chainable method (select/eq/single/...) records the call in `calls`
 *   and returns another awaitable chain, so any query shape can be awaited.
 * - Awaiting the chain resolves with the scripted result for that table.
 * - `scripts` maps a table to either one result (reused forever) or an array
 *   consumed one entry per await (for routes that hit the same table twice).
 */
export function createFakeSupabase(
  scripts: Record<string, ScriptResult | ScriptResult[]> = {}
): FakeSupabase {
  const calls: DbCall[] = [];
  const cursors = new Map<string, number>();

  function resolveResult(table: string): ScriptResult {
    const entry = scripts[table];
    if (entry === undefined) return { data: null, error: null };
    if (Array.isArray(entry)) {
      if (entry.length === 0) return { data: null, error: null };
      const index = cursors.get(table) ?? 0;
      cursors.set(table, index + 1);
      return entry[Math.min(index, entry.length - 1)];
    }
    return entry;
  }

  function makeChain(table: string): Chain {
    const store = {
      then(
        onFulfilled?: (value: ScriptResult) => unknown,
        onRejected?: (reason: unknown) => unknown
      ) {
        return Promise.resolve(resolveResult(table)).then(onFulfilled, onRejected);
      },
    };

    const proxy = new Proxy(store as object, {
      get(target, prop, receiver) {
        if (prop === "then") return (target as typeof store).then;
        if (typeof prop === "symbol") return Reflect.get(target, prop, receiver);
        return (...args: unknown[]) => {
          calls.push({ table, method: prop, args });
          return makeChain(table);
        };
      },
    });

    return proxy as unknown as Chain;
  }

  const fake: FakeSupabase = {
    from: (table: string) => makeChain(table),
    auth: {
      admin: {
        createUser: vi.fn(async () => ({
          data: { user: { id: "auth-user-1" } },
          error: null,
        })),
        deleteUser: vi.fn(async () => ({ error: null })),
      },
    },
    calls,
    callsFor: (table: string, method?: string) =>
      calls.filter(
        (call) => call.table === table && (!method || call.method === method)
      ),
  };

  return fake;
}
