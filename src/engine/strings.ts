import type { MessageKind } from './events';
import type { Ctx } from './state';

// Engine-generated message templates. Every key ships a default; a pack may
// override any subset via manifest.strings to keep even system text in-theme.
export const DEFAULT_STRINGS: Record<string, string> = {
  welcome: 'Welcome to {packName}!',
  unknownCommand: "You can't do that here. Type 'help' for commands.",
  unknownTarget: "You don't see any '{target}' here.",
  ambiguousTarget: "Which one? ({options})",
  noExit: 'You cannot go {direction}.',
  doorClosed: 'The {door} is closed.',
  doorLocked: 'The {door} is locked.',
  doorUnlocks: 'You unlock the {door} with {key}.',
  doorOpens: 'You open the {door}.',
  doorCloses: 'You close the {door}.',
  doorAlreadyOpen: 'The {door} is already open.',
  doorAlreadyClosed: 'The {door} is already closed.',
  noDoor: 'There is no door that way.',
  itemTaken: 'You take {item}.',
  itemDropped: 'You drop {item}.',
  itemEquipped: 'You ready {item}.',
  itemUnequipped: 'You put away {item}.',
  cannotDrop: 'You cannot part with {item}.',
  inventoryEmpty: 'You are carrying nothing.',
  itemUsed: 'You {verb} {item}.',
  itemHeals: 'You recover {amount} health.',
  itemRestores: 'You recover {amount} {resource}.',
  notUsable: 'You cannot use {item}.',
  notInCombatItem: '{item} can only be used in a fight.',
  combatStart: 'You attack {target}!',
  combatAggro: '{name} attacks you!',
  combatVictory: '{target} is defeated!',
  combatXp: 'You gain {amount} {xp}.',
  combatGold: 'You find {amount} {currency}.',
  combatLoot: 'You find {item}.',
  combatFleeSuccess: 'You flee {direction}!',
  combatFleeFail: 'You fail to get away!',
  combatEnemyFlees: '{name} breaks off and cowers away from the fight!',
  combatDefend: 'You brace yourself.',
  combatQueued: 'You prepare to {action}.',
  notInCombat: 'You are not in a fight.',
  combatNoLeave: 'You cannot do that in the middle of a fight! (try: flee)',
  alreadyInCombat: 'You are already fighting!',
  noCombatHere: 'A strange calm hangs here. Violence is impossible.',
  deathMessage: 'Everything goes black... You wake up in {room}, sore but alive.',
  deathPenalty: 'You lost {amount} {currency}.',
  levelUp: 'You have reached level {level}!',
  abilityUnlocked: 'You have learned {ability}!',
  abilityUnknown: "You don't know any ability called '{name}'.",
  abilityNoResource: "You don't have enough {resource} for {ability}.",
  abilityCooldown: '{ability} is not ready yet ({rounds} rounds).',
  abilityNeedsCombat: '{ability} can only be used in a fight.',
  questAccepted: 'Quest accepted: {quest}',
  questObjectiveDone: 'Quest updated: {objective} — done!',
  questReadyToTurnIn: 'Quest ready to turn in: {quest}',
  questCompleted: 'Quest completed: {quest}',
  questRewardXp: 'You are awarded {amount} {xp}.',
  questRewardGold: 'You are awarded {amount} {currency}.',
  questRewardItem: 'You receive {item}.',
  questLogEmpty: 'You have no active quests.',
  talkNobody: "There is nobody called '{target}' here to talk to.",
  talkNothing: '{name} has nothing to say.',
  talkDefaultGreeting: '{name} regards you expectantly.',
  shopNone: 'There is no one here to trade with.',
  shopList: '{name} offers:',
  shopBought: 'You buy {item} for {price} {currency}.',
  shopSold: 'You sell {item} for {price} {currency}.',
  shopNoGold: "You can't afford {item} ({price} {currency}).",
  shopWontBuy: '{name} has no interest in {item}.',
  shopDoesntStock: '{name} does not sell {item}.',
  serviceHealed: 'You are restored to full health.',
  serviceNoGold: "You can't afford that ({price} {currency}).",
  saveDone: 'Game saved to slot {slot}.',
  saveInCombat: 'You cannot save in the middle of a fight!',
  loadDone: 'Game loaded from slot {slot}.',
  loadMissing: 'No save found in slot {slot}.',
  goldCount: 'You are carrying {amount} {currency}.',
};

export function t(ctx: Ctx, key: string, params: Record<string, string | number> = {}): string {
  const template = ctx.pack.manifest.strings[key] ?? DEFAULT_STRINGS[key] ?? key;
  const terms = ctx.pack.manifest.terminology;
  const all: Record<string, string | number> = {
    currency: terms.currency,
    resource: terms.resource,
    xp: terms.xp,
    packName: ctx.pack.manifest.name,
    name: ctx.pack.manifest.player.name,
    ...params,
  };
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in all ? String(all[name]) : match));
}

/** Emit a terminal message. */
export function say(ctx: Ctx, kind: MessageKind, text: string): void {
  ctx.bus.emit({ type: 'message', kind, text });
}

/** Emit a templated terminal message. */
export function sayT(ctx: Ctx, kind: MessageKind, key: string, params: Record<string, string | number> = {}): void {
  say(ctx, kind, t(ctx, key, params));
}

/** Fill combat/ability flavor templates: {attacker}, {target}, etc. */
export function fillFlavor(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}
