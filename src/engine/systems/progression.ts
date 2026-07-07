import type { Ctx } from '../state';
import { playerEffectiveStats } from '../stats';
import { sayT } from '../strings';

export function levelCap(ctx: Ctx): number {
  return ctx.pack.manifest.levelCurve.length + 1;
}

/** XP needed to reach the next level, or null at the cap. */
export function xpToNext(ctx: Ctx): number | null {
  const step = ctx.pack.manifest.levelCurve[ctx.state.player.level - 1];
  return step ? step.xpToNext : null;
}

export function awardXp(ctx: Ctx, amount: number): void {
  if (amount <= 0) return;
  const player = ctx.state.player;
  sayT(ctx, 'system', 'combatXp', { amount });
  if (player.level >= levelCap(ctx)) return; // XP beyond the cap is discarded
  player.xp += amount;
  let needed = xpToNext(ctx);
  while (needed !== null && player.xp >= needed) {
    player.xp -= needed;
    const step = ctx.pack.manifest.levelCurve[player.level - 1];
    player.level += 1;
    sayT(ctx, 'system', 'levelUp', { level: player.level });
    for (const abilityId of step.unlockAbilities) {
      if (!player.abilities.includes(abilityId)) {
        player.abilities.push(abilityId);
        sayT(ctx, 'system', 'abilityUnlocked', { ability: ctx.pack.abilities[abilityId].name });
      }
    }
    // Classic MUD treat: leveling restores you fully.
    const stats = playerEffectiveStats(ctx);
    player.hp = stats.maxHp;
    player.resource = stats.maxResource;
    ctx.bus.emit({ type: 'autosavePoint', reason: 'levelUp' });
    needed = xpToNext(ctx);
    if (player.level >= levelCap(ctx)) {
      player.xp = 0;
      break;
    }
  }
}

export function grantAbility(ctx: Ctx, abilityId: string): void {
  if (!ctx.state.player.abilities.includes(abilityId)) {
    ctx.state.player.abilities.push(abilityId);
    sayT(ctx, 'system', 'abilityUnlocked', { ability: ctx.pack.abilities[abilityId].name });
  }
}
