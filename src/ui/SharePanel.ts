import { formatBytes, validateModelFile } from '../model/ModelSource.js';

export interface SharePanel {
  open(): void;
  close(): void;
  dispose(): void;
}

const ENDPOINT = '/__model';

/**
 * PC-side "Share for AR": uploads the picked model to the dev server, then shows a QR code
 * of the page URL the phone should open. The QR carries only the link — a .glb is megabytes,
 * a QR code is kilobytes.
 */
export function createSharePanel(host: HTMLElement): SharePanel {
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

  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.glb,model/gltf-binary';
  picker.setAttribute('aria-label', 'Model to share');

  const urlLabel = document.createElement('label');
  urlLabel.className = 'share__field';
  const urlSpan = document.createElement('span');
  urlSpan.textContent = 'URL your phone can reach';
  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.value = location.origin;
  urlInput.spellcheck = false;
  urlLabel.append(urlSpan, urlInput);

  const hint = document.createElement('p');
  hint.className = 'share__hint';
  hint.textContent =
    'Paste the https://…trycloudflare.com address from your tunnel. localhost only works over USB port forwarding.';

  const share = document.createElement('button');
  share.type = 'button';
  share.textContent = 'Share';

  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop sharing';
  stop.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'share__actions';
  actions.append(share, stop);

  const status = document.createElement('p');
  status.className = 'share__status';

  const error = document.createElement('p');
  error.className = 'share__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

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

  panel.append(header, picker, urlLabel, hint, actions, status, error, qrWrap);
  host.append(panel);

  let busy = false;

  const setError = (message: string | null): void => {
    error.textContent = message ?? '';
    error.hidden = message === null;
  };

  async function onShare(): Promise<void> {
    if (busy) return;
    const file = picker.files?.[0];
    if (!file) {
      setError('Pick a .glb first.');
      return;
    }

    const check = validateModelFile(file);
    if (!check.ok) {
      setError(check.message);
      return;
    }

    const base = urlInput.value.trim().replace(/\/+$/, '');
    if (!base) {
      setError('Enter the URL your phone will open.');
      return;
    }

    busy = true;
    share.disabled = true;
    setError(null);
    status.textContent = `Uploading ${file.name}…`;

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'model/gltf-binary',
          'x-model-name': file.name,
        },
        body: file,
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(detail.error ?? `server responded ${response.status}`);
      }

      // Plain page URL: the phone asks the dev server for whatever was shared last.
      const pageUrl = `${base}/`;
      const qrcode = await import('qrcode');
      await qrcode.toCanvas(canvas, pageUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0b0d10', light: '#ffffff' },
      });

      link.value = pageUrl;
      qrWrap.hidden = false;
      stop.hidden = false;
      status.textContent = `Shared ${file.name} · ${formatBytes(file.size)} — scan with Chrome on Android`;
    } catch (cause) {
      setError(`Could not share: ${cause instanceof Error ? cause.message : String(cause)}`);
      status.textContent = '';
    } finally {
      busy = false;
      share.disabled = false;
    }
  }

  async function onStop(): Promise<void> {
    try {
      await fetch(ENDPOINT, { method: 'DELETE' });
    } finally {
      qrWrap.hidden = true;
      stop.hidden = true;
      status.textContent = 'Stopped sharing.';
    }
  }

  share.addEventListener('click', () => void onShare());
  stop.addEventListener('click', () => void onStop());
  close.addEventListener('click', () => {
    panel.hidden = true;
  });

  return {
    open() {
      panel.hidden = false;
      picker.focus();
    },
    close() {
      panel.hidden = true;
    },
    dispose() {
      panel.remove();
    },
  };
}
