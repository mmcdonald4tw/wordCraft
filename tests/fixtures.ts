import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Engine } from '../src/engine/engine';
import type { GameEvent } from '../src/engine/events';
import type { StorageLike } from '../src/engine/persistence';
import { assemblePack } from '../src/pack/loader';
import { PACK_FILE_NAMES, type Pack, type PackFileName } from '../src/pack/schema';

const packsDir = join(process.cwd(), 'public', 'packs');

export function listPackIds(): string[] {
  return readdirSync(packsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

export function loadPack(packId: string): Pack {
  const raw = {} as Record<PackFileName, unknown>;
  for (const file of PACK_FILE_NAMES) {
    raw[file] = JSON.parse(readFileSync(join(packsDir, packId, file), 'utf-8'));
  }
  return assemblePack(raw);
}

export class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export interface TestGame {
  engine: Engine;
  messages: string[]; // every terminal line emitted, in order
  events: GameEvent[];
  /** Execute commands; returns the messages emitted by just these commands. */
  run(...commands: string[]): string[];
  /** Advance the clock n ticks. */
  ticks(n: number): void;
  /** Current dialogue option texts. */
  options(): string[];
  /** Pick the dialogue option whose text matches. Throws if absent. */
  choose(match: string | RegExp): void;
}

export function makeGame(opts: { seed?: number; storage?: StorageLike; pack?: Pack } = {}): TestGame {
  const pack = opts.pack ?? loadPack('test-mini');
  const engine = new Engine(pack, { seed: opts.seed ?? 42, storage: opts.storage });
  const messages: string[] = [];
  const events: GameEvent[] = [];
  engine.bus.on((event) => {
    events.push(event);
    if (event.type === 'message') messages.push(event.text);
  });
  engine.start();
  return {
    engine,
    messages,
    events,
    run(...commands) {
      const before = messages.length;
      for (const command of commands) engine.execute(command);
      return messages.slice(before);
    },
    ticks(n) {
      for (let i = 0; i < n; i++) engine.tick();
    },
    options() {
      return engine.state.dialogue?.options.map((o) => o.text) ?? [];
    },
    choose(match) {
      const texts = this.options();
      const index = texts.findIndex((text) =>
        typeof match === 'string' ? text.toLowerCase().includes(match.toLowerCase()) : match.test(text),
      );
      if (index < 0) throw new Error(`No dialogue option matching ${match} in [${texts.join(' | ')}]`);
      engine.execute(String(index + 1));
    },
  };
}

/** Tick until combat ends (or the limit trips). Returns ticks spent. */
export function tickUntilCombatOver(game: TestGame, maxTicks = 120): number {
  for (let i = 0; i < maxTicks; i++) {
    if (!game.engine.state.combat) return i;
    game.engine.tick();
  }
  throw new Error('Combat did not end within the tick limit');
}
