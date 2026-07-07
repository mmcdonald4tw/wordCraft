import type { Pack } from '../pack/schema';
import { EventBus } from './events';
import { SaveManager, SAVE_SLOTS, type SaveSlot, type StorageLike } from './persistence';
import { Rng } from './rng';
import { emitSnapshots } from './snapshots';
import { newGameState, type Ctx, type GameState } from './state';
import { playerEffectiveStats } from './stats';
import { say, sayT } from './strings';
import { executeInput, type ExtraCommands } from './parser/parser';
import { combatTick, startCombat } from './systems/combat';
import { wireDialogueCallbacks } from './systems/dialogue';
import { describeRoom, moveTo } from './systems/movement';
import { regenTick, respawnTick } from './systems/respawn';

export interface EngineOptions {
  seed?: number;
  storage?: StorageLike; // omit for headless tests without save/load
}

/**
 * The facade the UI (and tests) talk to. Owns the immutable pack, the mutable
 * GameState, the event bus, and the RNG. No DOM, no timers — the host calls
 * tick() (see clock.ts) and execute() and renders emitted events.
 */
export class Engine {
  readonly bus = new EventBus();
  state: GameState;
  private rng: Rng;
  private saves: SaveManager | null;
  private extraCommands: ExtraCommands;

  constructor(
    readonly pack: Pack,
    options: EngineOptions = {},
  ) {
    this.state = newGameState(pack, options.seed ?? (Date.now() & 0xffffffff));
    this.rng = new Rng(this.state.rng);
    this.saves = options.storage ? new SaveManager(options.storage, pack.manifest.id) : null;
    wireDialogueCallbacks(moveTo, (ctx, iids) => startCombat(ctx, iids));
    this.extraCommands = this.buildExtraCommands();
    this.bus.on((event) => {
      if (event.type === 'autosavePoint') this.autosave();
    });
  }

  get ctx(): Ctx {
    return { pack: this.pack, state: this.state, bus: this.bus, rng: this.rng };
  }

  /** Kick off a fresh or loaded game: welcome text, room, panels. */
  start(): void {
    sayT(this.ctx, 'system', 'welcome');
    if (this.saves?.load('auto')) {
      say(this.ctx, 'system', "(An autosave exists — type 'load auto' to continue it.)");
    }
    say(this.ctx, 'system', "Type 'help' for commands.");
    describeRoom(this.ctx);
    emitSnapshots(this.ctx);
  }

  execute(input: string): void {
    executeInput(this.ctx, input, this.extraCommands);
    emitSnapshots(this.ctx);
  }

  /** One game tick = one second. The host clock calls this. */
  tick(): void {
    const ctx = this.ctx;
    this.state.tick += 1;
    combatTick(ctx);
    if (!this.state.combat) {
      const stats = playerEffectiveStats(ctx);
      regenTick(ctx, stats.maxHp, stats.maxResource);
      this.ambientTick(ctx);
    }
    respawnTick(ctx);
    emitSnapshots(ctx);
  }

  private ambientTick(ctx: Ctx): void {
    const zone = this.pack.zones[this.pack.rooms[this.state.player.roomId].zoneId];
    if (zone.ambientMessages.length && this.rng.chance(0.02)) {
      say(ctx, 'flavor', this.rng.pick(zone.ambientMessages));
    }
  }

  // ------------------------------------------------------- save / load ----

  private syncRngToState(): void {
    this.state.rng = this.rng.state;
  }

  save(slot: SaveSlot): boolean {
    if (!this.saves) return false;
    this.syncRngToState();
    this.saves.save(this.state, slot, this.pack.manifest.player.name);
    return true;
  }

  load(slot: SaveSlot): boolean {
    const loaded = this.saves?.load(slot);
    if (!loaded) return false;
    this.state = loaded;
    this.rng.state = loaded.rng;
    this.bus.emit({ type: 'gameLoaded', packName: this.pack.manifest.name });
    describeRoom(this.ctx);
    emitSnapshots(this.ctx);
    return true;
  }

  private autosave(): void {
    if (this.saves) this.save('auto');
  }

  private buildExtraCommands(): ExtraCommands {
    const asSlot = (args: string[]): SaveSlot => {
      const raw = (args[0] ?? '1').toLowerCase();
      return (SAVE_SLOTS as readonly string[]).includes(raw) ? (raw as SaveSlot) : '1';
    };
    return {
      save: (ctx, args) => {
        if (ctx.state.combat) {
          sayT(ctx, 'error', 'saveInCombat');
          return;
        }
        const slot = asSlot(args);
        if (this.save(slot)) sayT(ctx, 'system', 'saveDone', { slot });
        else say(ctx, 'error', 'Saving is not available here.');
      },
      load: (ctx, args) => {
        const slot = asSlot(args);
        if (!this.load(slot)) sayT(ctx, 'error', 'loadMissing', { slot });
        else sayT(this.ctx, 'system', 'loadDone', { slot });
      },
      saves: (ctx) => {
        const metas = this.saves?.list() ?? [];
        if (!metas.length) {
          say(ctx, 'system', 'No saves yet.');
          return;
        }
        for (const meta of metas) {
          say(ctx, 'system', `  slot ${meta.slot}: ${meta.playerName}, level ${meta.level} — ${new Date(meta.savedAt).toLocaleString()}`);
        }
      },
    };
  }
}
