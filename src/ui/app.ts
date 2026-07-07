import type { Engine } from '../engine/engine';
import { createInput } from './input';
import { createMinimap } from './minimap';
import { createInventoryPanel } from './panels/inventory';
import { createQuestsPanel } from './panels/quests';
import { createStatsPanel } from './panels/stats';
import { createTerminal } from './terminal';

/** Assemble the layout and wire engine events to the panels. */
export function mountApp(root: HTMLElement, engine: Engine): void {
  root.replaceChildren();
  const mainCol = document.createElement('div');
  mainCol.className = 'main-col';
  const sidebar = document.createElement('div');
  sidebar.className = 'sidebar';
  root.append(mainCol, sidebar);

  const terminal = createTerminal(mainCol);
  const input = createInput(mainCol, (text) => {
    terminal.append('echo', `> ${text}`);
    engine.execute(text);
  });

  const stats = createStatsPanel(sidebar);
  const minimap = createMinimap(sidebar);
  const quests = createQuestsPanel(sidebar);
  const inventory = createInventoryPanel(sidebar);

  engine.bus.on((event) => {
    switch (event.type) {
      case 'message':
        terminal.append(event.kind, event.text);
        break;
      case 'statsChanged':
        stats.update(event.snapshot);
        break;
      case 'inventoryChanged':
        inventory.update(event.entries);
        break;
      case 'questsChanged':
        quests.update(event.quests);
        break;
      case 'mapChanged':
        minimap.update(event.snapshot);
        break;
      case 'dialogueChoices':
        input.setPlaceholder(
          event.choices ? `choose 1–${event.choices.length}…` : 'type a command… (help)',
        );
        break;
      default:
        break;
    }
  });

  input.focus();
}
