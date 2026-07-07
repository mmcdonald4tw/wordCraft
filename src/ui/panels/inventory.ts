import type { InventoryEntry } from '../../engine/events';

export function createInventoryPanel(parent: HTMLElement): { update(entries: InventoryEntry[]): void } {
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `<h2>Inventory</h2><div class="inv-list"></div>`;
  parent.appendChild(panel);
  const list = panel.querySelector('.inv-list') as HTMLElement;

  return {
    update(entries: InventoryEntry[]) {
      list.replaceChildren();
      if (!entries.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-note';
        empty.textContent = 'nothing';
        list.appendChild(empty);
        return;
      }
      for (const entry of entries) {
        const row = document.createElement('div');
        row.className = 'inv-entry';
        const name = document.createElement('span');
        name.textContent = entry.count > 1 ? `${entry.name} ×${entry.count}` : entry.name;
        const mark = document.createElement('span');
        mark.className = 'equipped-mark';
        mark.textContent = entry.equipped ? '[E]' : '';
        row.append(name, mark);
        list.appendChild(row);
      }
    },
  };
}
