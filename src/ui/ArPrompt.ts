export interface ArPromptActions {
  onEnter: () => void | Promise<void>;
  onReposition: () => void;
}

export interface ArPrompt {
  /** `true` while a session runs: the card hides and the Move button appears. */
  setSessionActive(active: boolean): void;
  setModel(name: string): void;
  setError(message: string | null): void;
  dispose(): void;
}

/**
 * The phone's whole UI: the model renders behind this card, and one button starts the session.
 * WebXR needs a user gesture, so this card is unavoidable — a scanned link cannot auto-enter AR.
 * Once inside, the card is replaced by a single Move button that puts the reticle back.
 */
export function createArPrompt(host: HTMLElement, actions: ArPromptActions): ArPrompt {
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
        await actions.onEnter();
      } finally {
        enter.disabled = false;
      }
    })();
  });

  const error = document.createElement('p');
  error.className = 'arprompt__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  card.append(name, note, enter, error);

  const move = document.createElement('button');
  move.type = 'button';
  move.className = 'ar-move';
  move.textContent = 'Move';
  move.hidden = true;
  move.addEventListener('click', actions.onReposition);

  overlay.append(card);
  host.append(overlay, move);

  function setError(message: string | null): void {
    error.textContent = message ?? '';
    error.hidden = message === null;
  }

  return {
    setSessionActive(active) {
      overlay.hidden = active;
      move.hidden = !active;
      if (!active) {
        enter.disabled = false;
        setError(null);
      }
    },
    setModel(model) {
      name.textContent = model;
    },
    setError,
    dispose() {
      overlay.remove();
      move.remove();
    },
  };
}
