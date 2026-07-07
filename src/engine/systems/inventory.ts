import type { Item } from '../../pack/schema';
import type { Ctx } from '../state';
import { addStatus, playerEffectiveStats, removeStatus } from '../stats';
import { say, sayT } from '../strings';

export function countItem(ctx: Ctx, itemId: string): number {
  return ctx.state.player.inventory.find((e) => e.itemId === itemId)?.count ?? 0;
}

export function addItem(ctx: Ctx, itemId: string, count = 1): void {
  const entry = ctx.state.player.inventory.find((e) => e.itemId === itemId);
  if (entry) entry.count += count;
  else ctx.state.player.inventory.push({ itemId, count });
}

export function removeItem(ctx: Ctx, itemId: string, count = 1): boolean {
  const entry = ctx.state.player.inventory.find((e) => e.itemId === itemId);
  if (!entry || entry.count < count) return false;
  entry.count -= count;
  if (entry.count <= 0) {
    ctx.state.player.inventory = ctx.state.player.inventory.filter((e) => e !== entry);
    const eq = ctx.state.player.equipment;
    if (eq.weapon === itemId) eq.weapon = null;
    if (eq.armor === itemId) eq.armor = null;
  }
  return true;
}

/** Candidates for target matching over the player's inventory. */
export function inventoryCandidates(ctx: Ctx) {
  return ctx.state.player.inventory.map((e) => {
    const item = ctx.pack.items[e.itemId];
    return { key: e.itemId, names: [item.name, ...item.aliases], display: item.name };
  });
}

export function takeItem(ctx: Ctx, itemId: string): void {
  const room = ctx.pack.rooms[ctx.state.player.roomId];
  const roomItem = room.items.find((ri) => ri.itemId === itemId);
  if (!roomItem) return;
  if (!roomItem.respawns) {
    ctx.state.world.takenItems.push(`${room.id}/${itemId}`);
  }
  addItem(ctx, itemId);
  sayT(ctx, 'system', 'itemTaken', { item: ctx.pack.items[itemId].name });
}

export function dropItem(ctx: Ctx, itemId: string): void {
  const item = ctx.pack.items[itemId];
  if (item.kind === 'quest' || item.kind === 'key') {
    sayT(ctx, 'error', 'cannotDrop', { item: item.name });
    return;
  }
  // Dropped items vanish — no floor persistence; keeps saves simple.
  removeItem(ctx, itemId);
  sayT(ctx, 'system', 'itemDropped', { item: item.name });
}

export function equipItem(ctx: Ctx, itemId: string): void {
  const item = ctx.pack.items[itemId];
  const eq = ctx.state.player.equipment;
  if (item.kind === 'weapon') eq.weapon = itemId;
  else if (item.kind === 'armor') eq.armor = itemId;
  else {
    sayT(ctx, 'error', 'notUsable', { item: item.name });
    return;
  }
  sayT(ctx, 'system', 'itemEquipped', { item: item.name });
}

export function unequipItem(ctx: Ctx, itemId: string): void {
  const eq = ctx.state.player.equipment;
  if (eq.weapon === itemId) eq.weapon = null;
  else if (eq.armor === itemId) eq.armor = null;
  else return;
  sayT(ctx, 'system', 'itemUnequipped', { item: ctx.pack.items[itemId].name });
}

export function healPlayer(ctx: Ctx, amount: number | 'full'): number {
  const maxHp = playerEffectiveStats(ctx).maxHp;
  const before = ctx.state.player.hp;
  ctx.state.player.hp = amount === 'full' ? maxHp : Math.min(maxHp, before + amount);
  return ctx.state.player.hp - before;
}

export function restoreResource(ctx: Ctx, amount: number): number {
  const max = playerEffectiveStats(ctx).maxResource;
  const before = ctx.state.player.resource;
  ctx.state.player.resource = Math.min(max, before + amount);
  return ctx.state.player.resource - before;
}

/**
 * Apply a consumable's non-combat-targeting effects and consume it.
 * Combat-only effects (damage / applyStatus on enemy) are handled by the
 * combat system, which calls this with an enemy hook.
 */
export function applyConsumable(
  ctx: Ctx,
  item: Extract<Item, { kind: 'consumable' }>,
  onEnemyEffect?: (effect: Extract<Item, { kind: 'consumable' }>['effects'][number]) => void,
): void {
  removeItem(ctx, item.id);
  sayT(ctx, 'system', 'itemUsed', { verb: item.useVerb, item: item.name });
  if (item.useFlavor) say(ctx, 'flavor', item.useFlavor);
  for (const effect of item.effects) {
    switch (effect.kind) {
      case 'heal': {
        const healed = healPlayer(ctx, effect.amount);
        if (healed > 0) sayT(ctx, 'system', 'itemHeals', { amount: healed });
        break;
      }
      case 'restoreResource': {
        const restored = restoreResource(ctx, effect.amount);
        if (restored > 0) sayT(ctx, 'system', 'itemRestores', { amount: restored });
        break;
      }
      case 'applyStatus':
        if (effect.target === 'self') {
          addStatus(ctx.state.player.statuses, effect.status, effect.duration, effect.potency);
          say(ctx, 'system', `You feel ${effect.status === 'poison' ? 'sick' : effect.status}.`);
        } else {
          onEnemyEffect?.(effect);
        }
        break;
      case 'cureStatus':
        removeStatus(ctx.state.player.statuses, effect.status);
        break;
      case 'setFlag':
        ctx.state.world.flags[effect.flag] = effect.value;
        break;
      case 'damage':
        onEnemyEffect?.(effect);
        break;
    }
  }
}
