import { DIRECTION_NAMES, DIRECTIONS, type Ability, type Item, type Npc, type Stats } from '../../pack/schema';
import type { ActiveStatus, CombatEnemy, Ctx, NpcInstance, QueuedAction } from '../state';
import { addStatus, hasStatus, npcEffectiveStats, playerEffectiveStats } from '../stats';
import { fillFlavor, say, sayT, t } from '../strings';
import { addItem, applyConsumable, countItem } from './inventory';
import { livingNpcsInRoom, moveTo } from './movement';
import { recordKill } from './quests';
import { awardXp } from './progression';
import { endDialogue } from './dialogue';

export const ROUND_TICKS = 3; // seconds between combat rounds (1 tick = 1s)

export function inCombat(ctx: Ctx): boolean {
  return ctx.state.combat !== null;
}

function playerName(ctx: Ctx): string {
  return ctx.pack.manifest.player.name;
}

function npcOf(ctx: Ctx, iid: string): Npc {
  return ctx.pack.npcs[ctx.state.world.npcs[iid].npcId];
}

// ------------------------------------------------------------- starting ----

/** Aggressive NPCs jump the player on room entry (and on respawn). */
export function checkAggro(ctx: Ctx): void {
  const room = ctx.pack.rooms[ctx.state.player.roomId];
  if (room.safe) return;
  const inFight = new Set(ctx.state.combat?.enemies.map((e) => e.iid) ?? []);
  const attackers = livingNpcsInRoom(ctx, room.id).filter(
    (n) => ctx.pack.npcs[n.npcId].behavior.aggressive && !inFight.has(n.iid),
  );
  if (!attackers.length) return;
  for (const inst of attackers) {
    const npc = ctx.pack.npcs[inst.npcId];
    say(ctx, 'combat', npc.combatFlavor.aggro ?? t(ctx, 'combatAggro', { name: npc.name }));
  }
  startCombat(ctx, attackers.map((a) => a.iid));
}

export function startCombat(ctx: Ctx, iids: string[], opts: { immediateRound?: boolean } = {}): void {
  endDialogue(ctx);
  const newEnemies: CombatEnemy[] = iids.map((iid) => ({ iid, statuses: [], cooldowns: {} }));
  if (ctx.state.combat) {
    ctx.state.combat.enemies.push(...newEnemies);
  } else {
    ctx.state.combat = {
      enemies: newEnemies,
      targetIid: iids[0],
      queued: null,
      cooldowns: {},
      ticksUntilRound: ROUND_TICKS,
    };
    ctx.bus.emit({ type: 'combatStarted' });
  }
  if (opts.immediateRound) resolveRound(ctx);
}

export function attackCommand(ctx: Ctx, iid: string): void {
  const room = ctx.pack.rooms[ctx.state.player.roomId];
  if (room.safe) {
    sayT(ctx, 'error', 'noCombatHere');
    return;
  }
  const combat = ctx.state.combat;
  if (combat) {
    if (combat.enemies.some((e) => e.iid === iid)) {
      combat.targetIid = iid;
      combat.queued = { kind: 'attack' };
      say(ctx, 'combat', `You turn on ${npcOf(ctx, iid).name}!`);
    } else {
      combat.targetIid = iid;
      combat.queued = { kind: 'attack' };
      combat.enemies.push({ iid, statuses: [], cooldowns: {} });
      say(ctx, 'combat', `You attack ${npcOf(ctx, iid).name}!`);
    }
    return;
  }
  sayT(ctx, 'combat', 'combatStart', { target: npcOf(ctx, iid).name });
  startCombat(ctx, [iid], { immediateRound: true });
}

// ----------------------------------------------------------- player cmds ----

export function queueAction(ctx: Ctx, action: QueuedAction, description: string): void {
  const combat = ctx.state.combat;
  if (!combat) {
    sayT(ctx, 'error', 'notInCombat');
    return;
  }
  combat.queued = action;
  sayT(ctx, 'combat', 'combatQueued', { action: description });
}

