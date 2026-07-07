# Theme Pack Authoring Guide

How to reskin wordCraft with a completely new fantasy story — *The Hobbit*,
*Alice in Wonderland*, *Howl's Moving Castle* — **without touching a line of
engine code**. This is the detailed companion to the README overview, written
so a human or an LLM agent can author a pack from scratch.

The proven workflow (it's how the shipped BFG pack was built): hand this guide,
`src/pack/schema.ts`, and the `test-mini` example to an LLM agent, and have it
iterate against the validator until clean. A ready-to-use prompt is at the
bottom of this document.

---

## 1. The mental model

**The engine knows rules. The pack knows values and words.**

The engine knows *how* damage is computed — the pack says how hard a
trogglehumper hits. The engine knows *how* quests advance — the pack says what
the quest is. If you find yourself wanting an engine change to express your
story, first check whether a combination of flags, dialogue effects, and
teleports gets you there (it usually does).

A pack is a directory `public/packs/<id>/` containing exactly 8 files:

| File | Contains |
|---|---|
| `manifest.json` | player identity, level curve, start/respawn rooms, terminology, string overrides |
| `zones.json` | themed regions with level ranges and ambient flavor |
| `rooms.json` | the world graph: exits, doors, item spawns, NPC spawns |
| `items.json` | weapons, armor, consumables, keys, quest items, junk |
| `npcs.json` | stats, aggression, loot, dialogue/shop/service/quest hooks |
| `dialogue.json` | branching conversation trees with conditions and effects |
| `quests.json` | objectives, prerequisites, rewards |
| `abilities.json` | player and NPC combat abilities |

The authoritative shapes are the zod schemas in `src/pack/schema.ts` — when
this guide and the schema disagree, the schema wins. All ids are plain strings,
namespaced per type (an item and a room may share an id; two rooms may not).

## 2. Validation loop (do this constantly)

```bash
npm run validate -- <packId>   # schema + cross-reference + content health
npm test                       # also validates every shipped pack
```

Shipped packs must produce **zero errors AND zero warnings** —
`tests/packs.test.ts` fails on any warning. The warning traps:

- **One-way exits.** Every `exits.n: {to: "x"}` needs the reciprocal
  `exits.s: {to: ...}` on room `x`.
- **Door pairs.** Both sides of a door must declare it with the **same `id`**
  and identical `closed`/`locked`/`keyItemId`.
- **Orphan NPCs.** Every NPC must appear in some room's `spawns`.
- **Unlisted quests.** A quest's `giverNpcId` must list the quest id in its
  `questsOffered`, and that giver must spawn somewhere.
- **Level mismatch.** NPC `level` should be within ±2 of its zone's `levelRange`.
- **Unreachable rooms.** Every room must be reachable from `startRoomId` via
  exits or dialogue `teleport` effects.
- **Sourceless fetch items.** Fetch-quest items need an obtainable source:
  a room item with `"respawns": true` (forageable) or an NPC `lootTable` drop.

## 3. manifest.json

```jsonc
{
  "id": "mypack",                  // must equal the directory name
  "name": "My Story",
  "version": "1.0.0",
  "startRoomId": "first_room",
  "respawnRoomId": "safe_home",    // where the player wakes after death
  "player": {
    "name": "Hero",
    "baseStats": { "maxHp": 30, "attack": 5, "defense": 2, "speed": 6, "maxResource": 12 },
    "startingItems": ["old_cloak"],
    "startingGold": 5,
    "startingAbilities": ["dodge"]
  },
  "levelCurve": [ /* 9 steps = level cap 10; see §10 balance */ ],
  "terminology": { "currency": "shillings", "resource": "Grit", "xp": "Renown" },
  "strings": { /* engine message overrides, see below */ }
}
```

- `levelCurve[i]` holds `xpToNext` (to reach level i+2), `statGrowth`
  (partial stats added on level-up), and optional `unlockAbilities`.
  **Level cap = levelCurve.length + 1.**
- `terminology` renames money/resource/XP everywhere (UI, messages, shops).
- `strings` overrides any key in `DEFAULT_STRINGS` (`src/engine/strings.ts`)
  with `{placeholder}` templates. Overriding ~10–15 keys (welcome,
  deathMessage, levelUp, combatVictory, questCompleted, noCombatHere...) is the
  cheapest way to make the whole engine speak in your story's voice.

## 4. zones.json and rooms.json

Zones are thematic groupings with an advisory `levelRange` (shown on zone
entry, used by validator warnings) and optional `ambientMessages` — flavor
lines that fire randomly while the player idles there.

Rooms:

```jsonc
{
  "id": "smial_kitchen",
  "zoneId": "shire",
  "title": "The Kitchen at Bag End",       // shown as the room header
  "description": "Two to four sentences of prose.",
  "exits": {
    "n": { "to": "pantry" },
    "e": { "to": "front_hall",
           "door": { "id": "round_door", "description": "perfectly round green door",
                     "closed": true, "locked": true, "keyItemId": "brass_key" } }
  },
  "items": [ { "itemId": "seed_cake" },                      // one-time pickup
             { "itemId": "mushroom", "respawns": true } ],   // infinite forage
  "spawns": [ { "npcId": "goblin", "count": 2, "respawnSeconds": 90 } ],
  "safe": true,          // no combat can start here (hubs, homes)
  "mapPos": [2, -1]      // optional minimap override; usually omit (auto BFS layout)
}
```

- Directions: `n s e w up down`.
- Omit `respawnSeconds` on a spawn for never-respawning unique/story NPCs.
- `safe: true` rooms are where you put quest hubs, shops, and healers.
- Locked doors + a findable key = classic gating. The engine auto-unlocks on
  `open` if the player holds the key.

## 5. items.json

Discriminated union on `kind`:

- `weapon` — `attack` (+N), optional `speedMod`, optional `hitFlavor`
  (array of attack lines; `{attacker}`, `{target}`, `{damage}` placeholders).
- `armor` — `defense` (+N).
- `consumable` — `effects` array, `combatUsable` (default true), `useVerb`
  ("eat"/"drink"/"throw"), optional `useFlavor` line. Effect kinds:
  `heal`, `restoreResource`, `damage` (enemy, combat only),
  `applyStatus` (self or enemy), `cureStatus`, `setFlag`.
- `key` — opens doors whose `keyItemId` matches. Undroppable, unsellable.
- `quest` — story items. Undroppable, unsellable.
- `junk` — flavor/sellables (loot with `value` > 0).

`value: 0` means unsellable. Shop prices derive from `value` (see §7).

Statuses available everywhere they appear: `poison` (2×potency damage per
round), `stun` (skip a round), `defend` (halve incoming damage),
`strengthened` (+25% attack), `weakened` (−25% attack), `hasted` (+2×potency
speed). The engine owns these six; packs choose where they apply and what the
flavor text calls them.

## 6. npcs.json

```jsonc
{
  "id": "innkeeper",
  "name": "Barliman the innkeeper",   // used mid-sentence: keep lowercase articles
  "aliases": ["barliman", "innkeeper"],
  "description": "Shown on examine.",
  "level": 3,
  "stats": { "maxHp": 30, "attack": 8, "defense": 2, "speed": 3, "maxResource": 0 },
  "xpReward": 20, "goldReward": [2, 6],
  "lootTable": [ { "itemId": "room_key", "chance": 0.5 } ],
  "abilities": ["bar_brawl"],
  "behavior": { "aggressive": false, "fleesBelowHpPct": 0.25 },
  "combatFlavor": { "attack": ["{attacker} swings a tankard at {target}"],
                    "death": "…", "aggro": "…shown when it attacks on sight" },
  "dialogueId": "innkeeper_talk",
  "shop": { "buys": true, "sellMultiplier": 1, "buyMultiplier": 0.5,
            "stock": [ { "itemId": "ale" }, { "itemId": "pony", "price": 120 } ] },
  "services": [ { "kind": "heal", "price": 8, "label": "A hot meal and a bed (8 shillings)",
                  "flavor": "You sleep like a hobbit." } ],
  "questsOffered": ["find_the_ring"]
}
```

The big convenience: **quest offers, turn-ins, services, and the shop appear
automatically as numbered dialogue choices.** You never hand-write
"accept quest" plumbing — an NPC with `questsOffered` and no dialogue tree at
all still works as a quest giver. Dialogue trees are for story and flavor.

`aggressive: true` NPCs attack the moment the player enters their room
(unless the room is `safe`). Same-id NPCs can spawn in several rooms (the BFG
stands in both his cave and Hyde Park).

## 7. Shops and services

- Shop **sells** to the player at `stock[].price` if set, else
  `round(item.value × sellMultiplier)`.
- Shop **buys** from the player at `round(item.value × buyMultiplier)`
  (only if `buys: true`; never keys/quest items/value-0 items).
- `services` currently supports `kind: "heal"` — a paid full heal presented as
  a dialogue choice with your `label` and `flavor`.

## 8. dialogue.json

Trees of nodes. Each node = one NPC line + player choices. Each choice may
have `conditions` (hidden unless all pass) and `effects` (fired when picked),
and a `next` node id (omit to end the conversation).

Conditions: `questState` (unavailable/available/active/readyToTurnIn/completed),
`hasItem`, `minLevel`, `flag`.

Effects: `acceptQuest`, `completeQuest`, `giveItem`, `takeItem`, `giveGold`,
`takeGold`, `heal`, `setFlag`, `teleport`, `startCombat`.

The two story workhorses:

- **`teleport`** — travel the world graph can't express (the BFG's snatch, the
  ride to London). Gate the choice with a `questState`/`flag` condition so it
  appears at the right story moment. For repeatable travel, leave the choice
  visible once its flag is set — a round-trip is just two gated choices on two
  NPCs.
