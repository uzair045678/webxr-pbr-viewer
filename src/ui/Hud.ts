import type { Variant } from '../product/Variants.js';

export interface HudActions {
  onVariant: (variant: Variant) => void;
  onToggleSpecs: () => void;
  onToggleAR: (() => void) | null;
}

export interface Hud {
  setBackend(name: string): void;
  setARActive(active: boolean): void;
}

export function createHud(
  host: HTMLElement,
  variants: readonly Variant[],
  actions: HudActions,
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
      for (const other of panel.querySelectorAll('button[aria-pressed]')) {
        other.setAttribute('aria-pressed', 'false');
      }
      button.setAttribute('aria-pressed', 'true');
      actions.onVariant(variant);
    });
    panel.append(button);
  }
  panel.querySelector('button[aria-pressed]')?.setAttribute('aria-pressed', 'true');

  const specs = document.createElement('button');
  specs.type = 'button';
  specs.textContent = 'Product specs';
  specs.addEventListener('click', actions.onToggleSpecs);
  panel.append(specs);

  let arButton: HTMLButtonElement | null = null;
  if (actions.onToggleAR) {
    arButton = document.createElement('button');
    arButton.type = 'button';
    arButton.className = 'hud__ar';
    arButton.textContent = 'Enter AR';
    arButton.addEventListener('click', () => actions.onToggleAR?.());
    panel.append(arButton);
  }

  host.append(panel);

  return {
    setBackend: (name) => {
      backend.textContent = `backend: ${name}`;
    },
    setARActive: (active) => {
      if (arButton) arButton.textContent = active ? 'Exit AR' : 'Enter AR';
    },
  };
}