/** Cast outside combat is allowed for purely self-targeted abilities. */
export function castAbility(ctx: Ctx, ability: Ability): void {
  const player = ctx.state.player;
  const combat = ctx.state.combat;
  const offensive = ability.effects.some(
    (e) => e.kind === 'damage' || (e.kind === 'applyStatus' && e.target === 'enemy'),
  );
  if (combat) {
    if ((combat.cooldowns[ability.id] ?? 0) > 0) {
      sayT(ctx, 'error', 'abilityCooldown', { ability: ability.name, rounds: combat.cooldowns[ability.id] });
      return;
    }
    if (player.resource < ability.resourceCost) {
      sayT(ctx, 'error', 'abilityNoResource', { ability: ability.name });
      return;
    }
    queueAction(ctx, { kind: 'cast', abilityId: ability.id }, `use ${ability.name}`);
    return;
  }
  if (offensive) {
    sayT(ctx, 'error', 'abilityNeedsCombat', { ability: ability.name });
    return;
  }
  if (player.resource < ability.resourceCost) {
    sayT(ctx, 'error', 'abilityNoResource', { ability: ability.name });
    return;
  }
  player.resource -= ability.resourceCost;
  say(ctx, 'combat', fillFlavor(ability.flavor, { attacker: playerName(ctx), target: playerName(ctx), damage: 0 }));
  applyAbilityToSelf(ctx, ability);
}

function applyAbilityToSelf(ctx: Ctx, ability: Ability): void {
  for (const effect of ability.effects) {
    if (effect.kind === 'heal') {
      const stats = playerEffectiveStats(ctx);
      const healed = Math.min(stats.maxHp, ctx.state.player.hp + effect.amount) - ctx.state.player.hp;
      ctx.state.player.hp += healed;
      if (healed > 0) sayT(ctx, 'system', 'itemHeals', { amount: healed });
    } else if (effect.kind === 'applyStatus' && effect.target === 'self') {
      addStatus(ctx.state.player.statuses, effect.status, effect.duration, effect.potency);
    }
  }
}

// -------------------------------------------------------------- the tick ----

export function combatTick(ctx: Ctx): void {
  const combat = ctx.state.combat;
  if (!combat) return;
  combat.ticksUntilRound -= 1;
  if (combat.ticksUntilRound <= 0) {
    resolveRound(ctx);
    if (ctx.state.combat) ctx.state.combat.ticksUntilRound = ROUND_TICKS;
  }
}

// ------------------------------------------------------------- the round ----

interface Combatant {
  isPlayer: boolean;
  enemy?: CombatEnemy;
  speed: number;
}

export function resolveRound(ctx: Ctx): void {
  const combat = ctx.state.combat;
  if (!combat) return;

  const order: Combatant[] = [
    { isPlayer: true, speed: playerEffectiveStats(ctx).speed },
    ...combat.enemies.map((enemy) => ({
      isPlayer: false,
      enemy,
      speed: npcEffectiveStats(npcOf(ctx, enemy.iid), enemy.statuses).speed,
    })),
  ].sort((a, b) => b.speed - a.speed || (a.isPlayer ? -1 : 1));

  for (const combatant of order) {
    if (!ctx.state.combat) return; // fight ended mid-round (flee, victory, death)
    if (combatant.isPlayer) {
      resolvePlayerAction(ctx);
    } else if (combatant.enemy && ctx.state.world.npcs[combatant.enemy.iid].alive) {
      resolveEnemyAction(ctx, combatant.enemy);
      if (ctx.state.player.hp <= 0) {
        handlePlayerDeath(ctx);
        return;
      }
    }
  }
  if (!ctx.state.combat) return;

  endOfRoundStatusTicks(ctx);
}

