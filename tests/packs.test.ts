import { describe, expect, it } from 'vitest';
import { crossRefCheck } from '../src/pack/crossref';
import { listPackIds, loadPack } from './fixtures';

// Content CI: every pack shipped under public/packs must assemble cleanly
// (schema + cross-reference errors throw) — a broken content edit fails here.
describe('shipped packs', () => {
  for (const packId of listPackIds()) {
    it(`pack "${packId}" is valid`, () => {
      const pack = loadPack(packId);
      expect(pack.manifest.id).toBe(packId);
      const { errors, warnings } = crossRefCheck(pack);
      expect(errors).toEqual([]);
      // Warnings are advisory but shipped packs should be clean.
      expect(warnings).toEqual([]);
    });
  }

  it('rejects a pack with a broken reference', () => {
    const pack = loadPack('test-mini');
    const broken = JSON.parse(JSON.stringify(pack)) as typeof pack;
    broken.rooms['start'].exits.n!.to = 'nonexistent_room';
    const { errors } = crossRefCheck(broken);
    expect(errors.some((e) => e.includes('nonexistent_room'))).toBe(true);
  });
});
