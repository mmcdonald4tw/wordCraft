import { SAVE_SCHEMA_VERSION, type GameState } from './state';

// localStorage-shaped; tests inject a Map-backed fake.
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_SLOTS = ['1', '2', '3', 'auto'] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];

export interface SaveMeta {
  slot: SaveSlot;
  packId: string;
  packVersion: string;
  playerName: string;
  level: number;
  savedAt: string; // ISO timestamp
}

interface SaveFile {
  meta: SaveMeta;
  state: GameState;
}

export class SaveManager {
  constructor(
    private storage: StorageLike,
    private packId: string,
  ) {}

  private key(slot: SaveSlot): string {
    return `wordcraft:${this.packId}:slot:${slot}`;
  }

  save(state: GameState, slot: SaveSlot, playerName: string): void {
    // Combat and conversations are transient — never saved.
    const clean: GameState = { ...state, combat: null, dialogue: null };
    const file: SaveFile = {
      meta: {
        slot,
        packId: state.packId,
        packVersion: state.packVersion,
        playerName,
        level: state.player.level,
        savedAt: new Date().toISOString(),
      },
      state: clean,
    };
    this.storage.setItem(this.key(slot), JSON.stringify(file));
  }

  load(slot: SaveSlot): GameState | null {
    const raw = this.storage.getItem(this.key(slot));
    if (!raw) return null;
    try {
      const file = JSON.parse(raw) as SaveFile;
      if (file.state.packId !== this.packId) return null;
      if (file.state.saveSchemaVersion !== SAVE_SCHEMA_VERSION) return null;
      return file.state;
    } catch {
      return null;
    }
  }

  list(): SaveMeta[] {
    const metas: SaveMeta[] = [];
    for (const slot of SAVE_SLOTS) {
      const raw = this.storage.getItem(this.key(slot));
      if (!raw) continue;
      try {
        metas.push((JSON.parse(raw) as SaveFile).meta);
      } catch {
        // ignore corrupt slots
      }
    }
    return metas;
  }
}
