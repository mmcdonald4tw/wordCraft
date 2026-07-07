import { z } from 'zod';

// ---------------------------------------------------------------------------
// Theme pack schema — the contract between the theme-agnostic engine and a
// content pack. The engine knows RULES (how damage works, how quests advance);
// the pack knows VALUES and WORDS (stats, prices, names, prose).
// All types are inferred from these zod schemas: one definition for both
// runtime validation and static typing.
// ---------------------------------------------------------------------------

export const DIRECTIONS = ['n', 's', 'e', 'w', 'up', 'down'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const OPPOSITE: Record<Direction, Direction> = {
  n: 's', s: 'n', e: 'w', w: 'e', up: 'down', down: 'up',
};

export const DIRECTION_NAMES: Record<Direction, string> = {
  n: 'north', s: 'south', e: 'east', w: 'west', up: 'up', down: 'down',
};

// The engine understands a fixed, small set of status effects; packs supply
// which ones apply, for how long, and what they're called in flavor text.
export const STATUS_IDS = ['poison', 'stun', 'defend', 'strengthened', 'weakened', 'hasted'] as const;
export type StatusId = (typeof STATUS_IDS)[number];
const statusId = z.enum(STATUS_IDS);

const id = z.string().min(1);

// ---------------------------------------------------------------- stats ----

export const statsSchema = z.object({
  maxHp: z.number().int().positive(),
  attack: z.number().int().nonnegative(),
  defense: z.number().int().nonnegative(),
  speed: z.number().int().nonnegative(),
  maxResource: z.number().int().nonnegative(),
});
export type Stats = z.infer<typeof statsSchema>;

const levelStepSchema = z.object({
  xpToNext: z.number().int().positive(),
  statGrowth: statsSchema.partial().default({}),
  unlockAbilities: z.array(id).default([]),
});
export type LevelStep = z.infer<typeof levelStepSchema>;

// ------------------------------------------------------------- manifest ----

export const manifestSchema = z.object({
  id: id,
  name: z.string(),
  version: z.string().default('1.0.0'),
  description: z.string().default(''),
  startRoomId: id,
  respawnRoomId: id,
  player: z.object({
    name: z.string(),
    baseStats: statsSchema,
    startingItems: z.array(id).default([]),
    startingGold: z.number().int().nonnegative().default(0),
    startingAbilities: z.array(id).default([]),
  }),
  // levelCurve[0] holds requirements to reach level 2, etc.
  // Level cap = levelCurve.length + 1.
  levelCurve: z.array(levelStepSchema).min(1),
  terminology: z
    .object({
      currency: z.string().default('gold'),
      resource: z.string().default('stamina'),
      xp: z.string().default('experience'),
    })
    .default({}),
  // Overrides for the engine's default message templates ({placeholders}).
  strings: z.record(z.string()).default({}),
});
export type Manifest = z.infer<typeof manifestSchema>;

// ---------------------------------------------------------------- zones ----

export const zoneSchema = z.object({
  id: id,
  name: z.string(),
  levelRange: z.tuple([z.number().int().positive(), z.number().int().positive()]),
  ambientMessages: z.array(z.string()).default([]),
});
export type Zone = z.infer<typeof zoneSchema>;

// ---------------------------------------------------------------- rooms ----

const doorSchema = z.object({
  id: id, // shared by both sides of the same door
  description: z.string().optional(),
  closed: z.boolean().default(true), // initial state
  locked: z.boolean().default(false),
  keyItemId: id.optional(),
});
export type Door = z.infer<typeof doorSchema>;

const exitSchema = z.object({
  to: id,
  door: doorSchema.optional(),
});
export type Exit = z.infer<typeof exitSchema>;

const roomItemSchema = z.object({
  itemId: id,
  // true = the item is always here again after being taken (forageables);
  // false = one-time pickup.
  respawns: z.boolean().default(false),
});
export type RoomItem = z.infer<typeof roomItemSchema>;

const spawnSchema = z.object({
  npcId: id,
  count: z.number().int().positive().default(1),
  // Seconds until a killed instance returns. Omit for never (unique/story NPCs).
  respawnSeconds: z.number().int().positive().optional(),
});
export type Spawn = z.infer<typeof spawnSchema>;

export const roomSchema = z.object({
  id: id,
  zoneId: id,
  title: z.string(),
  description: z.string(),
  exits: z
    .object({
      n: exitSchema.optional(),
      s: exitSchema.optional(),
      e: exitSchema.optional(),
      w: exitSchema.optional(),
      up: exitSchema.optional(),
      down: exitSchema.optional(),
    })
    .default({}),
  items: z.array(roomItemSchema).default([]),
  spawns: z.array(spawnSchema).default([]),
  safe: z.boolean().default(false), // no combat may start here
  mapPos: z.tuple([z.number().int(), z.number().int()]).optional(),
});
export type Room = z.infer<typeof roomSchema>;

// ---------------------------------------------------------------- items ----

// Effects are fixed engine verbs; packs supply the numbers and words.
const itemEffectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('heal'), amount: z.number().int().positive() }),
  z.object({ kind: z.literal('restoreResource'), amount: z.number().int().positive() }),
  z.object({ kind: z.literal('damage'), amount: z.number().int().positive() }), // used on enemy in combat
  z.object({
    kind: z.literal('applyStatus'),
    status: statusId,
    duration: z.number().int().positive(),
    potency: z.number().int().positive().default(1),
    target: z.enum(['self', 'enemy']).default('self'),
  }),
  z.object({ kind: z.literal('cureStatus'), status: statusId }),
  z.object({ kind: z.literal('setFlag'), flag: z.string(), value: z.boolean().default(true) }),
]);
export type ItemEffect = z.infer<typeof itemEffectSchema>;

