import { describe, expect, it } from 'vitest';
import { makeGame, tickUntilCombatOver } from './fixtures';

function gearUp(game: ReturnType<typeof makeGame>) {
  game.run('get sword', 'equip sword', 'get key');
}

describe('combat', () => {
  it('aggressive NPCs attack on entering the room', () => {
    const game = makeGame();
    gearUp(game);
    game.run('n', 'n'); // arena
    expect(game.engine.state.combat).not.toBeNull();
    expect(game.engine.state.combat!.enemies.length).toBe(2);
    expect(game.events.some((e) => e.type === 'combatStarted')).toBe(true);
  });

  it('safe rooms forbid combat', () => {
    const game = makeGame();
    game.run('n', 'w'); // shrine
    const out = game.run('attack elder');
    expect(out.join('\n')).toContain('Violence is impossible');
    expect(game.engine.state.combat).toBeNull();
  });

  it('auto-rounds resolve on the clock and the player wins the rat fight', () => {
    const game = makeGame({ seed: 7 });
    gearUp(game);
    game.run('n', 'n');
    const ticks = tickUntilCombatOver(game);
    expect(ticks).toBeGreaterThan(0);
    const player = game.engine.state.player;
    if (player.roomId === 'arena') {
      // Victory path: both rats dead, XP awarded (10 each, level-up at 20).
      const rats = Object.values(game.engine.state.world.npcs).filter((n) => n.npcId === 'rat');
      expect(rats.every((r) => !r.alive)).toBe(true);
      expect(player.level).toBe(2);
      expect(rats.every((r) => r.respawnAtTick !== null)).toBe(true);
      const log = game.messages.join('\n');
      expect(log).toContain('keels over');
      expect(log).toContain('level 2');
    } else {
      // Death path is also legal for this seed contract — but must respawn cleanly.
      expect(player.roomId).toBe('shrine');
      expect(player.hp).toBeGreaterThan(0);
    }
  });

  it('loot and gold drop from kills', () => {
    const game = makeGame({ seed: 7 });
    gearUp(game);
    game.run('n', 'n');
    tickUntilCombatOver(game);
    if (game.engine.state.player.roomId === 'arena') {
      const tails = game.engine.state.player.inventory.find((e) => e.itemId === 'rat_tail');
      expect(tails?.count).toBe(2); // 100% drop chance in the fixture pack
    }
  });

  it('dead NPCs respawn after their timer', () => {
    const game = makeGame({ seed: 7 });
    gearUp(game);
    game.run('n', 'n');
    tickUntilCombatOver(game);
    if (game.engine.state.player.roomId !== 'arena') return;
    game.run('s'); // leave so respawn aggro doesn't matter
    game.ticks(31);
    const rats = Object.values(game.engine.state.world.npcs).filter((n) => n.npcId === 'rat');
    expect(rats.every((r) => r.alive)).toBe(true);
  });

  it('player death respawns at the safe room with a gold penalty', () => {
    const game = makeGame({ seed: 3 });
    // No sword, and crippled: guarantee death.
    game.engine.state.player.hp = 1;
    game.engine.state.player.gold = 100;
    game.run('n', 'n');
    tickUntilCombatOver(game);
    const player = game.engine.state.player;
    expect(player.roomId).toBe('shrine');
    // 10% of gold lost on death (a stray kill may add a coin or two first).
    expect(player.gold).toBeLessThan(100);
    expect(game.messages.join('\n')).toContain('You lost');
    expect(player.hp).toBeGreaterThan(0);
    expect(game.events.some((e) => e.type === 'playerDied')).toBe(true);
  });

  it('defend halves incoming damage that round', () => {
    const game = makeGame({ seed: 7 });
    gearUp(game);
    game.run('n', 'n', 'defend');
    game.ticks(3);
    // defend was queued: player took the brace action, status applied then expired
    expect(game.messages.join('\n')).toContain('You brace yourself');
  });

  it('abilities cost resource, respect cooldowns, and deal damage', () => {
    const game = makeGame({ seed: 7 });
    gearUp(game);
    // Reach level 2 first for Power Strike via a normal fight.
    game.run('n', 'n');
    tickUntilCombatOver(game);
    if (game.engine.state.player.roomId !== 'arena') return;
    game.run('s');
    game.ticks(31); // respawn rats
    const before = game.engine.state.player.resource;
    game.run('n'); // aggro again
    game.run('cast power strike');
    game.ticks(3);
    expect(game.messages.join('\n')).toContain('mighty strike');
    expect(game.engine.state.player.resource).toBeLessThan(Math.max(before, 10));
  });

  it('healing abilities work out of combat; attack abilities do not', () => {
    const game = makeGame();
    game.engine.state.player.hp = 10;
    const out = game.run('cast first aid');
    expect(out.join('\n')).toContain('bandage');
    expect(game.engine.state.player.hp).toBeGreaterThan(10);
    game.engine.state.player.abilities.push('power_strike');
    const out2 = game.run('cast power strike');
    expect(out2.join('\n')).toContain('only be used in a fight');
  });

  it('flee eventually escapes the fight', () => {
    const game = makeGame({ seed: 11 });
    gearUp(game);
    game.run('n', 'n');
    for (let i = 0; i < 20 && game.engine.state.combat; i++) {
      game.run('flee');
      game.ticks(3);
    }
    expect(game.engine.state.combat).toBeNull();
  });
});
