import { formatBytes } from '../model/ModelSource.js';

export interface ShareSource {
  bytes: Blob;
  name: string;
}

export interface SharePanel {
  open(): void;
  close(): void;
  dispose(): void;
}

const ENDPOINT = '/__model';

/**
 * PC-side "Share for AR": opens with the link and QR already rendered.
 *
 * The QR carries only the page URL — a .glb is megabytes, a QR code is kilobytes. The model
 * is uploaded to the dev server on open, so re-opening after loading a different model
 * refreshes both. There is no file picker and no Share button: the model comes from the page.
 */
export function createSharePanel(
  host: HTMLElement,
  getSource: () => ShareSource | null | Promise<ShareSource | null>,
): SharePanel {
  const panel = document.createElement('section');
  panel.className = 'share';
  panel.hidden = true;

  const header = document.createElement('div');
  header.className = 'share__header';
  const title = document.createElement('h2');
  title.textContent = 'Share to phone';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'share__close';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close share panel');
  header.append(title, close);

  const urlLabel = document.createElement('label');
  urlLabel.className = 'share__field';
  const urlSpan = document.createElement('span');
  urlSpan.textContent = 'URL your phone can reach';
  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.value = location.origin;
  urlInput.spellcheck = false;
  urlLabel.append(urlSpan, urlInput);

  const status = document.createElement('p');
  status.className = 'share__status';

  const error = document.createElement('p');
  error.className = 'share__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  const stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = 'Stop sharing';
  stopButton.hidden = true;

  const qrWrap = document.createElement('div');
  qrWrap.className = 'share__qr';
  qrWrap.hidden = true;
  const canvas = document.createElement('canvas');
  const link = document.createElement('input');
  link.type = 'text';
  link.readOnly = true;
  link.className = 'share__link';
  link.setAttribute('aria-label', 'Shared page URL');
  qrWrap.append(canvas, link);

  panel.append(header, urlLabel, status, error, stopButton, qrWrap);
  host.append(panel);

  let busy = false;
  let shared = false;

  function setError(message: string | null): void {
    error.textContent = message ?? '';
    error.hidden = message === null;
  }

  function baseUrl(): string | null {
    const base = urlInput.value.trim().replace(/\/+$/, '');
    return base.length > 0 ? base : null;
  }

  /** Draws the QR for the address currently in the field. No upload involved. */
  async function renderQr(): Promise<void> {
    const base = baseUrl();
    if (!base) {
      setError('Enter the URL your phone will open.');
      return;
    }

    const pageUrl = `${base}/`;
    const qrcode = await import('qrcode');
    await qrcode.toCanvas(canvas, pageUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#0b0d10', light: '#ffffff' },
    });

    link.value = pageUrl;
    qrWrap.hidden = false;
  }

  async function share(): Promise<void> {
    if (busy) return;

    const source = await getSource();
    if (!source) {
      setError('Load a .glb on the main page first.');
      status.textContent = '';
      return;
    }
    if (!baseUrl()) {
      setError('Enter the URL your phone will open.');
      return;
    }

    busy = true;
    stopButton.disabled = true;
    setError(null);
    status.textContent = `Uploading ${source.name}…`;

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'model/gltf-binary',
          // Filenames can be non-ASCII, which is not a legal header value on its own.
          'x-model-name': encodeURIComponent(source.name),
        },
        body: source.bytes,
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(detail.error ?? `server responded ${response.status}`);
      }

      await renderQr();
      shared = true;
      stopButton.hidden = false;
      status.textContent = `Shared ${source.name} · ${formatBytes(source.bytes.size)} — scan with Chrome on Android`;
    } catch (cause) {
      setError(`Could not share: ${cause instanceof Error ? cause.message : String(cause)}`);
      status.textContent = '';
    } finally {
      busy = false;
      stopButton.disabled = false;
    }
  }

  /** Editing the address re-draws the code in place; the model is already on the server. */
  async function onUrlChanged(): Promise<void> {
    if (!shared || busy) return;
    try {
      await renderQr();
    } catch (cause) {
      setError(`Could not draw the QR code: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  async function onStop(): Promise<void> {
    try {
      await fetch(ENDPOINT, { method: 'DELETE' });
    } finally {
      shared = false;
      qrWrap.hidden = true;
      stopButton.hidden = true;
      status.textContent = 'Stopped sharing.';
    }
  }

  urlInput.addEventListener('change', () => void onUrlChanged());
  urlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') void onUrlChanged();
  });
  stopButton.addEventListener('click', () => void onStop());
  close.addEventListener('click', () => {
    panel.hidden = true;
  });

  return {
    open() {
      panel.hidden = false;
      setError(null);
      void share();
    },
    close() {
      panel.hidden = true;
    },
    dispose() {
      panel.remove();
    },
  };
}
