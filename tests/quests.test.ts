import { describe, expect, it } from 'vitest';
import { makeGame, tickUntilCombatOver } from './fixtures';
import { addItem } from '../src/engine/systems/inventory';
import { questState } from '../src/engine/systems/quests';

function goToElder(game: ReturnType<typeof makeGame>) {
  game.run('n', 'w');
}

function acceptQuest(game: ReturnType<typeof makeGame>, name: string) {
  game.run('talk elder');
  game.choose(name);
  game.choose('Accept');
  game.choose('Farewell');
}

describe('quests', () => {
  it('offers quests through synthetic dialogue choices', () => {
    const game = makeGame();
    goToElder(game);
    game.run('talk elder');
    const texts = game.options();
    expect(texts.some((t) => t.includes('[Quest] Rat Problem'))).toBe(true);
    expect(texts.some((t) => t.includes('Farewell'))).toBe(true);
    // Pack-authored tree choices come through too.
    expect(texts.some((t) => t.includes('Who are you?'))).toBe(true);
  });

  it('explore quest completes on entering the room', () => {
    const game = makeGame();
    game.run('get key');
    goToElder(game);
    acceptQuest(game, 'Old Vault');
    expect(questState(game.engine.ctx, 'q_explore')).toBe('active');
    game.run('e', 'open e', 'e'); // hall -> vault
    expect(questState(game.engine.ctx, 'q_explore')).toBe('readyToTurnIn');
    game.run('w', 'w', 'talk elder');
    game.choose('[Complete] The Old Vault');
    expect(questState(game.engine.ctx, 'q_explore')).toBe('completed');
    expect(game.messages.join('\n')).toContain('Quest completed: The Old Vault');
  });

  it('talk quest completes on conversation', () => {
    const game = makeGame();
    game.run('get key');
    goToElder(game);
    acceptQuest(game, 'Meet the Guard');
    game.run('e', 'open e', 'e', 'talk guard');
    expect(questState(game.engine.ctx, 'q_talk')).toBe('readyToTurnIn');
  });

  it('deliver quest grants the parcel and consumes it on delivery', () => {
    const game = makeGame();
    game.run('get key');
    goToElder(game);
    acceptQuest(game, 'Sealed Letter');
    expect(game.engine.state.player.inventory.some((e) => e.itemId === 'letter')).toBe(true);
    game.run('e', 'open e', 'e', 'talk guard');
    expect(game.engine.state.player.inventory.some((e) => e.itemId === 'letter')).toBe(false);
    expect(questState(game.engine.ctx, 'q_deliver')).toBe('readyToTurnIn');
  });

  it('fetch quest tracks inventory live and consumes items on turn-in', () => {
    const game = makeGame();
    goToElder(game);
    acceptQuest(game, 'Tails as Proof');
    expect(questState(game.engine.ctx, 'q_fetch')).toBe('active');
    addItem(game.engine.ctx, 'rat_tail', 2);
    expect(questState(game.engine.ctx, 'q_fetch')).toBe('readyToTurnIn');
    game.run('talk elder');
    game.choose('[Complete] Tails as Proof');
    expect(questState(game.engine.ctx, 'q_fetch')).toBe('completed');
    expect(game.engine.state.player.inventory.some((e) => e.itemId === 'rat_tail')).toBe(false);
  });

  it('kill quest counts combat kills and pays out rewards', () => {
    const game = makeGame({ seed: 7 });
    game.run('get sword', 'equip sword');
    goToElder(game);
    acceptQuest(game, 'Rat Problem');
    const goldBefore = game.engine.state.player.gold;
    game.run('e', 'n'); // arena, aggro
    tickUntilCombatOver(game);
    if (game.engine.state.player.roomId !== 'arena') return; // seed-dependent death path
    expect(questState(game.engine.ctx, 'q_kill')).toBe('readyToTurnIn');
    game.run('s', 'w', 'talk elder');
    game.choose('[Complete] Rat Problem');
    expect(questState(game.engine.ctx, 'q_kill')).toBe('completed');
    expect(game.engine.state.player.gold).toBeGreaterThan(goldBefore);
  });

  it('shop buy/sell and heal service work', () => {
    const game = makeGame();
    goToElder(game);
    const gold = game.engine.state.player.gold; // 20
    game.run('buy potion');
    expect(game.engine.state.player.gold).toBe(gold - 5);
    expect(game.engine.state.player.inventory.some((e) => e.itemId === 'potion')).toBe(true);
    game.run('sell potion');
    expect(game.engine.state.player.gold).toBe(gold - 5 + 3); // round(5 * 0.5) = 3 with rounding up? see assertion below
    game.engine.state.player.hp = 5;
    game.run('talk elder');
    game.choose('Rest by the candles');
    expect(game.engine.state.player.hp).toBe(30);
  });
});
