export interface CommandInput {
  el: HTMLElement;
  setPlaceholder(text: string): void;
  focus(): void;
}

export function createInput(parent: HTMLElement, onSubmit: (text: string) => void): CommandInput {
  const row = document.createElement('div');
  row.className = 'input-row';
  const prompt = document.createElement('span');
  prompt.className = 'prompt-char';
  prompt.textContent = '>';
  const input = document.createElement('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'type a command… (help)';
  row.append(prompt, input);
  parent.appendChild(row);

  const history: string[] = [];
  let historyIndex = -1;
  let draft = '';

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      const text = input.value.trim();
      if (!text) return;
      if (history[history.length - 1] !== text) history.push(text);
      historyIndex = -1;
      draft = '';
      input.value = '';
      onSubmit(text);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!history.length) return;
      if (historyIndex === -1) {
        draft = input.value;
        historyIndex = history.length - 1;
      } else if (historyIndex > 0) {
        historyIndex -= 1;
      }
      input.value = history[historyIndex];
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex === -1) return;
      historyIndex += 1;
      if (historyIndex >= history.length) {
        historyIndex = -1;
        input.value = draft;
      } else {
        input.value = history[historyIndex];
      }
    } else if (event.key === 'Escape') {
      input.value = '';
      historyIndex = -1;
    }
  });

  // Typing anywhere should land in the command line.
  document.addEventListener('click', () => {
    if (!window.getSelection()?.toString()) input.focus();
  });

  return {
    el: row,
    setPlaceholder(text: string) {
      input.placeholder = text;
    },
    focus() {
      input.focus();
    },
  };
}
