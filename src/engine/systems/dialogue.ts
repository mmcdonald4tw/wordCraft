import type { Condition, Effect, Npc } from '../../pack/schema';
import type { Ctx, DialogueOption, DialogueState, NpcInstance } from '../state';
import { say, sayT, t } from '../strings';
import { addItem, countItem, healPlayer, removeItem } from './inventory';
import { acceptQuest, completeQuest, questState, recordTalk } from './quests';
import { listShop } from './shop';

export function isTalkable(npc: Npc): boolean {
  return Boolean(npc.dialogueId || npc.questsOffered.length || npc.shop || npc.services.length);
}

export function endDialogue(ctx: Ctx): void {
  ctx.state.dialogue = null;
}

export function talkTo(ctx: Ctx, inst: NpcInstance): void {
  const npc = ctx.pack.npcs[inst.npcId];
  if (!isTalkable(npc)) {
    sayT(ctx, 'dialogue', 'talkNothing', { name: npc.name });
    return;
  }
  recordTalk(ctx, npc.id); // talk + deliver quest objectives
  const tree = npc.dialogueId ? ctx.pack.dialogues[npc.dialogueId] : null;
  if (tree) {
    showNode(ctx, inst, tree.start);
  } else {
    sayT(ctx, 'dialogue', 'talkDefaultGreeting', { name: npc.name });
    showSyntheticRoot(ctx, inst);
  }
}

/** Render a pack dialogue node: NPC line + its choices (+ synthetic extras). */
function showNode(ctx: Ctx, inst: NpcInstance, nodeId: string): void {
  const npc = ctx.pack.npcs[inst.npcId];
  const tree = ctx.pack.dialogues[npc.dialogueId!];
  const node = tree.nodes[nodeId];
  say(ctx, 'dialogue', `${npc.name}: "${node.text}"`);
  const options: DialogueState['options'] = node.choices
    .map((choice, index) => ({ choice, index }))
    .filter(({ choice }) => choice.conditions.every((c) => checkCondition(ctx, c)))
    .map(({ choice, index }) => ({ text: choice.text, option: { kind: 'tree', nodeId, index } as DialogueOption }));
  setOptions(ctx, inst, [...options, ...syntheticOptions(ctx, inst)]);
}

/** Conversation hub for NPCs without a dialogue tree (or after tree branches end). */
function showSyntheticRoot(ctx: Ctx, inst: NpcInstance): void {
  setOptions(ctx, inst, syntheticOptions(ctx, inst));
}

/**
 * Engine-generated choices: quest offers/turn-ins, paid services, shop —
 * packs get working quest/shop/heal conversations without hand-writing them.
 */
function syntheticOptions(ctx: Ctx, inst: NpcInstance): DialogueState['options'] {
  const npc = ctx.pack.npcs[inst.npcId];
  const options: DialogueState['options'] = [];
  for (const questId of Object.keys(ctx.pack.quests)) {
    const quest = ctx.pack.quests[questId];
    const turnInNpc = quest.turnInNpcId ?? quest.giverNpcId;
    if (turnInNpc === npc.id && questState(ctx, questId) === 'readyToTurnIn') {
      options.push({ text: `[Complete] ${quest.name}`, option: { kind: 'turnInQuest', questId } });
    }
  }
  for (const questId of npc.questsOffered) {
    if (questState(ctx, questId) === 'available') {
      options.push({ text: `[Quest] ${ctx.pack.quests[questId].name}`, option: { kind: 'offerQuest', questId } });
    }
  }
  npc.services.forEach((service, index) => {
    options.push({ text: service.label, option: { kind: 'service', index } });
  });
  if (npc.shop) {
    options.push({ text: 'Let me see your wares.', option: { kind: 'shop' } });
  }
  options.push({ text: 'Farewell.', option: { kind: 'farewell' } });
  return options;
}

function setOptions(ctx: Ctx, inst: NpcInstance, options: DialogueState['options']): void {
  ctx.state.dialogue = { iid: inst.iid, npcId: inst.npcId, options };
  options.forEach((o, i) => say(ctx, 'dialogue', `  ${i + 1}. ${o.text}`));
}

