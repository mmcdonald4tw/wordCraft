import { DIRECTIONS, type Pack } from './schema';

export interface CrossRefResult {
  errors: string[]; // broken references — pack must not load
  warnings: string[]; // suspicious content — pack loads, author should look
}

/** Referential-integrity and reachability checks over an assembled pack. */
export function crossRefCheck(pack: Pack): CrossRefResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (msg: string) => errors.push(msg);
  const warn = (msg: string) => warnings.push(msg);

  const room = (roomId: string, where: string) => {
    if (!pack.rooms[roomId]) err(`${where}: unknown room "${roomId}"`);
  };
  const item = (itemId: string, where: string) => {
    if (!pack.items[itemId]) err(`${where}: unknown item "${itemId}"`);
  };
  const npc = (npcId: string, where: string) => {
    if (!pack.npcs[npcId]) err(`${where}: unknown NPC "${npcId}"`);
  };
  const ability = (abilityId: string, where: string) => {
    if (!pack.abilities[abilityId]) err(`${where}: unknown ability "${abilityId}"`);
  };
  const quest = (questId: string, where: string) => {
    if (!pack.quests[questId]) err(`${where}: unknown quest "${questId}"`);
  };

  // --- manifest ---
  const m = pack.manifest;
  room(m.startRoomId, 'manifest.startRoomId');
  room(m.respawnRoomId, 'manifest.respawnRoomId');
  m.player.startingItems.forEach((i) => item(i, 'manifest.player.startingItems'));
  m.player.startingAbilities.forEach((a) => ability(a, 'manifest.player.startingAbilities'));
  m.levelCurve.forEach((step, i) =>
    step.unlockAbilities.forEach((a) => ability(a, `manifest.levelCurve[${i}]`)),
  );

  // --- rooms ---
  const doorStates = new Map<string, { closed: boolean; locked: boolean; key?: string }>();
  for (const r of Object.values(pack.rooms)) {
    const where = `room "${r.id}"`;
    if (!pack.zones[r.zoneId]) err(`${where}: unknown zone "${r.zoneId}"`);
    for (const dir of DIRECTIONS) {
      const exit = r.exits[dir];
      if (!exit) continue;
      room(exit.to, `${where} exit ${dir}`);
      const dest = pack.rooms[exit.to];
      if (dest && dest.exits[oppositeOf(dir)]?.to !== r.id) {
        warn(`${where} exit ${dir} to "${exit.to}" is one-way (no return exit)`);
      }
      if (exit.door) {
        if (exit.door.keyItemId) item(exit.door.keyItemId, `${where} door "${exit.door.id}"`);
        // Both sides of a door must agree on initial state.
        const prev = doorStates.get(exit.door.id);
        const cur = { closed: exit.door.closed, locked: exit.door.locked, key: exit.door.keyItemId };
        if (prev && (prev.closed !== cur.closed || prev.locked !== cur.locked || prev.key !== cur.key)) {
          err(`door "${exit.door.id}": sides disagree on closed/locked/key`);
        }
        doorStates.set(exit.door.id, cur);
      }
    }
    r.items.forEach((ri) => item(ri.itemId, where));
    r.spawns.forEach((s) => npc(s.npcId, where));
  }

  // --- items ---
  for (const it of Object.values(pack.items)) {
    if (it.kind === 'consumable') {
      it.effects.forEach((e) => {
        if (e.kind === 'setFlag' && !e.flag) err(`item "${it.id}": empty flag`);
      });
    }
  }

  // --- npcs ---
  const npcHomes = new Map<string, string[]>(); // npcId -> rooms it spawns in
  for (const r of Object.values(pack.rooms)) {
    for (const s of r.spawns) {
      npcHomes.set(s.npcId, [...(npcHomes.get(s.npcId) ?? []), r.id]);
    }
  }
  for (const n of Object.values(pack.npcs)) {
    const where = `npc "${n.id}"`;
    n.lootTable.forEach((l) => item(l.itemId, where));
    n.abilities.forEach((a) => ability(a, where));
    if (n.dialogueId && !pack.dialogues[n.dialogueId]) {
      err(`${where}: unknown dialogue "${n.dialogueId}"`);
    }
    n.shop?.stock.forEach((s) => item(s.itemId, `${where} shop`));
    n.questsOffered.forEach((q) => quest(q, where));
    if (!npcHomes.has(n.id)) warn(`${where} is never spawned in any room`);
    const homes = npcHomes.get(n.id) ?? [];
    for (const home of homes) {
      const zone = pack.zones[pack.rooms[home]?.zoneId ?? ''];
      if (zone && (n.level < zone.levelRange[0] - 2 || n.level > zone.levelRange[1] + 2)) {
        warn(`${where} (level ${n.level}) spawns in "${home}" far outside zone range ${zone.levelRange}`);
      }
    }
  }

  // --- dialogue ---
  for (const tree of Object.values(pack.dialogues)) {
    const where = `dialogue "${tree.id}"`;
    if (!tree.nodes[tree.start]) err(`${where}: start node "${tree.start}" missing`);
    for (const [nodeId, node] of Object.entries(tree.nodes)) {
      for (const choice of node.choices) {
        if (choice.next && !tree.nodes[choice.next]) {
          err(`${where} node "${nodeId}": next "${choice.next}" missing`);
        }
        choice.conditions.forEach((c) => {
          if (c.kind === 'questState') quest(c.questId, `${where} node "${nodeId}"`);
          if (c.kind === 'hasItem') item(c.itemId, `${where} node "${nodeId}"`);
        });
        choice.effects.forEach((e) => {
          if (e.kind === 'acceptQuest' || e.kind === 'completeQuest') quest(e.questId, `${where} node "${nodeId}"`);
          if (e.kind === 'giveItem' || e.kind === 'takeItem') item(e.itemId, `${where} node "${nodeId}"`);
          if (e.kind === 'teleport') room(e.roomId, `${where} node "${nodeId}"`);
          if (e.kind === 'startCombat') npc(e.npcId, `${where} node "${nodeId}"`);
        });
      }
    }
  }

  // --- quests ---
  const questGiverIds = new Set(
    Object.values(pack.npcs).flatMap((n) => n.questsOffered.map((q) => `${q}`)),
  );
  for (const q of Object.values(pack.quests)) {
    const where = `quest "${q.id}"`;
    npc(q.giverNpcId, where);
    if (q.turnInNpcId) npc(q.turnInNpcId, where);
    q.prerequisites.questsCompleted.forEach((pq) => quest(pq, where));
    q.rewards.items.forEach((i) => item(i, where));
    q.rewards.abilities.forEach((a) => ability(a, where));
    for (const obj of q.objectives) {
      if (obj.kind === 'kill') npc(obj.npcId, where);
      if (obj.kind === 'fetch') item(obj.itemId, where);
      if (obj.kind === 'deliver') {
        item(obj.itemId, where);
        npc(obj.toNpcId, where);
      }
      if (obj.kind === 'explore') room(obj.roomId, where);
      if (obj.kind === 'talk') npc(obj.npcId, where);
    }
    if (pack.npcs[q.giverNpcId] && !questGiverIds.has(q.id)) {
      warn(`${where} has giver "${q.giverNpcId}" but is not in that NPC's questsOffered`);
    }
    if (pack.npcs[q.giverNpcId] && !npcHomes.has(q.giverNpcId)) {
      warn(`${where}: giver "${q.giverNpcId}" never spawns, quest is unobtainable`);
    }
  }

  // --- abilities ---
  // (shape-checked by zod; nothing to cross-reference)

  // --- reachability: BFS from start room over exits + dialogue teleports ---
  if (pack.rooms[m.startRoomId]) {
    const reachable = new Set<string>([m.startRoomId]);
    const queue = [m.startRoomId];
    const teleportTargets = Object.values(pack.dialogues)
      .flatMap((t) => Object.values(t.nodes))
      .flatMap((n) => n.choices)
      .flatMap((c) => c.effects)
      .flatMap((e) => (e.kind === 'teleport' ? [e.roomId] : []));
    while (queue.length) {
      const cur = pack.rooms[queue.shift()!];
      if (!cur) continue;
      const nexts = [
        ...DIRECTIONS.flatMap((d) => (cur.exits[d] ? [cur.exits[d]!.to] : [])),
        ...(cur.id === m.startRoomId ? [] : []),
      ];
      for (const next of nexts) {
        if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
      // Teleports can be triggered from any room the player can reach a talkable NPC in;
      // approximate: once any room is reachable, teleport targets are reachable.
      for (const t of teleportTargets) {
        if (!reachable.has(t)) {
          reachable.add(t);
          queue.push(t);
        }
      }
    }
    for (const r of Object.values(pack.rooms)) {
      if (!reachable.has(r.id)) warn(`room "${r.id}" is unreachable from the start room`);
    }
  }

  return { errors, warnings };
}

function oppositeOf(dir: (typeof DIRECTIONS)[number]) {
  return ({ n: 's', s: 'n', e: 'w', w: 'e', up: 'down', down: 'up' } as const)[dir];
}
