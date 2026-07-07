import { DIRECTION_NAMES, DIRECTIONS, type Direction, type Exit, type Room } from '../../pack/schema';
import type { Ctx, NpcInstance } from '../state';
import { say, sayT, t } from '../strings';
import { countItem } from './inventory';
import { checkAggro } from './combat';
import { recordExplore } from './quests';
import { endDialogue } from './dialogue';

export function currentRoom(ctx: Ctx): Room {
  return ctx.pack.rooms[ctx.state.player.roomId];
}

export function livingNpcsInRoom(ctx: Ctx, roomId: string): NpcInstance[] {
  return Object.values(ctx.state.world.npcs).filter((n) => n.roomId === roomId && n.alive);
}

/** Room items still present (one-time items filtered against takenItems). */
export function visibleRoomItems(ctx: Ctx, room: Room): string[] {
  return room.items
    .filter((ri) => ri.respawns || !ctx.state.world.takenItems.includes(`${room.id}/${ri.itemId}`))
    .map((ri) => ri.itemId);
}

export function doorName(exit: Exit): string {
  return exit.door?.description ?? 'door';
}

export function describeRoom(ctx: Ctx): void {
  const room = currentRoom(ctx);
  say(ctx, 'room', `\n[${room.title}]`);
  say(ctx, 'flavor', room.description);

  const items = visibleRoomItems(ctx, room);
  if (items.length) {
    say(ctx, 'room', `You see: ${items.map((id) => ctx.pack.items[id].name).join(', ')}.`);
  }

  const npcs = livingNpcsInRoom(ctx, room.id);
  if (npcs.length) {
    const names = npcs.map((n) => {
      const npc = ctx.pack.npcs[n.npcId];
      const tags: string[] = [];
      if (npc.behavior.aggressive) tags.push('hostile');
      if (npc.questsOffered.length || npc.dialogueId || npc.shop || npc.services.length) tags.push('talk');
      return npc.name + (tags.length ? ` (${tags.join(', ')})` : '');
    });
    say(ctx, 'room', `Also here: ${names.join(', ')}.`);
  }

  const exits = DIRECTIONS.filter((d) => room.exits[d]).map((d) => {
    const exit = room.exits[d]!;
    if (!exit.door) return DIRECTION_NAMES[d];
    const state = ctx.state.world.doors[exit.door.id];
    const status = state.locked ? 'locked' : state.closed ? 'closed' : 'open';
    return `${DIRECTION_NAMES[d]} (${status} ${doorName(exit)})`;
  });
  say(ctx, 'room', exits.length ? `Exits: ${exits.join(', ')}.` : 'There are no obvious exits.');
}

export function go(ctx: Ctx, dir: Direction): void {
  const room = currentRoom(ctx);
  const exit = room.exits[dir];
  if (!exit) {
    sayT(ctx, 'error', 'noExit', { direction: DIRECTION_NAMES[dir] });
    return;
  }
  if (exit.door) {
    const doorState = ctx.state.world.doors[exit.door.id];
    if (doorState.locked) {
      sayT(ctx, 'error', 'doorLocked', { door: doorName(exit) });
      return;
    }
    if (doorState.closed) {
      sayT(ctx, 'error', 'doorClosed', { door: doorName(exit) });
      return;
    }
  }
  moveTo(ctx, exit.to);
}

/** Move the player (walk, flee destination, teleport) and run arrival hooks. */
export function moveTo(ctx: Ctx, roomId: string): void {
  endDialogue(ctx);
  const previousZone = currentRoom(ctx).zoneId;
  ctx.state.player.roomId = roomId;
  if (!ctx.state.world.explored.includes(roomId)) {
    ctx.state.world.explored.push(roomId);
  }
  const zone = ctx.pack.zones[currentRoom(ctx).zoneId];
  if (zone.id !== previousZone) {
    say(ctx, 'system', `— ${zone.name} (levels ${zone.levelRange[0]}–${zone.levelRange[1]}) —`);
    ctx.bus.emit({ type: 'autosavePoint', reason: 'zoneChange' });
  }
  describeRoom(ctx);
  recordExplore(ctx, roomId);
  checkAggro(ctx);
}

/** Resolve "open north" / "open door" / "unlock gate" style targets. */
function findDoorExit(ctx: Ctx, target: string): { dir: Direction; exit: Exit } | null {
  const room = currentRoom(ctx);
  const q = target.trim().toLowerCase();
  const doored = DIRECTIONS.filter((d) => room.exits[d]?.door).map((d) => ({ dir: d, exit: room.exits[d]! }));
  if (!doored.length) return null;
  if (!q && doored.length === 1) return doored[0];
  for (const entry of doored) {
    const dirName = DIRECTION_NAMES[entry.dir];
    const name = doorName(entry.exit).toLowerCase();
    if (dirName.startsWith(q) || entry.dir === q || name.includes(q) || q === 'door') return entry;
  }
  return null;
}

export function openDoor(ctx: Ctx, target: string): void {
  const found = findDoorExit(ctx, target);
  if (!found) {
    sayT(ctx, 'error', 'noDoor');
    return;
  }
  const door = found.exit.door!;
  const doorState = ctx.state.world.doors[door.id];
  const name = doorName(found.exit);
  if (doorState.locked) {
    // QoL: auto-unlock when the player is carrying the key.
    if (door.keyItemId && countItem(ctx, door.keyItemId) > 0) {
      doorState.locked = false;
      sayT(ctx, 'system', 'doorUnlocks', { door: name, key: ctx.pack.items[door.keyItemId].name });
    } else {
      sayT(ctx, 'error', 'doorLocked', { door: name });
      return;
    }
  }
  if (!doorState.closed) {
    sayT(ctx, 'system', 'doorAlreadyOpen', { door: name });
    return;
  }
  doorState.closed = false;
  sayT(ctx, 'system', 'doorOpens', { door: name });
}

export function closeDoor(ctx: Ctx, target: string): void {
  const found = findDoorExit(ctx, target);
  if (!found) {
    sayT(ctx, 'error', 'noDoor');
    return;
  }
  const doorState = ctx.state.world.doors[found.exit.door!.id];
  const name = doorName(found.exit);
  if (doorState.closed) {
    sayT(ctx, 'system', 'doorAlreadyClosed', { door: name });
    return;
  }
  doorState.closed = true;
  sayT(ctx, 'system', 'doorCloses', { door: name });
}

export function unlockDoor(ctx: Ctx, target: string): void {
  const found = findDoorExit(ctx, target);
  if (!found) {
    sayT(ctx, 'error', 'noDoor');
    return;
  }
  const door = found.exit.door!;
  const doorState = ctx.state.world.doors[door.id];
  const name = doorName(found.exit);
  if (!doorState.locked) {
    say(ctx, 'system', t(ctx, 'doorAlreadyOpen', { door: name }));
    return;
  }
  if (door.keyItemId && countItem(ctx, door.keyItemId) > 0) {
    doorState.locked = false;
    sayT(ctx, 'system', 'doorUnlocks', { door: name, key: ctx.pack.items[door.keyItemId].name });
  } else {
    sayT(ctx, 'error', 'doorLocked', { door: name });
  }
}
