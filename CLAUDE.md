# CLAUDE.md — agent onboarding for wordCraft

wordCraft is a single-player web MUD ("single-user dungeon") whose engine is
**100% theme-agnostic**: every zone, room, NPC, item, quest, number, and line
of prose loads from a swappable JSON "theme pack". Shipped packs: `bfg`
(Roald Dahl's The BFG — the real game) and `test-mini` (tiny fixture, doubles
as the test pack).

**First decision on any task: is this a CONTENT change or an ENGINE change?**
Content (new story, new quest, rebalance, new rooms/NPCs/items, new theme)
= edit or create a pack under `public/packs/` — never touch `src/` for this.
Engine (new mechanic, new command, UI, bug) = `src/`. When a story need seems
to require engine work, check `docs/THEME_PACK_GUIDE.md` first — flags +
dialogue effects + teleports cover most story logic.

## Commands

```bash
npm run dev                  # play at http://localhost:5199 (strictPort; ?pack=test-mini for fixture)
npm test                     # vitest suite + validates every shipped pack
npm run validate -- <id>     # validate one pack (schema + crossref + content health)
npm run typecheck            # tsc --noEmit
npm run build                # typecheck + static production build to dist/
```

## Architecture map

```
public/packs/<id>/     8 JSON files per pack — ALL content and numbers
src/pack/
  schema.ts            zod schemas = the pack contract; ALL pack types are z.infer'd from here
  loader.ts            fetch/assemble/deep-freeze; PackError with precise issues
  crossref.ts          referential integrity + content-health warnings
src/engine/            HEADLESS game engine (no DOM, no timers, no Date/random outside rng)
  engine.ts            facade: execute(input), tick(), save/load — the ONLY surface UI/tests touch
  state.ts             GameState (= the save file) + Ctx {pack, state, bus, rng}
  events.ts            GameEvent union + EventBus — the ONLY engine→UI channel
  snapshots.ts         builds display-ready snapshots; emitted after every execute()/tick()
  strings.ts           DEFAULT_STRINGS templates; packs override via manifest.strings; use t()/sayT()
  stats.ts             derived stats (base + level growth + equipment + statuses) — computed, never stored
  rng.ts               seeded mulberry32; ALL randomness goes through ctx.rng
  parser/              commands.ts (verb registry), matcher.ts (fuzzy targets), parser.ts (dispatch)
  systems/             movement, inventory, combat, dialogue, shop, quests, progression, respawn
  persistence.ts       SaveManager over injected StorageLike (localStorage in browser, Map in tests)
src/ui/                vanilla-DOM: terminal, input, panels/, minimap; subscribes to bus, patches DOM
scripts/validate-pack.ts   CLI sharing the exact runtime validation code path
tests/                 fixtures.ts (makeGame/run/choose/ticks helpers) + suites
```

## Invariants — do not break these

1. **Engine stays headless.** Nothing under `src/engine/` may touch
   `document`, `window`, `setInterval`, `localStorage`, `Math.random`, or
   `Date.now` (exception: `engine.ts` seeds from Date.now, `persistence.ts`
   timestamps saves). Time = the host calling `tick()`; randomness = `ctx.rng`.
   This is what makes the whole game deterministic and testable in node.
2. **UI talks to the engine only via the EventBus** and `engine.execute()`.
   Panels render event snapshots; they never read `GameState` or the pack.
   If the UI needs new data, extend a snapshot in `snapshots.ts`.
3. **GameState is the save file.** Everything in it must be plain
   JSON-serializable data — no functions, no class instances, no pack objects.
   The pack is immutable (deep-frozen). Never copy pack data into state;
   derive at read time (see `stats.ts`).
4. **Player-facing engine text goes through `t()`/`sayT()`** with a key in
   `DEFAULT_STRINGS`, so packs can re-voice it. No hardcoded English in
   systems (rare structural glue like list separators is fine).
5. **Packs ship with zero validator errors AND zero warnings** —
   `tests/packs.test.ts` enforces this. Fix the content, don't relax the test.
6. **`tests/bfg-story.test.ts` guards the BFG critical story path.** Content
   edits must keep it green; when authoring a new pack, add an equivalent
   story-spine test.
7. Combat/dialogue state is transient: nulled on save (`persistence.ts`),
   rebuilt from the world on load. Keep it that way.

## Extension points (engine changes, smallest-first)

- **New command/verb:** add to `COMMANDS` in `src/engine/parser/commands.ts`
  (aliases included). Session-level commands (like save/load) live in
  `engine.ts` `buildExtraCommands`.
- **New dialogue effect or condition:** schema union in `schema.ts` →
  handle in `systems/dialogue.ts` (`applyEffects`/`checkCondition`) →
  cross-ref check in `crossref.ts` if it references ids.
- **New quest objective kind:** schema union → `systems/quests.ts`
  (progress hook + `objectiveProgress`) → `crossref.ts` → a test in
  `tests/quests.test.ts` + support in `test-mini`.
- **New status effect:** `STATUS_IDS` in `schema.ts` → modifiers in
  `stats.ts` and/or round handling in `systems/combat.ts`.
- **New item kind / NPC service kind:** schema union → the relevant system →
  `crossref.ts`.
- **New engine string:** add the key to `DEFAULT_STRINGS` (never inline text).

Pattern: schema → system → crossref → test-mini exercises it → test.
`test-mini` must stay a complete miniature: if you add a mechanic, add it there.

## Testing conventions

- Tests build a real engine via `makeGame()` in `tests/fixtures.ts` (seeded,
  default 42) and drive it with `run('n', 'get key', ...)`, `choose('Accept')`
  (dialogue by text match), and `ticks(n)` / `tickUntilCombatOver()`.
- Same seed ⇒ identical outcomes. Don't assert exact combat numbers unless the
  test controls the seed AND the assertion is about the mechanic, not balance
  (see the death-penalty test for the right looseness).
- Persistence tests inject `MemoryStorage`; never touch real localStorage.

## Docs

- `README.md` — player/user-facing overview.
- `docs/THEME_PACK_GUIDE.md` — the detailed pack-authoring guide (field
  semantics, engine mechanics to design around, balance formulas, warning
  traps, soft-lock avoidance, and an LLM authoring prompt template). Read it
  before any content work.
