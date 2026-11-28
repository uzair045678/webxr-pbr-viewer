import type { Variant } from '../product/Variants.js';

export interface HudActions {
  onVariant: (variant: Variant) => void;
  /** `null` when the product has no spec, which hides the specs button. */
  onToggleSpecs: (() => void) | null;
  /** Shown only while an AR session is running. */
  onReposition: (() => void) | null;
}

export interface Hud {
  setBackend(name: string): void;
  setARActive(active: boolean): void;
  setVariant(id: string): void;
  /** Adds the AR button the first time an action is supplied; `null` removes it. */
  setARAction(onToggle: (() => void) | null): void;
  dispose(): void;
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

  const buttons = new Map<string, HTMLButtonElement>();
  for (const variant of variants) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = variant.label;
    button.dataset.variant = variant.id;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => actions.onVariant(variant));
    buttons.set(variant.id, button);
    panel.append(button);
  }

  const specs = document.createElement('button');
  specs.type = 'button';
  specs.textContent = 'Product specs';
  specs.hidden = actions.onToggleSpecs === null;
  if (actions.onToggleSpecs) specs.addEventListener('click', actions.onToggleSpecs);
  panel.append(specs);

  const arButton = document.createElement('button');
  arButton.type = 'button';
  arButton.className = 'hud__ar';
  arButton.textContent = 'Enter AR';
  arButton.hidden = true;

  const moveButton = document.createElement('button');
  moveButton.type = 'button';
  moveButton.className = 'hud__ar';
  moveButton.textContent = 'Move';
  moveButton.hidden = true;
  if (actions.onReposition) moveButton.addEventListener('click', actions.onReposition);

  panel.append(moveButton);

  host.append(panel);

  const hud: Hud = {
    setBackend(name) {
      backend.textContent = `backend: ${name}`;
    },
    setARActive(active) {
      arButton.textContent = active ? 'Exit AR' : 'Enter AR';
      moveButton.hidden = !active || actions.onReposition === null;
    },
    setVariant(id) {
      for (const [otherId, other] of buttons) {
        other.setAttribute('aria-pressed', String(otherId === id));
      }
    },
    setARAction(onToggle) {
      arButton.onclick = onToggle;
      if (!onToggle) {
        arButton.hidden = true;
        arButton.remove();
        moveButton.hidden = true;
        return;
      }
      if (!arButton.isConnected) panel.append(arButton);
      arButton.hidden = false;
    },
    dispose() {
      panel.remove();
    },
  };

  hud.setVariant(variants[0]?.id ?? '');
  return hud;
}