function resolvePlayerAction(ctx: Ctx): void {
  const combat = ctx.state.combat!;
  const player = ctx.state.player;
  const action = combat.queued ?? { kind: 'attack' as const };
  combat.queued = null;

  if (hasStatus(player.statuses, 'stun')) {
    say(ctx, 'combat', 'You are stunned and cannot act!');
    return;
  }

  // Retarget if the current target died earlier in the round.
  if (!ctx.state.world.npcs[combat.targetIid]?.alive) {
    const next = combat.enemies.find((e) => ctx.state.world.npcs[e.iid].alive);
    if (!next) return;
    combat.targetIid = next.iid;
  }
  const targetEnemy = combat.enemies.find((e) => e.iid === combat.targetIid)!;
  const targetInst = ctx.state.world.npcs[combat.targetIid];
  const targetNpc = npcOf(ctx, combat.targetIid);

  switch (action.kind) {
    case 'attack': {
      const stats = playerEffectiveStats(ctx);
      const targetStats = npcEffectiveStats(targetNpc, targetEnemy.statuses);
      const { damage, crit } = rollDamage(ctx, stats, targetStats, targetEnemy.statuses);
      const weaponId = player.equipment.weapon;
      const weapon = weaponId ? ctx.pack.items[weaponId] : null;
      const flavorLines = weapon?.kind === 'weapon' ? weapon.hitFlavor : [];
      const line = flavorLines.length
        ? fillFlavor(ctx.rng.pick(flavorLines), { attacker: playerName(ctx), target: targetNpc.name, damage })
        : `You hit ${targetNpc.name} for ${damage} damage${crit ? ' — critical hit!' : '.'}`;
      say(ctx, 'combat', flavorLines.length ? `${line} (${damage}${crit ? ', crit!' : ''})` : line);
      damageEnemy(ctx, targetEnemy, damage);
      break;
    }
    case 'defend':
      addStatus(player.statuses, 'defend', 1, 1);
      sayT(ctx, 'combat', 'combatDefend');
      break;
    case 'flee':
      attemptFlee(ctx);
      break;
    case 'useItem': {
      const item = ctx.pack.items[action.itemId];
      if (item.kind === 'consumable' && countItem(ctx, item.id) > 0) {
        applyConsumable(ctx, item, (effect) => {
          if (effect.kind === 'damage') {
            say(ctx, 'combat', `${item.name} strikes ${targetNpc.name} for ${effect.amount} damage!`);
            damageEnemy(ctx, targetEnemy, effect.amount);
          } else if (effect.kind === 'applyStatus') {
            addStatus(targetEnemy.statuses, effect.status, effect.duration, effect.potency);
            say(ctx, 'combat', `${targetNpc.name} is ${effect.status === 'poison' ? 'poisoned' : effect.status}!`);
          }
        });
      }
      break;
    }
    case 'cast': {
      const ability = ctx.pack.abilities[action.abilityId];
      if (player.resource < ability.resourceCost || (combat.cooldowns[ability.id] ?? 0) > 0) break;
      player.resource -= ability.resourceCost;
      combat.cooldowns[ability.id] = ability.cooldownRounds + 1;
      const stats = playerEffectiveStats(ctx);
      say(ctx, 'combat', fillFlavor(ability.flavor, { attacker: playerName(ctx), target: targetNpc.name, damage: 0 }));
      for (const effect of ability.effects) {
        if (!targetInst.alive && effect.kind !== 'heal') continue;
        if (effect.kind === 'damage') {
          const targetStats = npcEffectiveStats(targetNpc, targetEnemy.statuses);
          const base = Math.max(1, Math.round(stats.attack * effect.multiplier) + effect.flat - targetStats.defense);
          const damage = variance(ctx, base);
          say(ctx, 'combat', `${ability.name} hits ${targetNpc.name} for ${damage} damage!`);
          damageEnemy(ctx, targetEnemy, damage);
        } else if (effect.kind === 'heal') {
          applyAbilityToSelf(ctx, { ...ability, effects: [effect] });
        } else if (effect.kind === 'applyStatus') {
          if (!ctx.rng.chance(effect.chance)) continue;
          if (effect.target === 'self') {
            addStatus(player.statuses, effect.status, effect.duration, effect.potency);
          } else {
            addStatus(targetEnemy.statuses, effect.status, effect.duration, effect.potency);
            say(ctx, 'combat', `${targetNpc.name} is ${statusVerb(effect.status)}!`);
          }
        }
      }
      break;
    }
  }
}

