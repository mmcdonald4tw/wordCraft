import { DIRECTION_NAMES, type Direction } from '../../pack/schema';
import type { Ctx } from '../state';
import { say, sayT, t } from '../strings';
import { buildQuests, buildStatsSnapshot } from '../snapshots';
import { resolveTarget, type Candidate } from './matcher';
import {
  closeDoor, currentRoom, describeRoom, go, livingNpcsInRoom, openDoor, unlockDoor, visibleRoomItems,
} from '../systems/movement';
import {
  applyConsumable, dropItem, equipItem, inventoryCandidates, takeItem, unequipItem,
} from '../systems/inventory';
import { attackCommand, castAbility, inCombat, queueAction } from '../systems/combat';
import { isTalkable, talkTo } from '../systems/dialogue';
import { buyItem, listShop, sellItem, shopCandidates } from '../systems/shop';

export interface Command {
  verbs: string[];
  usage: string;
  help: string;
  blockedInCombat?: boolean;
  handler: (ctx: Ctx, args: string[]) => void;
}

// ------------------------------------------------------ target helpers -----

function npcCandidates(ctx: Ctx): Candidate<string>[] {
  return livingNpcsInRoom(ctx, ctx.state.player.roomId).map((inst) => {
    const npc = ctx.pack.npcs[inst.npcId];
    return { key: inst.iid, names: [npc.name, ...npc.aliases], display: npc.name };
  });
}

function roomItemCandidates(ctx: Ctx): Candidate<string>[] {
  return visibleRoomItems(ctx, currentRoom(ctx)).map((itemId) => {
    const item = ctx.pack.items[itemId];
    return { key: itemId, names: [item.name, ...item.aliases], display: item.name };
  });
}

function requireTarget<T>(
  ctx: Ctx,
  query: string,
  candidates: Candidate<T>[],
): T | null {
  const result = resolveTarget(query, candidates);
  if (result.ok) return result.value;
  if (result.reason === 'ambiguous') {
    sayT(ctx, 'error', 'ambiguousTarget', { options: result.options.join(', ') });
  } else {
    sayT(ctx, 'error', 'unknownTarget', { target: query });
  }
  return null;
}

const DIR_WORDS: Record<string, Direction> = {
  n: 'n', north: 'n', s: 's', south: 's', e: 'e', east: 'e', w: 'w', west: 'w',
  u: 'up', up: 'up', d: 'down', down: 'down',
};

// ------------------------------------------------------------ commands -----

