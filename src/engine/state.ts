import type { Pack, StatusId } from '../pack/schema';
import { Rng } from './rng';

// ---------------------------------------------------------------------------
// GameState is ALL mutable game data as one plain, JSON-serializable object.
// The Pack is immutable and never saved — a save file is GameState + pack id.
// ---------------------------------------------------------------------------

export const SAVE_SCHEMA_VERSION = 1;

export interface ActiveStatus {
  status: StatusId;
  duration: number; // combat rounds remaining
  potency: number;
}

export interface NpcInstance {
  iid: string; // "roomId#npcId#index"
  npcId: string;
  roomId: string; // home room (NPCs don't move)
  hp: number;
  alive: boolean;
  respawnAtTick: number | null; // when dead: game tick to respawn at, null = never
}

export type QueuedAction =
  | { kind: 'attack' }
  | { kind: 'defend' }
  | { kind: 'flee' }
  | { kind: 'useItem'; itemId: string }
  | { kind: 'cast'; abilityId: string };

export interface CombatEnemy {
  iid: string;
  statuses: ActiveStatus[];
  cooldowns: Record<string, number>; // abilityId -> rounds remaining
}

export interface CombatState {
  enemies: CombatEnemy[];
  targetIid: string;
  queued: QueuedAction | null;
  cooldowns: Record<string, number>; // player ability cooldowns
  ticksUntilRound: number;
}

export type DialogueOption =
  | { kind: 'tree'; nodeId: string; index: number }
  | { kind: 'offerQuest'; questId: string }
  | { kind: 'acceptQuest'; questId: string }
  | { kind: 'declineQuest' }
  | { kind: 'turnInQuest'; questId: string }
  | { kind: 'service'; index: number }
  | { kind: 'shop' }
  | { kind: 'farewell' };

export interface DialogueState {
  iid: string;
  npcId: string;
  options: { text: string; option: DialogueOption }[];
}

export interface QuestProgress {
  status: 'active' | 'completed';
  counters: number[]; // one per objective (kill counts, 0/1 for explore/talk/deliver)
}

export interface GameState {
  saveSchemaVersion: number;
  packId: string;
  packVersion: string;
  rng: number; // Rng state word
  tick: number;
  player: {
    roomId: string;
    hp: number;
    resource: number;
    level: number;
    xp: number;
    gold: number;
    inventory: { itemId: string; count: number }[];
    equipment: { weapon: string | null; armor: string | null };
    abilities: string[];
    statuses: ActiveStatus[];
  };
  world: {
    doors: Record<string, { closed: boolean; locked: boolean }>;
    takenItems: string[]; // "roomId/itemId" for one-time room items picked up
    npcs: Record<string, NpcInstance>;
    flags: Record<string, boolean>;
    explored: string[];
  };
  quests: Record<string, QuestProgress>; // absent key = not yet accepted
  // Transient: both are cleared before saving (no saving mid-fight/mid-chat).
  combat: CombatState | null;
  dialogue: DialogueState | null;
}

/** The bundle every command handler and system operates on. */
export interface Ctx {
  pack: Pack;
  state: GameState;
  bus: import('./events').EventBus;
  rng: Rng;
}

export function makeNpcInstances(pack: Pack): Record<string, NpcInstance> {
  const npcs: Record<string, NpcInstance> = {};
  for (const room of Object.values(pack.rooms)) {
    for (const spawn of room.spawns) {
      const npc = pack.npcs[spawn.npcId];
      for (let i = 0; i < spawn.count; i++) {
        const iid = `${room.id}#${spawn.npcId}#${i}`;
        npcs[iid] = {
          iid,
          npcId: spawn.npcId,
          roomId: room.id,
          hp: npc.stats.maxHp,
          alive: true,
          respawnAtTick: null,
        };
      }
    }
  }
  return npcs;
}

export function newGameState(pack: Pack, seed: number): GameState {
  const m = pack.manifest;
  const doors: GameState['world']['doors'] = {};
  for (const room of Object.values(pack.rooms)) {
    for (const exit of Object.values(room.exits)) {
      if (exit?.door) {
        doors[exit.door.id] = { closed: exit.door.closed, locked: exit.door.locked };
      }
    }
  }
  return {
    saveSchemaVersion: SAVE_SCHEMA_VERSION,
    packId: m.id,
    packVersion: m.version,
    rng: seed >>> 0,
    tick: 0,
    player: {
      roomId: m.startRoomId,
      hp: m.player.baseStats.maxHp,
      resource: m.player.baseStats.maxResource,
      level: 1,
      xp: 0,
      gold: m.player.startingGold,
      inventory: m.player.startingItems.map((itemId) => ({ itemId, count: 1 })),
      equipment: { weapon: null, armor: null },
      abilities: [...m.player.startingAbilities],
      statuses: [],
    },
    world: {
      doors,
      takenItems: [],
      npcs: makeNpcInstances(pack),
      flags: {},
      explored: [m.startRoomId],
    },
    quests: {},
    combat: null,
    dialogue: null,
  };
}