export function choose(ctx: Ctx, n: number): void {
  const dialogue = ctx.state.dialogue;
  if (!dialogue) return;
  const entry = dialogue.options[n - 1];
  if (!entry) {
    say(ctx, 'error', `Pick a number from 1 to ${dialogue.options.length}.`);
    return;
  }
  const inst = ctx.state.world.npcs[dialogue.iid];
  const npc = ctx.pack.npcs[dialogue.npcId];
  const option = entry.option;

  switch (option.kind) {
    case 'tree': {
      const tree = ctx.pack.dialogues[npc.dialogueId!];
      const choice = tree.nodes[option.nodeId].choices[option.index];
      say(ctx, 'dialogue', `You: "${choice.text}"`);
      applyEffects(ctx, inst, choice.effects);
      if (!ctx.state.dialogue) return; // an effect (teleport/combat) ended the conversation
      if (choice.next) showNode(ctx, inst, choice.next);
      else endDialogue(ctx);
      return;
    }
    case 'offerQuest': {
      const quest = ctx.pack.quests[option.questId];
      say(ctx, 'dialogue', `${npc.name}: "${quest.offerText}"`);
      setOptions(ctx, inst, [
        { text: 'Accept.', option: { kind: 'acceptQuest', questId: option.questId } },
        { text: 'Not now.', option: { kind: 'declineQuest' } },
      ]);
      return;
    }
    case 'acceptQuest':
      acceptQuest(ctx, option.questId);
      showSyntheticRoot(ctx, inst);
      return;
    case 'declineQuest':
      showSyntheticRoot(ctx, inst);
      return;
    case 'turnInQuest': {
      const quest = ctx.pack.quests[option.questId];
      if (completeQuest(ctx, option.questId)) {
        say(ctx, 'dialogue', `${npc.name}: "${quest.turnInText}"`);
      }
      showSyntheticRoot(ctx, inst);
      return;
    }
    case 'service': {
      const service = npc.services[option.index];
      if (ctx.state.player.gold < service.price) {
        sayT(ctx, 'error', 'serviceNoGold', { price: service.price });
      } else {
        ctx.state.player.gold -= service.price;
        if (service.flavor) say(ctx, 'dialogue', service.flavor);
        healPlayer(ctx, 'full');
        sayT(ctx, 'system', 'serviceHealed');
      }
      showSyntheticRoot(ctx, inst);
      return;
    }
    case 'shop':
      endDialogue(ctx); // back to the command line for buy/sell
      listShop(ctx, inst);
      return;
    case 'farewell':
      endDialogue(ctx);
      return;
  }
}

export function checkCondition(ctx: Ctx, condition: Condition): boolean {
  switch (condition.kind) {
    case 'questState':
      return questState(ctx, condition.questId) === condition.state;
    case 'hasItem':
      return countItem(ctx, condition.itemId) >= condition.count;
    case 'minLevel':
      return ctx.state.player.level >= condition.level;
    case 'flag':
      return (ctx.state.world.flags[condition.flag] ?? false) === condition.value;
  }
}

export function applyEffects(ctx: Ctx, inst: NpcInstance, effects: readonly Effect[]): void {
  for (const effect of effects) {
    switch (effect.kind) {
      case 'acceptQuest':
        acceptQuest(ctx, effect.questId);
        break;
      case 'completeQuest':
        completeQuest(ctx, effect.questId);
        break;
      case 'giveItem':
        addItem(ctx, effect.itemId, effect.count);
        sayT(ctx, 'system', 'questRewardItem', { item: ctx.pack.items[effect.itemId].name });
        break;
      case 'takeItem':
        removeItem(ctx, effect.itemId, effect.count);
        break;
      case 'giveGold':
        ctx.state.player.gold += effect.amount;
        sayT(ctx, 'system', 'questRewardGold', { amount: effect.amount });
        break;
      case 'takeGold':
        ctx.state.player.gold = Math.max(0, ctx.state.player.gold - effect.amount);
        break;
      case 'heal':
        healPlayer(ctx, effect.amount);
        break;
      case 'setFlag':
        ctx.state.world.flags[effect.flag] = effect.value;
        break;
      case 'teleport': {
        endDialogue(ctx);
        // Deferred import shape avoided: movement imports dialogue, so we
        // re-dispatch through a queued microtask-free direct call instead.
        moveToRef(ctx, effect.roomId);
        break;
      }
      case 'startCombat': {
        endDialogue(ctx);
        const target = Object.values(ctx.state.world.npcs).find(
          (i) => i.npcId === effect.npcId && i.alive && i.roomId === ctx.state.player.roomId,
        );
        if (target) startCombatRef(ctx, [target.iid]);
        break;
      }
    }
  }
}

// movement.ts and combat.ts import this module (endDialogue), so calling back
// into them goes through late-bound references to keep the module graph acyclic
// at load time. Wired once by engine.ts at startup.
let moveToRef: (ctx: Ctx, roomId: string) => void = () => {};
let startCombatRef: (ctx: Ctx, iids: string[]) => void = () => {};
export function wireDialogueCallbacks(
  moveTo: typeof moveToRef,
  startCombat: typeof startCombatRef,
): void {
  moveToRef = moveTo;
  startCombatRef = startCombat;
}