function resolveEnemyAction(ctx: Ctx, enemy: CombatEnemy): void {
  const inst = ctx.state.world.npcs[enemy.iid];
  const npc = npcOf(ctx, enemy.iid);
  if (hasStatus(enemy.statuses, 'stun')) {
    say(ctx, 'combat', `${npc.name} is stunned!`);
    return;
  }
  // Cowardly enemies bail out when badly hurt.
  const fleeAt = npc.behavior.fleesBelowHpPct;
  if (fleeAt !== undefined && inst.hp / npc.stats.maxHp < fleeAt) {
    sayT(ctx, 'combat', 'combatEnemyFlees', { name: npc.name });
    removeEnemyFromCombat(ctx, enemy.iid);
    return;
  }
  // Use an ability when affordable, half the time.
  const usable = npc.abilities
    .map((id) => ctx.pack.abilities[id])
    .filter((a) => a.usableBy !== 'player' && (enemy.cooldowns[a.id] ?? 0) <= 0);
  if (usable.length && ctx.rng.chance(0.5)) {
    const ability = ctx.rng.pick(usable);
    enemy.cooldowns[ability.id] = ability.cooldownRounds + 1;
    const stats = npcEffectiveStats(npc, enemy.statuses);
    say(ctx, 'combat', fillFlavor(ability.flavor, { attacker: npc.name, target: playerName(ctx), damage: 0 }));
    for (const effect of ability.effects) {
      if (effect.kind === 'damage') {
        const playerStats = playerEffectiveStats(ctx);
        const base = Math.max(1, Math.round(stats.attack * effect.multiplier) + effect.flat - playerStats.defense);
        const damage = defendAdjusted(ctx.state.player.statuses, variance(ctx, base));
        say(ctx, 'combat', `You take ${damage} damage!`);
        ctx.state.player.hp -= damage;
      } else if (effect.kind === 'heal') {
        inst.hp = Math.min(npc.stats.maxHp, inst.hp + effect.amount);
      } else if (effect.kind === 'applyStatus' && ctx.rng.chance(effect.chance)) {
        const target = effect.target === 'self' ? enemy.statuses : ctx.state.player.statuses;
        addStatus(target, effect.status, effect.duration, effect.potency);
        if (effect.target === 'enemy') say(ctx, 'combat', `You are ${statusVerb(effect.status)}!`);
      }
    }
    return;
  }
  // Basic attack.
  const stats = npcEffectiveStats(npc, enemy.statuses);
  const playerStats = playerEffectiveStats(ctx);
  const { damage, crit } = rollDamage(ctx, stats, playerStats, ctx.state.player.statuses);
  const line = npc.combatFlavor.attack.length
    ? `${fillFlavor(ctx.rng.pick(npc.combatFlavor.attack), { attacker: npc.name, target: playerName(ctx), damage })} (${damage}${crit ? ', crit!' : ''})`
    : `${npc.name} hits you for ${damage} damage${crit ? ' — critical hit!' : '.'}`;
  say(ctx, 'combat', line);
  ctx.state.player.hp -= damage;
}

// --------------------------------------------------------------- helpers ----

function variance(ctx: Ctx, base: number): number {
  return Math.max(1, Math.round(base * (0.75 + ctx.rng.next() * 0.5)));
}

function rollDamage(
  ctx: Ctx,
  attacker: Stats,
  defender: Stats,
  defenderStatuses: ActiveStatus[],
): { damage: number; crit: boolean } {
  const base = Math.max(1, attacker.attack - defender.defense);
  let damage = variance(ctx, base);
  const crit = ctx.rng.chance(0.05);
  if (crit) damage *= 2;
  return { damage: defendAdjusted(defenderStatuses, damage), crit };
}

function defendAdjusted(defenderStatuses: ActiveStatus[], damage: number): number {
  return hasStatus(defenderStatuses, 'defend') ? Math.max(1, Math.floor(damage / 2)) : damage;
}

function statusVerb(status: ActiveStatus['status']): string {
  return { poison: 'poisoned', stun: 'stunned', defend: 'guarded', strengthened: 'strengthened', weakened: 'weakened', hasted: 'hasted' }[status];
}

function damageEnemy(ctx: Ctx, enemy: CombatEnemy, damage: number): void {
  const inst = ctx.state.world.npcs[enemy.iid];
  inst.hp -= damage;
  if (inst.hp <= 0) killEnemy(ctx, enemy);
}

function killEnemy(ctx: Ctx, enemy: CombatEnemy): void {
  const inst = ctx.state.world.npcs[enemy.iid];
  const npc = npcOf(ctx, enemy.iid);
  inst.alive = false;
  inst.hp = 0;
  inst.respawnAtTick = respawnTickFor(ctx, inst);
  say(ctx, 'combat', npc.combatFlavor.death ?? t(ctx, 'combatVictory', { target: npc.name }));

  if (npc.goldReward) {
    const gold = ctx.rng.int(npc.goldReward[0], npc.goldReward[1]);
    if (gold > 0) {
      ctx.state.player.gold += gold;
      sayT(ctx, 'system', 'combatGold', { amount: gold });
    }
  }
  for (const loot of npc.lootTable) {
    if (ctx.rng.chance(loot.chance)) {
      addItem(ctx, loot.itemId);
      sayT(ctx, 'system', 'combatLoot', { item: ctx.pack.items[loot.itemId].name });
    }
  }
  if (npc.xpReward) awardXp(ctx, npc.xpReward);
  recordKill(ctx, npc.id);
  removeEnemyFromCombat(ctx, enemy.iid);
}

function respawnTickFor(ctx: Ctx, inst: NpcInstance): number | null {
  const room = ctx.pack.rooms[inst.roomId];
  const spawn = room.spawns.find((s) => s.npcId === inst.npcId);
  return spawn?.respawnSeconds ? ctx.state.tick + spawn.respawnSeconds : null;
}

