import { describe, expect, it } from 'vitest';
import { makeGame } from './fixtures';

describe('movement, doors and items', () => {
  it('blocks locked doors and auto-unlocks with the key on open', () => {
    const game = makeGame();
    game.run('n'); // hall
    let out = game.run('e');
    expect(out.join('\n')).toContain('locked');
    expect(game.engine.state.player.roomId).toBe('hall');

    game.run('s', 'get key', 'n');
    out = game.run('open east');
    expect(out.join('\n')).toContain('You unlock the iron vault door with brass key');
    expect(out.join('\n')).toContain('You open the iron vault door');
    game.run('e');
    expect(game.engine.state.player.roomId).toBe('vault');
  });

  it('shares door state between both sides', () => {
    const game = makeGame();
    game.run('n', 's', 'get key', 'n', 'open e', 'e'); // into the vault
    game.run('close w');
    expect(game.engine.state.world.doors['vault_door'].closed).toBe(true);
    const out = game.run('w');
    expect(out.join('\n')).toContain('closed');
  });

  it('tracks explored rooms and one-time item pickup', () => {
    const game = makeGame();
    expect(game.engine.state.world.explored).toEqual(['start']);
    game.run('get sword');
    expect(game.engine.state.player.inventory.some((e) => e.itemId === 'rusty_sword')).toBe(true);
    const out = game.run('look');
    expect(out.join('\n')).not.toContain('rusty sword');
    game.run('n');
    expect(game.engine.state.world.explored).toContain('hall');
  });

  it('equips weapons and armor and reflects them in stats', () => {
    const game = makeGame();
    game.run('get sword', 'equip sword');
    const stats = game.events.filter((e) => e.type === 'statsChanged').at(-1)!;
    expect(stats.type === 'statsChanged' && stats.snapshot.attack).toBe(5 + 2);
  });
});
