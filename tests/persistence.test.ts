import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine/engine';
import { MemoryStorage, loadPack, makeGame } from './fixtures';

describe('persistence', () => {
  it('round-trips game state through save/load', () => {
    const storage = new MemoryStorage();
    const game = makeGame({ storage });
    game.run('get key', 'get sword', 'equip sword', 'n', 'w', 'talk elder');
    game.choose('Old Vault');
    game.choose('Accept');
    game.choose('Farewell');
    const out = game.run('save 2');
    expect(out.join('\n')).toContain('saved to slot 2');
    const savedState = JSON.parse(JSON.stringify(game.engine.state));

    // A brand-new engine on the same storage loads the same world.
    const game2 = makeGame({ storage, pack: loadPack('test-mini') });
    game2.run('load 2');
    expect(game2.engine.state.player.roomId).toBe('shrine');
    expect(game2.engine.state.player.inventory).toEqual(savedState.player.inventory);
    expect(game2.engine.state.player.equipment.weapon).toBe('rusty_sword');
    expect(game2.engine.state.quests['q_explore']?.status).toBe('active');
    expect(game2.engine.state.world.explored).toEqual(savedState.world.explored);
  });

  it('never saves transient combat/dialogue state', () => {
    const storage = new MemoryStorage();
    const game = makeGame({ storage });
    game.run('n', 'w', 'talk elder'); // mid-dialogue
    game.engine.save('1');
    const game2 = makeGame({ storage });
    game2.run('load 1');
    expect(game2.engine.state.dialogue).toBeNull();
    expect(game2.engine.state.combat).toBeNull();
  });

  it('blocks manual saving during combat', () => {
    const storage = new MemoryStorage();
    const game = makeGame({ storage, seed: 7 });
    game.run('n', 'n'); // aggro
    const out = game.run('save 1');
    expect(out.join('\n')).toContain('cannot save in the middle of a fight');
    expect(new Engine(loadPack('test-mini'), { storage }).load('1' as never)).toBe(false);
  });

  it('autosaves on quest completion', () => {
    const storage = new MemoryStorage();
    const game = makeGame({ storage });
    game.run('n', 'w', 'talk elder');
    game.choose('Old Vault');
    game.choose('Accept');
    game.choose('Farewell');
    // explore objective: hall counts? No — vault. Complete via shrine-adjacent path:
    game.run('e'); // hall
    game.run('s', 'get key', 'n', 'open e', 'e'); // into vault
    game.run('w', 'w', 'talk elder');
    game.choose('[Complete] The Old Vault');
    const game2 = makeGame({ storage });
    const out = game2.run('load auto');
    expect(out.join('\n')).toContain('loaded from slot auto');
    expect(game2.engine.state.quests['q_explore']?.status).toBe('completed');
  });

  it('reports missing slots', () => {
    const game = makeGame({ storage: new MemoryStorage() });
    const out = game.run('load 3');
    expect(out.join('\n')).toContain('No save found in slot 3');
  });
});
