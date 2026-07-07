import { describe, expect, it } from 'vitest';
import { resolveTarget } from '../src/engine/parser/matcher';
import { makeGame } from './fixtures';

describe('parser', () => {
  it('rejects unknown commands with the (overridable) error string', () => {
    const game = makeGame();
    const out = game.run('frobnicate wildly');
    expect(out.join('\n')).toContain("You can't do that here");
  });

  it('supports direction shortcuts and aliases', () => {
    const game = makeGame();
    game.run('n');
    expect(game.engine.state.player.roomId).toBe('hall');
    game.run('south');
    expect(game.engine.state.player.roomId).toBe('start');
    const out = game.run('l');
    expect(out.join('\n')).toContain('Dusty Cell');
  });

  it('uses the pack welcome string override', () => {
    const game = makeGame();
    expect(game.messages.join('\n')).toContain('Welcome to the Test Dungeon, Tester!');
  });
});

describe('target matcher', () => {
  const candidates = [
    { key: 'a', names: ['brass key'], display: 'brass key' },
    { key: 'b', names: ['rusty sword', 'sword'], display: 'rusty sword' },
    { key: 'c', names: ['the Fleshlumpeater', 'fleshlumpeater', 'giant'], display: 'the Fleshlumpeater' },
  ];

  it('matches exact, prefix, word-prefix and substring tiers', () => {
    expect(resolveTarget('sword', candidates)).toEqual({ ok: true, value: 'b' });
    expect(resolveTarget('brass', candidates)).toEqual({ ok: true, value: 'a' });
    expect(resolveTarget('flesh', candidates)).toEqual({ ok: true, value: 'c' });
    expect(resolveTarget('lumpeater', candidates)).toEqual({ ok: true, value: 'c' });
  });

  it('reports ambiguity across distinct things only', () => {
    const dupes = [
      { key: '1', names: ['a giant rat'], display: 'a giant rat' },
      { key: '2', names: ['a giant rat'], display: 'a giant rat' },
    ];
    expect(resolveTarget('rat', dupes)).toEqual({ ok: true, value: '1' });
    const distinct = [...dupes, { key: '3', names: ['a giant crow'], display: 'a giant crow' }];
    const result = resolveTarget('giant', distinct);
    expect(result.ok).toBe(false);
  });

  it('returns none for garbage', () => {
    expect(resolveTarget('zzz', candidates).ok).toBe(false);
  });
});