function removeEnemyFromCombat(ctx: Ctx, iid: string): void {
  const combat = ctx.state.combat;
  if (!combat) return;
  combat.enemies = combat.enemies.filter((e) => e.iid !== iid);
  if (!combat.enemies.length) {
    endCombat(ctx);
  } else if (combat.targetIid === iid) {
    combat.targetIid = combat.enemies[0].iid;
  }
}

function endCombat(ctx: Ctx): void {
  ctx.state.combat = null;
  ctx.state.player.statuses = ctx.state.player.statuses.filter((s) => s.status === 'poison');
  ctx.bus.emit({ type: 'combatEnded' });
}

function attemptFlee(ctx: Ctx): void {
  const combat = ctx.state.combat!;
  const playerSpeed = playerEffectiveStats(ctx).speed;
  const maxEnemySpeed = Math.max(
    ...combat.enemies.map((e) => npcEffectiveStats(npcOf(ctx, e.iid), e.statuses).speed),
  );
  const chance = Math.min(0.9, Math.max(0.2, 0.55 + (playerSpeed - maxEnemySpeed) * 0.05));
  if (!ctx.rng.chance(chance)) {
    sayT(ctx, 'combat', 'combatFleeFail');
    return;
  }
  const room = ctx.pack.rooms[ctx.state.player.roomId];
  const escapes = DIRECTIONS.filter((d) => {
    const exit = room.exits[d];
    if (!exit) return false;
    if (exit.door) {
      const doorState = ctx.state.world.doors[exit.door.id];
      if (doorState.closed || doorState.locked) return false;
    }
    return true;
  });
  if (!escapes.length) {
    sayT(ctx, 'combat', 'combatFleeFail');
    return;
  }
  const dir = ctx.rng.pick(escapes);
  endCombat(ctx);
  sayT(ctx, 'combat', 'combatFleeSuccess', { direction: DIRECTION_NAMES[dir] });
  moveTo(ctx, room.exits[dir]!.to);
}

function handlePlayerDeath(ctx: Ctx): void {
  const player = ctx.state.player;
  ctx.state.combat = null;
  ctx.bus.emit({ type: 'combatEnded' });
  ctx.bus.emit({ type: 'playerDied' });
  const lost = Math.floor(player.gold * 0.1);
  player.gold -= lost;
  player.statuses = [];
  const stats = playerEffectiveStats(ctx);
  player.hp = stats.maxHp;
  player.resource = stats.maxResource;
  const respawnRoom = ctx.pack.rooms[ctx.pack.manifest.respawnRoomId];
  sayT(ctx, 'system', 'deathMessage', { room: respawnRoom.title });
  if (lost > 0) sayT(ctx, 'system', 'deathPenalty', { amount: lost });
  moveTo(ctx, respawnRoom.id);
}

function endOfRoundStatusTicks(ctx: Ctx): void {
  const combat = ctx.state.combat!;
  // Poison bites at round end.
  const playerPoison = ctx.state.player.statuses.find((s) => s.status === 'poison');
  if (playerPoison) {
    const dmg = 2 * playerPoison.potency;
    ctx.state.player.hp -= dmg;
    say(ctx, 'combat', `Poison burns through you for ${dmg} damage!`);
    if (ctx.state.player.hp <= 0) {
      handlePlayerDeath(ctx);
      return;
    }
  }
  for (const enemy of [...combat.enemies]) {
    const poison = enemy.statuses.find((s) => s.status === 'poison');
    if (poison) {
      const npc = npcOf(ctx, enemy.iid);
      const dmg = 2 * poison.potency;
      say(ctx, 'combat', `${npc.name} suffers ${dmg} poison damage!`);
      damageEnemy(ctx, enemy, dmg);
    }
  }
  if (!ctx.state.combat) return;

  // Durations and cooldowns wind down.
  tickDown(ctx.state.player.statuses);
  for (const enemy of combat.enemies) tickDown(enemy.statuses);
  for (const key of Object.keys(combat.cooldowns)) {
    combat.cooldowns[key] = Math.max(0, combat.cooldowns[key] - 1);
  }
  for (const enemy of combat.enemies) {
    for (const key of Object.keys(enemy.cooldowns)) {
      enemy.cooldowns[key] = Math.max(0, enemy.cooldowns[key] - 1);
    }
  }
  // A trickle of resource every round keeps abilities in play.
  const max = playerEffectiveStats(ctx).maxResource;
  ctx.state.player.resource = Math.min(max, ctx.state.player.resource + 1);
}

function tickDown(statuses: ActiveStatus[]): void {
  for (const s of statuses) s.duration -= 1;
  for (let i = statuses.length - 1; i >= 0; i--) {
    if (statuses[i].duration <= 0) statuses.splice(i, 1);
  }
}
