// Pack validator CLI: `npm run validate -- bfg` (or with no arg: all packs).
// Same validation code path the runtime loader and packs.test.ts use.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { assemblePack, PackError } from '../src/pack/loader';
import { crossRefCheck } from '../src/pack/crossref';
import { PACK_FILE_NAMES, type PackFileName } from '../src/pack/schema';

const packsDir = join(process.cwd(), 'public', 'packs');

export function readRawPack(packId: string): Record<PackFileName, unknown> {
  const dir = join(packsDir, packId);
  const raw = {} as Record<PackFileName, unknown>;
  for (const file of PACK_FILE_NAMES) {
    const path = join(dir, file);
    if (!existsSync(path)) throw new PackError(`${packId}: missing ${file}`);
    try {
      raw[file] = JSON.parse(readFileSync(path, 'utf-8'));
    } catch (e) {
      throw new PackError(`${packId}/${file}: invalid JSON — ${(e as Error).message}`);
    }
  }
  return raw;
}

function validate(packId: string): boolean {
  console.log(`\nValidating pack "${packId}"...`);
  try {
    const pack = assemblePack(readRawPack(packId));
    const { warnings } = crossRefCheck(pack);
    for (const w of warnings) console.warn(`  warn: ${w}`);
    console.log(
      `  OK — ${Object.keys(pack.zones).length} zones, ${Object.keys(pack.rooms).length} rooms, ` +
        `${Object.keys(pack.npcs).length} NPCs, ${Object.keys(pack.items).length} items, ` +
        `${Object.keys(pack.quests).length} quests, ${Object.keys(pack.abilities).length} abilities` +
        (warnings.length ? ` (${warnings.length} warnings)` : ''),
    );
    return true;
  } catch (e) {
    console.error(`  FAILED: ${(e as Error).message}`);
    return false;
  }
}

const targets = process.argv.slice(2);
const packIds = targets.length ? targets : readdirSync(packsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
if (!packIds.length) {
  console.error('No packs found under public/packs');
  process.exit(1);
}
const allOk = packIds.map(validate).every(Boolean);
process.exit(allOk ? 0 : 1);
