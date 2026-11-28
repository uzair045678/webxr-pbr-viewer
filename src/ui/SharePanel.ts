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

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SharePanelOptions {
  /** Dev only: upload the model to the dev server so the phone can fetch it. */
  upload: boolean;
  getSource: () => ShareSource | null | Promise<ShareSource | null>;
}

/**
 * The PC-side handoff popup, opened from the model bar.
 *
 * In dev it uploads the model on screen to the dev server, then shows the dev URL plus a QR
 * of it — needed because a localhost address means nothing to the phone.
 * In production there is nothing to upload: the page is already published, so it shows the
 * page's own URL and a QR of that.
 *
 * The QR carries only the link — a .glb is megabytes, a QR code is kilobytes.
 */
export function createSharePanel(
  host: HTMLElement,
  options: SharePanelOptions,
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
  // In production the page URL is the right address, so the field has nothing to offer.
  urlLabel.hidden = !options.upload;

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

  /** Draws the QR for a full page URL. No upload involved. */
  async function renderQr(pageUrl: string): Promise<void> {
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

    // Production: the page is already published, so the code only needs its own URL.
    if (!options.upload) {
      busy = true;
      setError(null);
      try {
        await renderQr(location.href);
        shared = true;
        status.textContent = 'Scan with Chrome on Android';
      } catch (cause) {
        setError(`Could not draw the QR code: ${describe(cause)}`);
      } finally {
        busy = false;
      }
      return;
    }

    const source = await options.getSource();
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

      await renderQr(`${baseUrl()}/`);
      shared = true;
      stopButton.hidden = false;
      status.textContent = `Shared ${source.name} · ${formatBytes(source.bytes.size)} — scan with Chrome on Android`;
    } catch (cause) {
      setError(`Could not share: ${describe(cause)}`);
      status.textContent = '';
    } finally {
      busy = false;
      stopButton.disabled = false;
    }
  }

  /** Editing the address re-draws the code in place; the model is already on the server. */
  async function onUrlChanged(): Promise<void> {
    if (!shared || busy || !options.upload) return;
    const base = baseUrl();
    if (!base) {
      setError('Enter the URL your phone will open.');
      return;
    }
    try {
      await renderQr(`${base}/`);
    } catch (cause) {
      setError(`Could not draw the QR code: ${describe(cause)}`);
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
