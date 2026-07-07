# wordCraft

A **single-user dungeon (SUD)** — a web-based, single-player text adventure in the
tradition of MUDs: zones of rooms, doors and keys, NPCs, shops, quests, auto-round
combat, and character progression.

The twist: the engine is **100% theme-agnostic**. Every zone, room, NPC, item,
quest, ability, line of flavor text — even the words for money and experience —
comes from a swappable **theme pack** of JSON files. The first shipped pack is
Roald Dahl's *The BFG*: you play Sophie, from the orphanage at the witching hour
to the capture of the Fleshlumpeater. Drop in a new pack and the same engine
plays a completely different story. No engine changes required.

## Quick start

```bash
npm install
npm run dev        # play at http://localhost:5199 (the BFG pack)
```

Other packs: `http://localhost:5199/?pack=test-mini`

```bash
npm test                    # engine test suite + validation of every shipped pack
npm run validate -- bfg     # validate one pack (schema + cross-references)
npm run build               # typecheck + static production build (dist/)
```

## Playing

Type commands in the input bar. The side panels track your stats, explored map,
quests, and inventory.

| Command | Effect |
|---|---|
| `n` `s` `e` `w` `up` `down` | walk (also `go north` etc.) |
| `look` / `l`, `examine <thing>` / `x` | describe room / inspect |
| `get` `drop` `inventory`/`i` `equip` `use` | items |
| `open` / `close` / `unlock <door or direction>` | doors (auto-unlocks if you hold the key) |
| `talk <someone>` then `1`/`2`/`3`… | conversations, quests, services |
| `list` `buy <item>` `sell <item>` | shops |
| `attack <target>` / `k` | start combat (rounds tick automatically) |
| `defend` `flee` `cast <ability>` `use <item>` | combat actions between rounds |
| `quests`/`q` `score` `abilities` `help` | info |
| `save [1-3]` `load [1-3\|auto]` `saves` | persistence (localStorage; autosaves at quests/levels/zones) |

Combat runs in MUD-style automatic rounds (one every 3 seconds). Between rounds
you queue one tactical action: a basic attack, defend (halve incoming damage),
an ability, a combat item, or an attempt to flee. Death sends you to the pack's
respawn room minus 10% of your money.

## Architecture

```
public/packs/<id>/   theme packs: 8 JSON files, all content and numbers
src/pack/            zod schemas (the pack contract), loader, cross-ref validator
src/engine/          headless game engine — no DOM, no timers
  engine.ts          facade: execute(input), tick(), save/load
  events.ts          typed event bus; the ONLY channel from engine to UI
  state.ts           GameState: every mutable value, JSON-serializable (= save file)
  parser/            command parsing + fuzzy target matching
  systems/           movement, inventory, combat, dialogue, shop, quests, progression, respawn
src/ui/              vanilla-DOM terminal, command input, side panels, canvas minimap
scripts/             validate-pack.ts CLI
tests/               vitest suite; test-mini pack doubles as the fixture
```

Rules live in the engine; **values and words live in the pack**. The engine
knows *how* damage works — the pack says how hard a trogglehumper hits. The
engine knows *how* quests advance — the pack says what the quest is.

Saves are the `GameState` object serialized as-is, keyed by pack id, so packs
and saves never mix.

## Writing a theme pack

**The detailed guide is [`docs/THEME_PACK_GUIDE.md`](docs/THEME_PACK_GUIDE.md)** —
field-by-field semantics, the engine mechanics packs must design around,
balance formulas, soft-lock avoidance, and a ready-made prompt for
LLM-assisted authoring. (Agentic developers should start with
[`CLAUDE.md`](CLAUDE.md).) The short version:

A pack is a directory under `public/packs/<id>/` with 8 files:
`manifest.json`, `zones.json`, `rooms.json`, `items.json`, `npcs.json`,
`dialogue.json`, `quests.json`, `abilities.json`. The authoritative shapes are
the zod schemas in `src/pack/schema.ts`; `test-mini` is a minimal worked example.

The intended workflow is **LLM-assisted authoring**: hand an LLM the schema
file, a pack outline for your source story (zones, quest arc, tone), and the
validator loop:

```bash
npm run validate -- mypack   # fails loudly with precise paths on any problem
```

The validator checks JSON shape, referential integrity (every id resolves,
door pairs agree), and content health (unreachable rooms, unobtainable quests,
mobs out of a zone's level band, one-way exits). `npm test` runs the same
validation over every shipped pack, so broken content can't ship.

Highlights of what a pack controls:
- **manifest** — player identity/stats, level curve, start/respawn rooms, and
  `terminology` + `strings` overrides so even engine messages speak in-theme.
- **rooms** — exits in 6 directions, doors (open/locked/keyed), item spawns
  (one-time or foraging respawns), NPC spawns with respawn timers, safe rooms.
- **npcs** — stats and aggression, loot, dialogue tree, shop stock, heal
  services, quests offered. Quest offers/turn-ins appear automatically as
  numbered dialogue choices; packs only write the prose.
- **quests** — objectives of five kinds (kill / fetch / deliver / explore /
  talk), prerequisites, rewards including flags and abilities.
- **dialogue** — branching trees whose choices are gated by conditions
  (quest state, items, level, flags) and fire effects (give/take items, gold,
  teleports for story travel, even starting a scripted fight).
