import { z } from 'zod';
import {
  PACK_FILE_NAMES,
  packFileSchemas,
  type Manifest,
  type Pack,
  type PackFileName,
} from './schema';
import { crossRefCheck } from './crossref';

export class PackError extends Error {
  constructor(
    message: string,
    public readonly issues: string[] = [],
  ) {
    super(issues.length ? `${message}\n  - ${issues.join('\n  - ')}` : message);
    this.name = 'PackError';
  }
}

function indexById<T extends { id: string }>(file: string, entries: T[]): Record<string, T> {
  const map: Record<string, T> = {};
  for (const entry of entries) {
    if (map[entry.id]) throw new PackError(`${file}: duplicate id "${entry.id}"`);
    map[entry.id] = entry;
  }
  return map;
}

function formatZodError(file: string, error: z.ZodError): string[] {
  return error.issues.map((i) => `${file} at ${i.path.join('.') || '(root)'}: ${i.message}`);
}

/**
 * Assemble raw parsed-JSON file contents into a validated, deep-frozen Pack.
 * Throws PackError with precise issues on shape or cross-reference failures.
 */
export function assemblePack(raw: Record<PackFileName, unknown>): Pack {
  const parsed: Partial<Record<PackFileName, unknown>> = {};
  const issues: string[] = [];
  for (const file of PACK_FILE_NAMES) {
    const result = packFileSchemas[file].safeParse(raw[file]);
    if (result.success) parsed[file] = result.data;
    else issues.push(...formatZodError(file, result.error));
  }
  if (issues.length) throw new PackError('Pack failed schema validation', issues);

  const pack: Pack = {
    manifest: parsed['manifest.json'] as Manifest,
    zones: indexById('zones.json', parsed['zones.json'] as { id: string }[] as never),
    rooms: indexById('rooms.json', parsed['rooms.json'] as never),
    items: indexById('items.json', parsed['items.json'] as never),
    npcs: indexById('npcs.json', parsed['npcs.json'] as never),
    dialogues: indexById('dialogue.json', parsed['dialogue.json'] as never),
    quests: indexById('quests.json', parsed['quests.json'] as never),
    abilities: indexById('abilities.json', parsed['abilities.json'] as never),
  };

  const { errors } = crossRefCheck(pack);
  if (errors.length) throw new PackError('Pack failed cross-reference validation', errors);

  return deepFreeze(pack);
}

/** Fetch a pack's files over HTTP (browser runtime). baseUrl e.g. "packs/bfg". */
export async function loadPackFromUrl(baseUrl: string): Promise<Pack> {
  const raw = {} as Record<PackFileName, unknown>;
  await Promise.all(
    PACK_FILE_NAMES.map(async (file) => {
      const res = await fetch(`${baseUrl}/${file}`);
      if (!res.ok) throw new PackError(`Failed to fetch ${baseUrl}/${file}: HTTP ${res.status}`);
      raw[file] = await res.json();
    }),
  );
  return assemblePack(raw);
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const value of Object.values(obj)) deepFreeze(value);
  }
  return obj;
}
