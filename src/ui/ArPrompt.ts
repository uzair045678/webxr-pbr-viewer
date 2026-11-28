export interface ArPrompt {
  show(): void;
  hide(): void;
  setModel(name: string): void;
  setError(message: string | null): void;
  dispose(): void;
}

/**
 * The phone's whole UI: the model renders behind this card, and one button starts the session.
 * WebXR needs a user gesture, so this card is unavoidable — a scanned link cannot auto-enter AR.
 */
export function createArPrompt(
  host: HTMLElement,
  onEnter: () => void | Promise<void>,
): ArPrompt {
  const overlay = document.createElement('div');
  overlay.className = 'arprompt';

  const card = document.createElement('div');
  card.className = 'arprompt__card';

  const name = document.createElement('h2');
  name.className = 'arprompt__name';

  const note = document.createElement('p');
  note.className = 'arprompt__note';
  note.textContent = 'View it in your room at true scale.';

  const enter = document.createElement('button');
  enter.type = 'button';
  enter.className = 'arprompt__enter';
  enter.textContent = 'Enter AR';
  // Disabled while a session is opening: a second requestSession is rejected by XRSystem.
  enter.addEventListener('click', () => {
    if (enter.disabled) return;
    enter.disabled = true;
    void (async () => {
      try {
        await onEnter();
      } finally {
        enter.disabled = false;
      }
    })();
  });

  function setError(message: string | null): void {
    error.textContent = message ?? '';
    error.hidden = message === null;
  }

  const error = document.createElement('p');
  error.className = 'arprompt__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  card.append(name, note, enter, error);
  overlay.append(card);
  host.append(overlay);

  return {
    show() {
      overlay.hidden = false;
      enter.disabled = false;
      setError(null);
    },
    hide() {
      overlay.hidden = true;
    },
    setModel(model) {
      name.textContent = model;
    },
    setError,
    dispose() {
      overlay.remove();
    },
  };
}