export const COMMANDS: Command[] = [
  {
    verbs: ['go', 'walk', 'move'],
    usage: 'go <direction>',
    help: 'Walk north/south/east/west/up/down.',
    blockedInCombat: true,
    handler: (ctx, args) => {
      const dir = DIR_WORDS[args[0]?.toLowerCase() ?? ''];
      if (!dir) sayT(ctx, 'error', 'unknownCommand');
      else go(ctx, dir);
    },
  },
  {
    verbs: ['look', 'l'],
    usage: 'look [target]',
    help: 'Describe the room, or examine something.',
    handler: (ctx, args) => {
      if (!args.length) {
        describeRoom(ctx);
        return;
      }
      examine(ctx, args.join(' '));
    },
  },
  {
    verbs: ['examine', 'x', 'inspect'],
    usage: 'examine <target>',
    help: 'Look closely at an item or creature.',
    handler: (ctx, args) => examine(ctx, args.join(' ')),
  },
  {
    verbs: ['get', 'take', 'grab', 'pick'],
    usage: 'get <item>',
    help: 'Pick up an item in the room.',
    blockedInCombat: true,
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), roomItemCandidates(ctx));
      if (itemId) takeItem(ctx, itemId);
    },
  },
  {
    verbs: ['drop'],
    usage: 'drop <item>',
    help: 'Discard an item from your pack.',
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), inventoryCandidates(ctx));
      if (itemId) dropItem(ctx, itemId);
    },
  },
  {
    verbs: ['inventory', 'i', 'inv'],
    usage: 'inventory',
    help: 'List what you are carrying.',
    handler: (ctx) => {
      const entries = ctx.state.player.inventory;
      if (!entries.length) {
        sayT(ctx, 'system', 'inventoryEmpty');
        return;
      }
      say(ctx, 'system', 'You are carrying:');
      const eq = ctx.state.player.equipment;
      for (const entry of entries) {
        const item = ctx.pack.items[entry.itemId];
        const marks = [
          entry.count > 1 ? `x${entry.count}` : '',
          eq.weapon === entry.itemId || eq.armor === entry.itemId ? '[equipped]' : '',
        ].filter(Boolean).join(' ');
        say(ctx, 'system', `  ${item.name}${marks ? ' ' + marks : ''}`);
      }
      sayT(ctx, 'system', 'goldCount', { amount: ctx.state.player.gold });
    },
  },
  {
    verbs: ['equip', 'wield', 'wear'],
    usage: 'equip <item>',
    help: 'Ready a weapon or wear armor.',
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), inventoryCandidates(ctx));
      if (itemId) equipItem(ctx, itemId);
    },
  },
  {
    verbs: ['unequip', 'remove', 'sheathe'],
    usage: 'unequip <item>',
    help: 'Put away an equipped item.',
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), inventoryCandidates(ctx));
      if (itemId) unequipItem(ctx, itemId);
    },
  },
  {
    verbs: ['use', 'eat', 'drink', 'quaff'],
    usage: 'use <item>',
    help: 'Use a consumable (in a fight it takes your round).',
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), inventoryCandidates(ctx));
      if (!itemId) return;
      const item = ctx.pack.items[itemId];
      if (item.kind === 'weapon' || item.kind === 'armor') {
        equipItem(ctx, itemId);
        return;
      }
      if (item.kind !== 'consumable') {
        sayT(ctx, 'error', 'notUsable', { item: item.name });
        return;
      }
      if (inCombat(ctx)) {
        if (!item.combatUsable) {
          sayT(ctx, 'error', 'notUsable', { item: item.name });
          return;
        }
        queueAction(ctx, { kind: 'useItem', itemId }, `${item.useVerb} ${item.name}`);
        return;
      }
      if (item.effects.every((e) => e.kind === 'damage' || (e.kind === 'applyStatus' && e.target === 'enemy'))) {
        sayT(ctx, 'error', 'notInCombatItem', { item: item.name });
        return;
      }
      applyConsumable(ctx, item);
    },
  },
  {
    verbs: ['open'],
    usage: 'open <door/direction>',
    help: 'Open a door (unlocks it if you hold the key).',
    handler: (ctx, args) => openDoor(ctx, args.join(' ')),
  },
  {
    verbs: ['close', 'shut'],
    usage: 'close <door/direction>',
    help: 'Close a door.',
    handler: (ctx, args) => closeDoor(ctx, args.join(' ')),
  },
  {
    verbs: ['unlock'],
    usage: 'unlock <door/direction>',
    help: 'Unlock a door with a key you carry.',
    handler: (ctx, args) => unlockDoor(ctx, args.join(' ')),
  },
  {
    verbs: ['talk', 'greet', 'speak'],
    usage: 'talk <someone>',
    help: 'Strike up a conversation (answer with numbers).',
    blockedInCombat: true,
    handler: (ctx, args) => {
      const talkables = npcCandidates(ctx);
      if (!args.length && talkables.length === 1) {
        talkTo(ctx, ctx.state.world.npcs[talkables[0].key]);
        return;
      }
      const iid = args.length ? requireTarget(ctx, args.join(' '), talkables) : null;
      if (!iid) {
        if (!args.length) sayT(ctx, 'error', 'talkNobody', { target: 'anyone' });
        return;
      }
      const inst = ctx.state.world.npcs[iid];
      if (!isTalkable(ctx.pack.npcs[inst.npcId])) {
        sayT(ctx, 'dialogue', 'talkNothing', { name: ctx.pack.npcs[inst.npcId].name });
        return;
      }
      talkTo(ctx, inst);
    },
  },
  {
    verbs: ['list', 'shop', 'wares', 'browse'],
    usage: 'list',
    help: "Show a merchant's stock.",
    blockedInCombat: true,
    handler: (ctx) => listShop(ctx),
  },
  {
    verbs: ['buy'],
    usage: 'buy <item>',
    help: 'Buy from a merchant in the room.',
    blockedInCombat: true,
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), shopCandidates(ctx));
      if (itemId) buyItem(ctx, itemId);
    },
  },
  {
    verbs: ['sell'],
    usage: 'sell <item>',
    help: 'Sell to a merchant in the room.',
    blockedInCombat: true,
    handler: (ctx, args) => {
      const itemId = requireTarget(ctx, args.join(' '), inventoryCandidates(ctx));
      if (itemId) sellItem(ctx, itemId);
    },
  },
  {
    verbs: ['attack', 'kill', 'k', 'fight', 'hit'],
    usage: 'attack <target>',
    help: 'Attack a creature. Combat then runs in rounds.',
    handler: (ctx, args) => {
      const candidates = npcCandidates(ctx);
      if (!args.length) {
        if (inCombat(ctx)) queueAction(ctx, { kind: 'attack' }, 'attack');
        else if (candidates.length === 1) attackCommand(ctx, candidates[0].key);
        else sayT(ctx, 'error', 'unknownTarget', { target: '...' });
        return;
      }
      const iid = requireTarget(ctx, args.join(' '), candidates);
      if (iid) attackCommand(ctx, iid);
    },
  },
  {
    verbs: ['defend', 'block', 'brace'],
    usage: 'defend',
    help: 'Brace yourself: halves damage next round.',
    handler: (ctx) => queueAction(ctx, { kind: 'defend' }, 'defend'),
  },
  {
    verbs: ['flee', 'run', 'escape'],
    usage: 'flee',
    help: 'Try to escape the fight through an open exit.',
    handler: (ctx) => queueAction(ctx, { kind: 'flee' }, 'flee'),
  },
  {
    verbs: ['cast', 'ability'],
    usage: 'cast <ability>',
    help: 'Use one of your abilities.',
    handler: (ctx, args) => {
      const candidates = ctx.state.player.abilities.map((id) => {
        const ability = ctx.pack.abilities[id];
        return { key: id, names: [ability.name], display: ability.name };
      });
      const result = resolveTarget(args.join(' '), candidates);
      if (!result.ok) {
        sayT(ctx, 'error', 'abilityUnknown', { name: args.join(' ') });
        return;
      }
      castAbility(ctx, ctx.pack.abilities[result.value]);
    },
  },
  {
    verbs: ['abilities', 'skills', 'spells'],
    usage: 'abilities',
    help: 'List your abilities.',
    handler: (ctx) => {
      const resource = ctx.pack.manifest.terminology.resource;
      if (!ctx.state.player.abilities.length) {
        say(ctx, 'system', 'You have no special abilities yet.');
        return;
      }
      say(ctx, 'system', 'Your abilities:');
      for (const id of ctx.state.player.abilities) {
        const a = ctx.pack.abilities[id];
        say(ctx, 'system', `  ${a.name} (${a.resourceCost} ${resource}${a.cooldownRounds ? `, ${a.cooldownRounds}r cooldown` : ''}) — ${a.description}`);
      }
    },
  },
  {
    verbs: ['quests', 'quest', 'journal', 'j', 'q'],
    usage: 'quests',
    help: 'Show your quest log.',
    handler: (ctx) => {
      const quests = buildQuests(ctx).filter((q) => q.status !== 'completed');
      if (!quests.length) {
        sayT(ctx, 'system', 'questLogEmpty');
        return;
      }
      for (const quest of quests) {
        say(ctx, 'system', `${quest.name}${quest.status === 'readyToTurnIn' ? ' (ready to turn in!)' : ''}`);
        for (const obj of quest.objectives) {
          say(ctx, 'system', `  [${obj.done ? 'X' : ' '}] ${obj.label}${obj.progress ? ` (${obj.progress})` : ''}`);
        }
      }
    },
  },
  {
    verbs: ['score', 'stats', 'status', 'sc'],
    usage: 'score',
    help: 'Show your character sheet.',
    handler: (ctx) => {
      const s = buildStatsSnapshot(ctx);
      const terms = s.terminology;
      say(ctx, 'system', `${s.name} — level ${s.level}`);
      say(ctx, 'system', `  HP ${s.hp}/${s.maxHp}   ${terms.resource} ${s.resource}/${s.maxResource}`);
      say(ctx, 'system', `  Attack ${s.attack}  Defense ${s.defense}  Speed ${s.speed}`);
      say(ctx, 'system', `  ${terms.xp}: ${s.xp}${s.xpToNext !== null ? `/${s.xpToNext}` : ' (max level)'}   ${terms.currency}: ${s.gold}`);
      if (s.statuses.length) {
        say(ctx, 'system', `  Effects: ${s.statuses.map((st) => `${st.status} (${st.duration}r)`).join(', ')}`);
      }
    },
  },
  {
    verbs: ['help', '?', 'commands'],
    usage: 'help',
    help: 'Show this list.',
    handler: (ctx) => {
      say(ctx, 'system', 'Commands (shortcuts: n/s/e/w/u/d, l, i, x, k, q):');
      for (const command of COMMANDS) {
        say(ctx, 'system', `  ${command.usage.padEnd(24)} ${command.help}`);
      }
      say(ctx, 'system', '  save [1-3] / load [1-3]  Save or load your game.');
      say(ctx, 'system', 'In conversations, answer with the number of your choice.');
    },
  },
];

