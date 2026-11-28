import type { Variant } from '../product/Variants.js';

export interface Hud {
  setBackend(name: string): void;
}

export function createHud(
  host: HTMLElement,
  variants: readonly Variant[],
  onSelect: (variant: Variant) => void,
): Hud {
  const panel = document.createElement('div');
  panel.className = 'hud';

  const backend = document.createElement('div');
  backend.className = 'hud__backend';
  backend.textContent = 'backend: …';
  panel.append(backend);

  for (const variant of variants) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = variant.label;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      for (const other of panel.querySelectorAll('button')) {
        other.setAttribute('aria-pressed', 'false');
      }
      button.setAttribute('aria-pressed', 'true');
      onSelect(variant);
    });
    panel.append(button);
  }

  panel.querySelector('button')?.setAttribute('aria-pressed', 'true');
  host.append(panel);

  return {
    setBackend: (name) => {
      backend.textContent = `backend: ${name}`;
    },
  };
}
