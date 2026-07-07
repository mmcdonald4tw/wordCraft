import { describe, expect, it } from 'vitest';
import { makeGame, type TestGame } from './fixtures';
import { loadPack } from './fixtures';

// Golden-path guard for the BFG pack's critical story spine: if a content
// edit breaks quest gating or the village -> cave teleport, this fails.
function fight(game: TestGame): void {
  // Make combat outcome seed-proof: this test guards story flow, not balance.
  game.engine.state.player.hp = 500;
  for (let i = 0; i < 300 && game.engine.state.combat; i++) game.engine.tick();
  expect(game.engine.state.combat).toBeNull();
}

describe('BFG story spine', () => {
  it('plays from the dormitory to the cave hub', () => {
    const game = makeGame({ pack: loadPack('bfg'), seed: 12345 });

    // The Witching Hour: accept from Winnie, explore the street, turn in.
    game.run('talk winnie');
    game.choose('[Quest] The Witching Hour');
    game.choose('Accept');
    game.choose('Farewell');
    game.run('get key', 'open east', 'e', 's');
    expect(game.engine.state.player.roomId).toBe('village_street');
    game.run('n', 'w', 'talk winnie');
    game.choose('[Complete] The Witching Hour');
    expect(game.engine.state.quests['witching_hour']?.status).toBe('completed');

    // Snatched!: accept, survive the alley, meet the stranger in the lane.
    game.choose('[Quest] Snatched!');
    game.choose('Accept');
    game.choose('Farewell');
    game.run('e', 's', 'e'); // dark alley — gutter rats aggro
    fight(game);
    game.run('w', 's', 'talk bfg');
    game.choose('[Complete] Snatched!');
    expect(game.engine.state.quests['snatched']?.status).toBe('completed');
    game.choose('Farewell');

    // The teleport branch only unlocks after the quest is done — no soft-lock.
    game.run('talk bfg');
    game.choose('take me with you');
    game.choose('Hold on tight');
    expect(game.engine.state.player.roomId).toBe('cave_main');
    expect(game.engine.state.world.flags['snatched_away']).toBe(true);

    // Cave hub: fetch quest against the respawning snozzcumber patch.
    game.run('talk bfg');
    game.choose('[Quest] Snozzcumber Supper');
    game.choose('Accept');
    game.choose('Farewell');
    game.run('w', 'get snozzcumber', 'get snozzcumber', 'get snozzcumber', 'e', 'talk bfg');
    game.choose('[Complete] Snozzcumber Supper');
    expect(game.engine.state.quests['snozzcumber_supper']?.status).toBe('completed');
    game.choose('Farewell');

    // The hub offers a shop and a heal service.
    const out = game.run('list');
    expect(out.join('\n')).toContain('frobscottle');
    game.run('talk bfg');
    expect(game.options().some((t) => t.includes('guineas)'))).toBe(true);
  });
});
