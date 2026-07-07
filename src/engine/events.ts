import type { Direction, StatusId } from '../pack/schema';

// ---------------------------------------------------------------------------
// The engine communicates with the outside world (UI, tests) exclusively by
// emitting GameEvents on this bus. No DOM, no timers — headless-testable.
// Snapshots carry ready-to-display data so the UI never digs into GameState.
// ---------------------------------------------------------------------------

export type MessageKind = 'room' | 'combat' | 'dialogue' | 'system' | 'error' | 'flavor' | 'echo';

export interface StatsSnapshot {
  name: string;
  level: number;
  xp: number;
  xpToNext: number | null; // null at level cap
  hp: number;
  maxHp: number;
  resource: number;
  maxResource: number;
  attack: number;
  defense: number;
  speed: number;
  gold: number;
  statuses: { status: StatusId; duration: number }[];
  terminology: { currency: string; resource: string; xp: string };
}

export interface InventoryEntry {
  itemId: string;
  name: string;
  count: number;
  equipped: boolean;
  kind: string;
}

export interface QuestObjectiveSnapshot {
  label: string;
  done: boolean;
  progress: string; // "2/3"
}

export interface QuestSnapshot {
  questId: string;
  name: string;
  status: 'active' | 'readyToTurnIn' | 'completed';
  objectives: QuestObjectiveSnapshot[];
}

export interface MapRoom {
  id: string;
  title: string;
  x: number;
  y: number;
  exits: Direction[];
  doors: Direction[];
  current: boolean;
}

export interface MapSnapshot {
  zoneName: string;
  rooms: MapRoom[];
}

export type GameEvent =
  | { type: 'message'; kind: MessageKind; text: string }
  | { type: 'roomChanged'; roomId: string; zoneId: string; zoneName: string }
  | { type: 'statsChanged'; snapshot: StatsSnapshot }
  | { type: 'inventoryChanged'; entries: InventoryEntry[] }
  | { type: 'questsChanged'; quests: QuestSnapshot[] }
  | { type: 'mapChanged'; snapshot: MapSnapshot }
  | { type: 'combatStarted' }
  | { type: 'combatEnded' }
  | { type: 'playerDied' }
  | { type: 'dialogueChoices'; choices: string[] | null } // null = conversation over
  | { type: 'autosavePoint'; reason: string } // engine saves to the auto slot on these
  | { type: 'gameLoaded'; packName: string };

export type EventHandler = (event: GameEvent) => void;

export class EventBus {
  private handlers: EventHandler[] = [];

  on(handler: EventHandler): () => void {
    this.handlers.push(handler);
    return () => {
      this.handlers = this.handlers.filter((h) => h !== handler);
    };
  }

  emit(event: GameEvent): void {
    for (const handler of this.handlers) handler(event);
  }
}
