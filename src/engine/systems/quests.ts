import type { Objective, Quest } from '../../pack/schema';
import type { Ctx, QuestProgress } from '../state';
import { say, sayT } from '../strings';
import { addItem, countItem, removeItem } from './inventory';
import { awardXp, grantAbility } from './progression';

export type QuestState = 'unavailable' | 'available' | 'active' | 'readyToTurnIn' | 'completed';

export function questState(ctx: Ctx, questId: string): QuestState {
  const quest = ctx.pack.quests[questId];
  const progress = ctx.state.quests[questId];
  if (progress?.status === 'completed') return 'completed';
  if (progress?.status === 'active') {
    return allObjectivesComplete(ctx, quest, progress) ? 'readyToTurnIn' : 'active';
  }
  const pre = quest.prerequisites;
  if (pre.minLevel && ctx.state.player.level < pre.minLevel) return 'unavailable';
  if (pre.questsCompleted.some((q) => ctx.state.quests[q]?.status !== 'completed')) return 'unavailable';
  if (pre.flags.some((f) => !ctx.state.world.flags[f])) return 'unavailable';
  return 'available';
}

export function objectiveProgress(ctx: Ctx, quest: Quest, progress: QuestProgress, index: number): { current: number; needed: number } {
  const obj = quest.objectives[index];
  switch (obj.kind) {
    case 'kill':
      return { current: Math.min(progress.counters[index], obj.count), needed: obj.count };
    case 'fetch':
      return { current: Math.min(countItem(ctx, obj.itemId), obj.count), needed: obj.count };
    default:
      return { current: Math.min(progress.counters[index], 1), needed: 1 };
  }
}

export function objectiveComplete(ctx: Ctx, quest: Quest, progress: QuestProgress, index: number): boolean {
  const { current, needed } = objectiveProgress(ctx, quest, progress, index);
  return current >= needed;
}

export function allObjectivesComplete(ctx: Ctx, quest: Quest, progress: QuestProgress): boolean {
  return quest.objectives.every((_, i) => objectiveComplete(ctx, quest, progress, i));
}

export function acceptQuest(ctx: Ctx, questId: string): void {
  if (ctx.state.quests[questId]) return;
  const quest = ctx.pack.quests[questId];
  ctx.state.quests[questId] = { status: 'active', counters: quest.objectives.map(() => 0) };
  sayT(ctx, 'system', 'questAccepted', { quest: quest.name });
  // Deliver objectives hand the player the parcel up front.
  for (const obj of quest.objectives) {
    if (obj.kind === 'deliver') {
      addItem(ctx, obj.itemId);
      sayT(ctx, 'system', 'questRewardItem', { item: ctx.pack.items[obj.itemId].name });
    }
  }
  // Objectives might already be satisfied (explored room, item in bag...).
  recordExplore(ctx, ctx.state.player.roomId);
  notifyIfReady(ctx, questId);
}

export function completeQuest(ctx: Ctx, questId: string): boolean {
  const quest = ctx.pack.quests[questId];
  const progress = ctx.state.quests[questId];
  if (!progress || progress.status !== 'active' || !allObjectivesComplete(ctx, quest, progress)) {
    return false;
  }
  // Fetch objectives hand the goods over on turn-in.
  for (const obj of quest.objectives) {
    if (obj.kind === 'fetch') removeItem(ctx, obj.itemId, obj.count);
  }
  progress.status = 'completed';
  sayT(ctx, 'system', 'questCompleted', { quest: quest.name });
  const r = quest.rewards;
  if (r.gold) {
    ctx.state.player.gold += r.gold;
    sayT(ctx, 'system', 'questRewardGold', { amount: r.gold });
  }
  for (const itemId of r.items) {
    addItem(ctx, itemId);
    sayT(ctx, 'system', 'questRewardItem', { item: ctx.pack.items[itemId].name });
  }
  for (const flag of r.flags) ctx.state.world.flags[flag] = true;
  for (const abilityId of r.abilities) grantAbility(ctx, abilityId);
  if (r.xp) awardXp(ctx, r.xp);
  ctx.bus.emit({ type: 'autosavePoint', reason: 'questCompleted' });
  return true;
}

// ------------------------------------------------- progress event hooks ----

function activeQuests(ctx: Ctx): [Quest, QuestProgress][] {
  return Object.entries(ctx.state.quests)
    .filter(([, p]) => p.status === 'active')
    .map(([id, p]) => [ctx.pack.quests[id], p]);
}

function advance(ctx: Ctx, quest: Quest, progress: QuestProgress, index: number, obj: Objective): void {
  const wasComplete = objectiveComplete(ctx, quest, progress, index);
  progress.counters[index] += 1;
  if (!wasComplete && objectiveComplete(ctx, quest, progress, index)) {
    sayT(ctx, 'system', 'questObjectiveDone', { objective: obj.label });
  } else if (obj.kind === 'kill') {
    const { current, needed } = objectiveProgress(ctx, quest, progress, index);
    if (current <= needed) say(ctx, 'system', `${obj.label}: ${current}/${needed}`);
  }
  notifyIfReady(ctx, quest.id);
}

function notifyIfReady(ctx: Ctx, questId: string): void {
  if (questState(ctx, questId) === 'readyToTurnIn') {
    sayT(ctx, 'system', 'questReadyToTurnIn', { quest: ctx.pack.quests[questId].name });
  }
}

export function recordKill(ctx: Ctx, npcId: string): void {
  for (const [quest, progress] of activeQuests(ctx)) {
    quest.objectives.forEach((obj, i) => {
      if (obj.kind === 'kill' && obj.npcId === npcId && !objectiveComplete(ctx, quest, progress, i)) {
        advance(ctx, quest, progress, i, obj);
      }
    });
  }
}

export function recordExplore(ctx: Ctx, roomId: string): void {
  for (const [quest, progress] of activeQuests(ctx)) {
    quest.objectives.forEach((obj, i) => {
      if (obj.kind === 'explore' && obj.roomId === roomId && !objectiveComplete(ctx, quest, progress, i)) {
        advance(ctx, quest, progress, i, obj);
      }
    });
  }
}

/** Talk + deliver objectives both trigger on conversation with an NPC. */
export function recordTalk(ctx: Ctx, npcId: string): void {
  for (const [quest, progress] of activeQuests(ctx)) {
    quest.objectives.forEach((obj, i) => {
      if (objectiveComplete(ctx, quest, progress, i)) return;
      if (obj.kind === 'talk' && obj.npcId === npcId) {
        advance(ctx, quest, progress, i, obj);
      }
      if (obj.kind === 'deliver' && obj.toNpcId === npcId && countItem(ctx, obj.itemId) > 0) {
        removeItem(ctx, obj.itemId);
        say(ctx, 'system', `You hand over ${ctx.pack.items[obj.itemId].name}.`);
        advance(ctx, quest, progress, i, obj);
      }
    });
  }
}

/** Fetch progress lives in the inventory; re-check after pickups. */
export function recheckFetch(ctx: Ctx): void {
  for (const [quest] of activeQuests(ctx)) notifyIfReady(ctx, quest.id);
}
