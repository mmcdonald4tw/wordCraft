import type { Npc, Stats } from '../pack/schema';
import type { ActiveStatus, Ctx } from './state';

// Derived stats are computed, never stored: base (manifest + level growth)
// -> equipment -> status modifiers. Saves stay small and can't drift.

export function playerBaseStats(ctx: Ctx): Stats {
  const m = ctx.pack.manifest;
  const stats = { ...m.player.baseStats };
  for (let level = 2; level <= ctx.state.player.level; level++) {
    const step = m.levelCurve[level - 2];
    if (!step) break;
    for (const [key, value] of Object.entries(step.statGrowth)) {
      stats[key as keyof Stats] += value ?? 0;
    }
  }
  return stats;
}

export function playerEffectiveStats(ctx: Ctx): Stats {
  const stats = playerBaseStats(ctx);
  const { weapon, armor } = ctx.state.player.equipment;
  const weaponItem = weapon ? ctx.pack.items[weapon] : null;
  if (weaponItem?.kind === 'weapon') {
    stats.attack += weaponItem.attack;
    stats.speed += weaponItem.speedMod;
  }
  const armorItem = armor ? ctx.pack.items[armor] : null;
  if (armorItem?.kind === 'armor') stats.defense += armorItem.defense;
  return applyStatusModifiers(stats, ctx.state.player.statuses);
}

export function npcEffectiveStats(npc: Npc, statuses: ActiveStatus[]): Stats {
  return applyStatusModifiers({ ...npc.stats }, statuses);
}

function applyStatusModifiers(stats: Stats, statuses: ActiveStatus[]): Stats {
  for (const s of statuses) {
    if (s.status === 'strengthened') stats.attack = Math.round(stats.attack * 1.25);
    if (s.status === 'weakened') stats.attack = Math.round(stats.attack * 0.75);
    if (s.status === 'hasted') stats.speed += 2 * s.potency;
  }
  return stats;
}

export function hasStatus(statuses: ActiveStatus[], status: ActiveStatus['status']): boolean {
  return statuses.some((s) => s.status === status);
}

export function addStatus(statuses: ActiveStatus[], status: ActiveStatus['status'], duration: number, potency: number): void {
  const existing = statuses.find((s) => s.status === status);
  if (existing) {
    existing.duration = Math.max(existing.duration, duration);
    existing.potency = Math.max(existing.potency, potency);
  } else {
    statuses.push({ status, duration, potency });
  }
}

export function removeStatus(statuses: ActiveStatus[], status: ActiveStatus['status']): void {
  const i = statuses.findIndex((s) => s.status === status);
  if (i >= 0) statuses.splice(i, 1);
}

/** Decrement durations, drop expired. Returns statuses that ticked (for poison etc.). */
export function tickStatuses(statuses: ActiveStatus[]): ActiveStatus[] {
  const active = [...statuses];
  for (const s of active) s.duration -= 1;
  const expired = statuses.filter((s) => s.duration <= 0);
  for (const e of expired) removeStatus(statuses, e.status);
  return active;
}
