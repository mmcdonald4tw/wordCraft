import { DIRECTIONS, type Direction } from '../pack/schema';
import type { InventoryEntry, MapRoom, MapSnapshot, QuestSnapshot, StatsSnapshot } from './events';
import type { Ctx } from './state';
import { playerEffectiveStats } from './stats';
import { xpToNext } from './systems/progression';
import { allObjectivesComplete, objectiveProgress } from './systems/quests';

export function buildStatsSnapshot(ctx: Ctx): StatsSnapshot {
  const stats = playerEffectiveStats(ctx);
  const player = ctx.state.player;
  return {
    name: ctx.pack.manifest.player.name,
    level: player.level,
    xp: player.xp,
    xpToNext: xpToNext(ctx),
    hp: Math.max(0, player.hp),
    maxHp: stats.maxHp,
    resource: player.resource,
    maxResource: stats.maxResource,
    attack: stats.attack,
    defense: stats.defense,
    speed: stats.speed,
    gold: player.gold,
    statuses: player.statuses.map((s) => ({ status: s.status, duration: s.duration })),
    terminology: { ...ctx.pack.manifest.terminology },
  };
}

export function buildInventory(ctx: Ctx): InventoryEntry[] {
  const eq = ctx.state.player.equipment;
  return ctx.state.player.inventory.map((entry) => {
    const item = ctx.pack.items[entry.itemId];
    return {
      itemId: entry.itemId,
      name: item.name,
      count: entry.count,
      equipped: eq.weapon === entry.itemId || eq.armor === entry.itemId,
      kind: item.kind,
    };
  });
}

export function buildQuests(ctx: Ctx): QuestSnapshot[] {
  return Object.entries(ctx.state.quests).map(([questId, progress]) => {
    const quest = ctx.pack.quests[questId];
    const status =
      progress.status === 'completed'
        ? 'completed'
        : allObjectivesComplete(ctx, quest, progress)
          ? 'readyToTurnIn'
          : 'active';
    return {
      questId,
      name: quest.name,
      status,
      objectives: quest.objectives.map((obj, i) => {
        const { current, needed } = objectiveProgress(ctx, quest, progress, i);
        const done = progress.status === 'completed' || current >= needed;
        return { label: obj.label, done, progress: needed > 1 ? `${done ? needed : current}/${needed}` : '' };
      }),
    };
  });
}

/**
 * Lay out the explored rooms of the current zone on a grid by BFS over
 * n/s/e/w exits from the current room. Author-set mapPos wins; colliding
 * rooms are simply not drawn.
 */
export function buildMap(ctx: Ctx): MapSnapshot {
  const currentRoomId = ctx.state.player.roomId;
  const zone = ctx.pack.zones[ctx.pack.rooms[currentRoomId].zoneId];
  const explored = new Set(ctx.state.world.explored);
  const inZone = (roomId: string) =>
    explored.has(roomId) && ctx.pack.rooms[roomId]?.zoneId === zone.id;

  const DELTA: Partial<Record<Direction, [number, number]>> = {
    n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0],
  };

  const coords = new Map<string, [number, number]>();
  const occupied = new Set<string>();
  const place = (roomId: string, x: number, y: number): boolean => {
    const packPos = ctx.pack.rooms[roomId].mapPos;
    const pos: [number, number] = packPos ? [packPos[0], packPos[1]] : [x, y];
    const key = `${pos[0]},${pos[1]}`;
    if (occupied.has(key)) return false;
    coords.set(roomId, pos);
    occupied.add(key);
    return true;
  };

  place(currentRoomId, 0, 0);
  const queue = [currentRoomId];
  while (queue.length) {
    const roomId = queue.shift()!;
    const [x, y] = coords.get(roomId)!;
    const room = ctx.pack.rooms[roomId];
    for (const dir of DIRECTIONS) {
      const exit = room.exits[dir];
      const delta = DELTA[dir];
      if (!exit || !delta || !inZone(exit.to) || coords.has(exit.to)) continue;
      if (place(exit.to, x + delta[0], y + delta[1])) queue.push(exit.to);
    }
  }

  const rooms: MapRoom[] = [...coords.entries()].map(([roomId, [x, y]]) => {
    const room = ctx.pack.rooms[roomId];
    const drawn = DIRECTIONS.filter((d) => {
      const exit = room.exits[d];
      return exit && (coords.has(exit.to) || d === 'up' || d === 'down');
    });
    return {
      id: roomId,
      title: room.title,
      x,
      y,
      exits: drawn,
      doors: drawn.filter((d) => room.exits[d]?.door),
      current: roomId === currentRoomId,
    };
  });
  return { zoneName: zone.name, rooms };
}

/** Push every snapshot; engine calls this after each command and tick. */
export function emitSnapshots(ctx: Ctx): void {
  ctx.bus.emit({ type: 'statsChanged', snapshot: buildStatsSnapshot(ctx) });
  ctx.bus.emit({ type: 'inventoryChanged', entries: buildInventory(ctx) });
  ctx.bus.emit({ type: 'questsChanged', quests: buildQuests(ctx) });
  ctx.bus.emit({ type: 'mapChanged', snapshot: buildMap(ctx) });
  ctx.bus.emit({
    type: 'dialogueChoices',
    choices: ctx.state.dialogue ? ctx.state.dialogue.options.map((o) => o.text) : null,
  });
}
