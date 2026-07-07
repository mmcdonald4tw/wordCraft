import type { Npc } from '../../pack/schema';
import type { Ctx, NpcInstance } from '../state';
import { say, sayT } from '../strings';
import { addItem, countItem, removeItem } from './inventory';
import { livingNpcsInRoom } from './movement';

export function findShopkeeper(ctx: Ctx): NpcInstance | null {
  return livingNpcsInRoom(ctx, ctx.state.player.roomId).find((i) => ctx.pack.npcs[i.npcId].shop) ?? null;
}

function stockPrice(ctx: Ctx, npc: Npc, itemId: string): number | null {
  const entry = npc.shop!.stock.find((s) => s.itemId === itemId);
  if (!entry) return null;
  return entry.price ?? Math.max(1, Math.round(ctx.pack.items[itemId].value * npc.shop!.sellMultiplier));
}

export function listShop(ctx: Ctx, inst?: NpcInstance): void {
  const keeper = inst ?? findShopkeeper(ctx);
  if (!keeper) {
    sayT(ctx, 'error', 'shopNone');
    return;
  }
  const npc = ctx.pack.npcs[keeper.npcId];
  const currency = ctx.pack.manifest.terminology.currency;
  sayT(ctx, 'system', 'shopList', { name: npc.name });
  for (const entry of npc.shop!.stock) {
    const item = ctx.pack.items[entry.itemId];
    say(ctx, 'system', `  ${item.name} — ${stockPrice(ctx, npc, entry.itemId)} ${currency}`);
  }
  say(ctx, 'system', `(buy <item>, sell <item> — you have ${ctx.state.player.gold} ${currency})`);
}

export function buyItem(ctx: Ctx, itemId: string): void {
  const keeper = findShopkeeper(ctx);
  if (!keeper) {
    sayT(ctx, 'error', 'shopNone');
    return;
  }
  const npc = ctx.pack.npcs[keeper.npcId];
  const item = ctx.pack.items[itemId];
  const price = stockPrice(ctx, npc, itemId);
  if (price === null) {
    sayT(ctx, 'error', 'shopDoesntStock', { name: npc.name, item: item.name });
    return;
  }
  if (ctx.state.player.gold < price) {
    sayT(ctx, 'error', 'shopNoGold', { item: item.name, price });
    return;
  }
  ctx.state.player.gold -= price;
  addItem(ctx, itemId);
  sayT(ctx, 'system', 'shopBought', { item: item.name, price });
}

export function sellItem(ctx: Ctx, itemId: string): void {
  const keeper = findShopkeeper(ctx);
  if (!keeper) {
    sayT(ctx, 'error', 'shopNone');
    return;
  }
  const npc = ctx.pack.npcs[keeper.npcId];
  const item = ctx.pack.items[itemId];
  const sellable = npc.shop!.buys && item.value > 0 && item.kind !== 'quest' && item.kind !== 'key';
  if (!sellable || countItem(ctx, itemId) < 1) {
    sayT(ctx, 'error', 'shopWontBuy', { name: npc.name, item: item.name });
    return;
  }
  const price = Math.max(1, Math.round(item.value * npc.shop!.buyMultiplier));
  removeItem(ctx, itemId);
  ctx.state.player.gold += price;
  sayT(ctx, 'system', 'shopSold', { item: item.name, price });
}

/** Candidates for `buy` target matching: the keeper's stock. */
export function shopCandidates(ctx: Ctx) {
  const keeper = findShopkeeper(ctx);
  if (!keeper) return [];
  return ctx.pack.npcs[keeper.npcId].shop!.stock.map((s) => {
    const item = ctx.pack.items[s.itemId];
    return { key: s.itemId, names: [item.name, ...item.aliases], display: item.name };
  });
}