const itemBase = z.object({
  id: id,
  name: z.string(),
  description: z.string(),
  aliases: z.array(z.string()).default([]),
  value: z.number().int().nonnegative().default(0), // base price; 0 = unsellable
});

export const itemSchema = z.discriminatedUnion('kind', [
  itemBase.extend({
    kind: z.literal('weapon'),
    attack: z.number().int().positive(),
    speedMod: z.number().int().default(0),
    // "{attacker} swollops {target} with the frying pan"
    hitFlavor: z.array(z.string()).default([]),
  }),
  itemBase.extend({
    kind: z.literal('armor'),
    defense: z.number().int().positive(),
  }),
  itemBase.extend({
    kind: z.literal('consumable'),
    effects: z.array(itemEffectSchema).min(1),
    combatUsable: z.boolean().default(true),
    useVerb: z.string().default('use'), // "eat", "drink" — flavor for messages
    useFlavor: z.string().optional(), // "It tastes of frogskins and rotten fish!"
  }),
  itemBase.extend({ kind: z.literal('key') }),
  itemBase.extend({ kind: z.literal('quest') }), // undroppable, unsellable
  itemBase.extend({ kind: z.literal('junk') }),
]);
export type Item = z.infer<typeof itemSchema>;

// ----------------------------------------------------------------- npcs ----

export const npcSchema = z.object({
  id: id,
  name: z.string(), // "the Fleshlumpeater"
  aliases: z.array(z.string()).default([]),
  description: z.string(),
  level: z.number().int().positive().default(1),
  stats: statsSchema,
  xpReward: z.number().int().nonnegative().default(0),
  goldReward: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).optional(),
  lootTable: z.array(z.object({ itemId: id, chance: z.number().min(0).max(1) })).default([]),
  abilities: z.array(id).default([]),
  behavior: z
    .object({
      aggressive: z.boolean().default(false),
      fleesBelowHpPct: z.number().min(0).max(1).optional(),
    })
    .default({}),
  combatFlavor: z
    .object({
      attack: z.array(z.string()).default([]), // "{attacker} tries to swallomp {target}!"
      death: z.string().optional(),
      aggro: z.string().optional(), // shown when it attacks on sight
    })
    .default({}),
  dialogueId: id.optional(), // presence makes the NPC talkable
  shop: z
    .object({
      buys: z.boolean().default(true),
      // shop sells to player at price ?? round(value * sellMultiplier)
      sellMultiplier: z.number().positive().default(1),
      // shop buys from player at round(value * buyMultiplier)
      buyMultiplier: z.number().positive().default(0.5),
      stock: z.array(z.object({ itemId: id, price: z.number().int().positive().optional() })),
    })
    .optional(),
  services: z
    .array(
      z.object({
        kind: z.enum(['heal']),
        price: z.number().int().nonnegative(),
        label: z.string(), // dialogue choice text, e.g. "Blow me a golden phizzwizard (10 guineas)"
        flavor: z.string().optional(),
      }),
    )
    .default([]),
  questsOffered: z.array(id).default([]),
});
export type Npc = z.infer<typeof npcSchema>;

// ------------------------------------------------------------- dialogue ----

const conditionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('questState'),
    questId: id,
    state: z.enum(['unavailable', 'available', 'active', 'readyToTurnIn', 'completed']),
  }),
  z.object({ kind: z.literal('hasItem'), itemId: id, count: z.number().int().positive().default(1) }),
  z.object({ kind: z.literal('minLevel'), level: z.number().int().positive() }),
  z.object({ kind: z.literal('flag'), flag: z.string(), value: z.boolean().default(true) }),
]);
export type Condition = z.infer<typeof conditionSchema>;

const effectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('acceptQuest'), questId: id }),
  z.object({ kind: z.literal('completeQuest'), questId: id }),
  z.object({ kind: z.literal('giveItem'), itemId: id, count: z.number().int().positive().default(1) }),
  z.object({ kind: z.literal('takeItem'), itemId: id, count: z.number().int().positive().default(1) }),
  z.object({ kind: z.literal('giveGold'), amount: z.number().int().positive() }),
  z.object({ kind: z.literal('takeGold'), amount: z.number().int().positive() }),
  z.object({ kind: z.literal('heal'), amount: z.union([z.number().int().positive(), z.literal('full')]) }),
  z.object({ kind: z.literal('setFlag'), flag: z.string(), value: z.boolean().default(true) }),
  z.object({ kind: z.literal('teleport'), roomId: id }),
  z.object({ kind: z.literal('startCombat'), npcId: id }),
]);
export type Effect = z.infer<typeof effectSchema>;

const dialogueChoiceSchema = z.object({
  text: z.string(), // the player's line
  conditions: z.array(conditionSchema).default([]), // hidden when unmet
  effects: z.array(effectSchema).default([]),
  next: z.string().optional(), // node id; absent = conversation ends
});
export type DialogueChoice = z.infer<typeof dialogueChoiceSchema>;

const dialogueNodeSchema = z.object({
  text: z.string(), // the NPC's line
  choices: z.array(dialogueChoiceSchema).default([]),
});
export type DialogueNode = z.infer<typeof dialogueNodeSchema>;

export const dialogueTreeSchema = z.object({
  id: id,
  start: z.string(),
  nodes: z.record(dialogueNodeSchema),
});
export type DialogueTree = z.infer<typeof dialogueTreeSchema>;

// --------------------------------------------------------------- quests ----

const objectiveSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('kill'), npcId: id, count: z.number().int().positive(), label: z.string() }),
  z.object({ kind: z.literal('fetch'), itemId: id, count: z.number().int().positive(), label: z.string() }),
  z.object({ kind: z.literal('deliver'), itemId: id, toNpcId: id, label: z.string() }),
  z.object({ kind: z.literal('explore'), roomId: id, label: z.string() }),
  z.object({ kind: z.literal('talk'), npcId: id, label: z.string() }),
]);
export type Objective = z.infer<typeof objectiveSchema>;

export const questSchema = z.object({
  id: id,
  name: z.string(),
  giverNpcId: id,
  turnInNpcId: id.optional(), // defaults to giver
  offerText: z.string(), // NPC pitch when offering the quest
  descriptionActive: z.string(), // quest log text while active
  turnInText: z.string(), // NPC line on completion
  prerequisites: z
    .object({
      minLevel: z.number().int().positive().optional(),
      questsCompleted: z.array(id).default([]),
      flags: z.array(z.string()).default([]),
    })
    .default({}),
  objectives: z.array(objectiveSchema).min(1),
  rewards: z
    .object({
      xp: z.number().int().nonnegative().default(0),
      gold: z.number().int().nonnegative().default(0),
      items: z.array(id).default([]),
      flags: z.array(z.string()).default([]),
      abilities: z.array(id).default([]),
    })
    .default({}),
});
export type Quest = z.infer<typeof questSchema>;

// ------------------------------------------------------------ abilities ----

const abilityEffectSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('damage'),
    multiplier: z.number().positive(), // vs. the user's attack stat
    flat: z.number().int().default(0),
  }),
  z.object({ kind: z.literal('heal'), amount: z.number().int().positive() }),
  z.object({
    kind: z.literal('applyStatus'),
    status: statusId,
    duration: z.number().int().positive(),
    potency: z.number().int().positive().default(1),
    target: z.enum(['self', 'enemy']),
    chance: z.number().min(0).max(1).default(1),
  }),
]);
export type AbilityEffect = z.infer<typeof abilityEffectSchema>;

export const abilitySchema = z.object({
  id: id,
  name: z.string(),
  description: z.string(),
  resourceCost: z.number().int().nonnegative(),
  cooldownRounds: z.number().int().nonnegative().default(0),
  effects: z.array(abilityEffectSchema).min(1),
  flavor: z.string(), // "{attacker} lets rip a thunderous whizzpopper at {target}!"
  usableBy: z.enum(['player', 'npc', 'both']).default('player'),
});
export type Ability = z.infer<typeof abilitySchema>;

// ----------------------------------------------------------- assembled -----

export interface Pack {
  manifest: Manifest;
  zones: Record<string, Zone>;
  rooms: Record<string, Room>;
  items: Record<string, Item>;
  npcs: Record<string, Npc>;
  dialogues: Record<string, DialogueTree>;
  quests: Record<string, Quest>;
  abilities: Record<string, Ability>;
}

// Shapes of the raw pack files (arrays; the loader indexes them into maps).
export const packFileSchemas = {
  'manifest.json': manifestSchema,
  'zones.json': z.array(zoneSchema),
  'rooms.json': z.array(roomSchema),
  'items.json': z.array(itemSchema),
  'npcs.json': z.array(npcSchema),
  'dialogue.json': z.array(dialogueTreeSchema),
  'quests.json': z.array(questSchema),
  'abilities.json': z.array(abilitySchema),
} as const;
export type PackFileName = keyof typeof packFileSchemas;
export const PACK_FILE_NAMES = Object.keys(packFileSchemas) as PackFileName[];