function examine(ctx: Ctx, query: string): void {
  type Target = { kind: 'npc'; iid: string } | { kind: 'item'; itemId: string };
  const candidates: Candidate<Target>[] = [
    ...npcCandidates(ctx).map((c) => ({ ...c, key: { kind: 'npc', iid: c.key } as Target })),
    ...roomItemCandidates(ctx).map((c) => ({ ...c, key: { kind: 'item', itemId: c.key } as Target })),
    ...inventoryCandidates(ctx).map((c) => ({ ...c, key: { kind: 'item', itemId: c.key } as Target })),
  ];
  const result = resolveTarget(query, candidates);
  if (!result.ok) {
    sayT(ctx, 'error', 'unknownTarget', { target: query });
    return;
  }
  if (result.value.kind === 'npc') {
    const inst = ctx.state.world.npcs[result.value.iid];
    const npc = ctx.pack.npcs[inst.npcId];
    say(ctx, 'flavor', npc.description);
    const pct = inst.hp / npc.stats.maxHp;
    const condition = pct >= 1 ? 'unhurt' : pct > 0.6 ? 'scuffed' : pct > 0.3 ? 'wounded' : 'badly hurt';
    say(ctx, 'system', `${npc.name} looks ${condition}. (level ${npc.level})`);
  } else {
    const item = ctx.pack.items[result.value.itemId];
    say(ctx, 'flavor', item.description);
    if (item.kind === 'weapon') say(ctx, 'system', `Weapon: +${item.attack} attack${item.speedMod ? `, ${item.speedMod > 0 ? '+' : ''}${item.speedMod} speed` : ''}.`);
    if (item.kind === 'armor') say(ctx, 'system', `Armor: +${item.defense} defense.`);
  }
}

/** verb -> command lookup table, including direction shortcuts. */
export function buildRegistry(): Map<string, Command> {
  const registry = new Map<string, Command>();
  for (const command of COMMANDS) {
    for (const verb of command.verbs) registry.set(verb, command);
  }
  return registry;
}

export function directionShortcut(verb: string): Direction | null {
  return DIR_WORDS[verb] ?? null;
}

export { DIR_WORDS };