- **`startCombat`** — scripted fights (the palace-garden finale). Spawn a
  dedicated NPC (non-aggressive so it waits) and trigger it from dialogue.

**Avoid soft-locks:** never let a one-way `teleport` fire while a quest that
must be turned in *behind* it is still incomplete. Gate the teleport on
`questState: completed` for that quest — the engine puts the `[Complete]`
choice in the same conversation, so the player literally cannot leave without
the option to finish. (See `bfg_village_talk` in the BFG pack for the pattern.)

## 9. quests.json

Objective kinds and their mechanics — design around these:

| Kind | Completes when | Notes |
|---|---|---|
| `kill` | player has killed `count` of `npcId` | counted from acceptance |
| `fetch` | player **holds** `count` of `itemId` at turn-in | items consumed on turn-in; needs a source (§2) |
| `deliver` | player talks to `toNpcId` while holding `itemId` | **item is auto-granted on accept — don't also place it in the world**; consumed on delivery |
| `explore` | player enters `roomId` | fires even if already standing there on accept |
| `talk` | player talks to `npcId` | fires on any conversation with them |

All objectives of a quest must complete; turn-in happens by talking to
`turnInNpcId` (defaults to giver). You write three prose fields per quest:
`offerText` (the pitch), `descriptionActive` (quest log), `turnInText`
(completion line). Rewards: `xp`, `gold`, `items`, `flags`, `abilities`.

