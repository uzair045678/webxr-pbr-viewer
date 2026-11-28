export interface SourceBarActions {
  onFile: (file: File) => void;
  onHeight: (metres: number | null) => void;
  /** Optional: a QR/link handoff button. `null` hides it. */
  onShare?: (() => void) | null;
  shareLabel?: string;
}

export interface SourceBar {
  /** `null` hides the progress bar. */
  setProgress(fraction: number | null): void;
  setStatus(text: string): void;
  setError(text: string | null): void;
  /** Shows the model's own height as the placeholder, which is the 1:1 default. */
  setNativeHeight(metres: number): void;
  dispose(): void;
}

/** Model picker, drag-and-drop target, real-world height field and progress/error line. */
export function createSourceBar(host: HTMLElement, actions: SourceBarActions): SourceBar {
  const panel = document.createElement('div');
  panel.className = 'source';

  const title = document.createElement('div');
  title.className = 'source__title';
  title.textContent = 'Model';

  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.glb,model/gltf-binary';
  picker.setAttribute('aria-label', 'Load a .glb model');
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (file) actions.onFile(file);
    // Allow re-picking the same file after an error.
    picker.value = '';
  });

  const heightRow = document.createElement('label');
  heightRow.className = 'source__height';
  const heightLabel = document.createElement('span');
  heightLabel.textContent = 'Real height (m)';
  const height = document.createElement('input');
  height.type = 'number';
  height.min = '0.01';
  height.step = '0.01';
  height.inputMode = 'decimal';
  height.setAttribute('aria-label', 'Real height of the product in metres');
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = 'Apply';

  const commitHeight = (): void => {
    const value = Number.parseFloat(height.value);
    actions.onHeight(Number.isFinite(value) && value > 0 ? value : null);
  };
  apply.addEventListener('click', commitHeight);
  height.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commitHeight();
  });
  heightRow.append(heightLabel, height, apply);

  const progress = document.createElement('div');
  progress.className = 'source__progress';
  progress.hidden = true;
  const progressFill = document.createElement('i');
  progress.append(progressFill);

  const status = document.createElement('div');
  status.className = 'source__status';

  const error = document.createElement('div');
  error.className = 'source__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const insecure = document.createElement('div');
  insecure.className = 'source__warn';
  if (window.isSecureContext) {
    insecure.hidden = true;
  } else {
    insecure.textContent =
      'This address is not a secure context, so the browser hides AR. Open the page over HTTPS or on localhost.';
  }

  panel.append(title, picker);

  // Shown on every build; the panel decides whether it uploads or just shows this page's URL.
  if (actions.onShare) {
    const share = document.createElement('button');
    share.type = 'button';
    share.className = 'source__share';
    share.textContent = actions.shareLabel ?? 'Share for AR';
    share.addEventListener('click', () => actions.onShare?.());
    panel.append(share);
  }

  panel.append(heightRow, progress, status, insecure, error);
  host.append(panel);

  const onDragOver = (event: DragEvent): void => {
    event.preventDefault();
    panel.classList.add('source--over');
  };
  const onDragLeave = (event: DragEvent): void => {
    if (event.relatedTarget) return;
    panel.classList.remove('source--over');
  };
  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    panel.classList.remove('source--over');
    const file = event.dataTransfer?.files?.[0];
    if (file) actions.onFile(file);
  };
  document.addEventListener('dragover', onDragOver);
  document.addEventListener('dragleave', onDragLeave);
  document.addEventListener('drop', onDrop);

  return {
    setProgress(fraction) {
      if (fraction === null) {
        progress.hidden = true;
        return;
      }
      progress.hidden = false;
      progressFill.style.width = `${Math.round(Math.min(Math.max(fraction, 0), 1) * 100)}%`;
    },
    setStatus(text) {
      status.textContent = text;
    },
    setError(text) {
      error.textContent = text ?? '';
      error.hidden = text === null;
    },
    setNativeHeight(metres) {
      height.placeholder = metres.toFixed(2);
    },
    dispose() {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
      panel.remove();
    },
  };
}
