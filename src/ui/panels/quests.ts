import type { QuestSnapshot } from '../../engine/events';

export function createQuestsPanel(parent: HTMLElement): { update(quests: QuestSnapshot[]): void } {
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `<h2>Quests</h2><div class="quest-list"></div>`;
  parent.appendChild(panel);
  const list = panel.querySelector('.quest-list') as HTMLElement;

  return {
    update(quests: QuestSnapshot[]) {
      list.replaceChildren();
      const open = quests.filter((q) => q.status !== 'completed');
      const doneCount = quests.length - open.length;
      if (!open.length && !doneCount) {
        const empty = document.createElement('div');
        empty.className = 'empty-note';
        empty.textContent = 'no quests yet';
        list.appendChild(empty);
        return;
      }
      for (const quest of open) {
        const box = document.createElement('div');
        box.className = 'quest';
        const name = document.createElement('div');
        name.className = `quest-name${quest.status === 'readyToTurnIn' ? ' ready' : ''}`;
        name.textContent = quest.status === 'readyToTurnIn' ? `${quest.name} ✓ turn in!` : quest.name;
        box.appendChild(name);
        for (const obj of quest.objectives) {
          const line = document.createElement('div');
          line.className = `objective${obj.done ? ' done' : ''}`;
          line.textContent = `${obj.done ? '☑' : '☐'} ${obj.label}${obj.progress ? ` (${obj.progress})` : ''}`;
          box.appendChild(line);
        }
        list.appendChild(box);
      }
      if (doneCount) {
        const done = document.createElement('div');
        done.className = 'empty-note';
        done.textContent = `${doneCount} completed`;
        list.appendChild(done);
      }
    },
  };
}
