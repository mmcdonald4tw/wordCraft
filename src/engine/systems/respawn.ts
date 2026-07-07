import type { Ctx } from '../state';
import { say } from '../strings';
import { checkAggro } from './combat';

/** Called every game tick: bring dead NPCs back when their timer is up. */
export function respawnTick(ctx: Ctx): void {
  let respawnedHere = false;
  for (const inst of Object.values(ctx.state.world.npcs)) {
    if (inst.alive || inst.respawnAtTick === null || inst.respawnAtTick > ctx.state.tick) continue;
    const npc = ctx.pack.npcs[inst.npcId];
    inst.alive = true;
    inst.hp = npc.stats.maxHp;
    inst.respawnAtTick = null;
    if (inst.roomId === ctx.state.player.roomId) {
      say(ctx, 'room', `${npc.name} returns.`);
      respawnedHere = true;
    }
  }
  if (respawnedHere) checkAggro(ctx);
}

/** Out-of-combat recovery: a slow trickle of health and resource. */
const REGEN_EVERY_TICKS = 3;

export function regenTick(ctx: Ctx, maxHp: number, maxResource: number): void {
  if (ctx.state.combat || ctx.state.tick % REGEN_EVERY_TICKS !== 0) return;
  const player = ctx.state.player;
  if (player.hp < maxHp) {
    player.hp = Math.min(maxHp, player.hp + Math.max(1, Math.ceil(maxHp * 0.04)));
  }
  if (player.resource < maxResource) {
    player.resource = Math.min(maxResource, player.resource + Math.max(1, Math.ceil(maxResource * 0.1)));
  }
}
