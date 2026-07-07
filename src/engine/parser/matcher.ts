// Fuzzy resolution of a typed noun phrase ("flesh", "brass key") against
// the things in scope. Tiers: exact name -> name prefix -> word prefix ->
// substring. First tier with hits wins; >1 hit in that tier = ambiguous.

export interface Candidate<T> {
  key: T;
  names: string[]; // display name + aliases
  display: string;
}

export type MatchResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'none' | 'ambiguous'; options: string[] };

export function resolveTarget<T>(query: string, candidates: Candidate<T>[]): MatchResult<T> {
  const q = query.trim().toLowerCase();
  if (!q) return { ok: false, reason: 'none', options: [] };

  const tiers: ((name: string) => boolean)[] = [
    (name) => name === q,
    (name) => name.startsWith(q),
    (name) => name.split(/\s+/).some((word) => word.startsWith(q)),
    (name) => name.includes(q),
  ];

  for (const test of tiers) {
    const hits = candidates.filter((c) => c.names.some((n) => test(n.toLowerCase())));
    if (hits.length === 1) return { ok: true, value: hits[0].key };
    if (hits.length > 1) {
      // Multiple instances of the same thing (e.g. two rats) are not ambiguous.
      const distinct = new Set(hits.map((c) => c.display));
      if (distinct.size === 1) return { ok: true, value: hits[0].key };
      return { ok: false, reason: 'ambiguous', options: [...distinct] };
    }
  }
  return { ok: false, reason: 'none', options: [] };
}