Chain the main arc with `prerequisites.questsCompleted` (+ `minLevel` to pace
against the level curve). Use rewarded `flags` to unlock dialogue branches.

## 10. abilities.json and combat balance

Ability effects: `damage` (`multiplier` × user's attack, + optional `flat`),
`heal`, `applyStatus` (with `chance`, `target: self|enemy`). Set `usableBy`:
`player`, `npc`, or `both`. `flavor` is the line shown on use.

Combat math (engine-fixed):
- damage = `max(1, attack − defense)` ± 25%, 5% crit ×2
- rounds every 3 seconds; the player queues one action between rounds
- flee chance ≈ 55% ± 5% per point of speed difference (clamped 20–90%)
- out of combat: ~4% maxHp + ~10% maxResource regen per 3s
- death: respawn at `respawnRoomId`, −10% gold

**Balance formulas that produced a well-paced pack** (player base
`{30 hp, 5 atk, 2 def, 6 spd, 12 res}`, growth ≈ +6 hp / +1–2 atk per level):

- Level-L mob: `maxHp ≈ 8+6L`, `attack ≈ 3+2L`, `defense ≈ max(0, L−1)`,
  `speed 2–5`, `xpReward ≈ 8+5L`
- Bosses: ×1.6 HP, +2 attack, ×2 XP for their level
- Weapons +2…+8 attack and armor +1…+5 defense across the whole game
- `xpToNext` curve: 30, 55, 90, 130, 180, 240, 310, 390, 480 (cap 10)

## 11. Recommended authoring order

1. Manifest + zones + the room graph (validate: kills reachability/door errors early)
2. Items, then NPCs placed into spawns (validate)
3. Quest chain with prerequisites (validate — giver/source warnings)
4. Dialogue trees, story teleports, scripted fights (validate)
5. String overrides + ambient messages for voice
6. `npm test`, then play it: `npm run dev` → `http://localhost:5199/?pack=<id>`
7. Add a story-spine test like `tests/bfg-story.test.ts` so future edits can't
   break your critical path (boost player HP in the test to make fights
   outcome-proof — the test guards flow, not balance)

## 12. Prompt template for LLM-assisted authoring

> You are authoring a theme pack for the wordCraft engine in this repo. Read
> `docs/THEME_PACK_GUIDE.md` in full, then `src/pack/schema.ts` (the exact
> shapes), then skim `public/packs/test-mini/` (minimal example) and
> `public/packs/bfg/` (full example). Write the 8 JSON files under
> `public/packs/<id>/` for the story **<YOUR STORY>**, with: <N> zones,
> <N> rooms, a main quest arc of <N> chained quests following the plot,
> 2 optional side quests, a safe hub with a quest-giver/shop/heal NPC, and
> the balance formulas from §10 of the guide. Use the story's narrative voice
> throughout, including ~12 manifest.strings overrides. Iterate with
> `npm run validate -- <id>` until ZERO errors and ZERO warnings, then run
> `npm test` and make sure everything passes.

---

*If you genuinely need a mechanic the engine lacks (a new status, objective
kind, or dialogue effect), see the "extension points" section of `CLAUDE.md` —
each is a small, well-defined set of touch points.*
