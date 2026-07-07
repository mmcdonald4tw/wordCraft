import type { Ctx } from '../state';
import { sayT } from '../strings';
import { inCombat } from '../systems/combat';
import { choose, endDialogue } from '../systems/dialogue';
import { go } from '../systems/movement';
import { buildRegistry, directionShortcut, type Command } from './commands';

const registry = buildRegistry();

export interface ExtraCommands {
  [verb: string]: (ctx: Ctx, args: string[]) => void;
}

export function executeInput(ctx: Ctx, input: string, extra: ExtraCommands = {}): void {
  const trimmed = input.trim();
  if (!trimmed) return;

  // While in a conversation, bare numbers pick a dialogue option.
  if (ctx.state.dialogue && /^\d+$/.test(trimmed)) {
    choose(ctx, parseInt(trimmed, 10));
    return;
  }
  // Any other command steps out of the conversation first.
  if (ctx.state.dialogue) endDialogue(ctx);

  const [verbRaw, ...args] = trimmed.split(/\s+/);
  const verb = verbRaw.toLowerCase();

  // Bare direction: "north", "n", "up"...
  const dir = directionShortcut(verb);
  if (dir && !args.length) {
    if (inCombat(ctx)) {
      sayT(ctx, 'error', 'combatNoLeave');
      return;
    }
    go(ctx, dir);
    return;
  }

  if (extra[verb]) {
    extra[verb](ctx, args);
    return;
  }

  const command: Command | undefined = registry.get(verb);
  if (!command) {
    sayT(ctx, 'error', 'unknownCommand');
    return;
  }
  if (command.blockedInCombat && inCombat(ctx)) {
    sayT(ctx, 'error', 'combatNoLeave');
    return;
  }
  command.handler(ctx, args);
}
