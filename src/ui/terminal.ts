import type { MessageKind } from '../engine/events';

const MAX_LINES = 600;

export interface Terminal {
  el: HTMLElement;
  append(kind: MessageKind, text: string): void;
}

export function createTerminal(parent: HTMLElement): Terminal {
  const el = document.createElement('div');
  el.className = 'terminal';
  parent.appendChild(el);

  function append(kind: MessageKind, text: string): void {
    // Stick to the bottom unless the user has scrolled up to read history.
    const pinned = el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
    for (const lineText of text.split('\n')) {
      const line = document.createElement('div');
      line.className = `line kind-${kind}`;
      if (kind === 'room' && lineText.startsWith('[') && lineText.endsWith(']')) {
        line.classList.add('room-title');
        line.textContent = lineText.slice(1, -1);
      } else {
        line.textContent = lineText || ' ';
      }
      el.appendChild(line);
    }
    while (el.childElementCount > MAX_LINES) el.firstElementChild!.remove();
    if (pinned) el.scrollTop = el.scrollHeight;
  }

  return { el, append };
}
