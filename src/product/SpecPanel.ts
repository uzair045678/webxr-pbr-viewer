import type { ProductSpec } from './ProductSpec.js';

export interface SpecPanel {
  show(): void;
  hide(): void;
  toggle(): void;
  setVariant(label: string): void;
  dispose(): void;
}

export function createSpecPanel(host: HTMLElement, spec: ProductSpec): SpecPanel {
  const element = document.createElement('section');
  element.className = 'spec';
  element.hidden = true;

  const title = document.createElement('h2');
  title.textContent = spec.name;
  element.append(title);

  const list = document.createElement('dl');
  const rows: Array<[string, string]> = [
    ['SKU', spec.sku],
    ['Dimensions', spec.dimensions],
    ['Mass', spec.mass],
    ['Material', spec.material],
  ];
  for (const [term, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    list.append(dt, dd);
  }
  element.append(list);

  const variant = document.createElement('p');
  variant.className = 'spec__variant';
  element.append(variant);

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', () => {
    element.hidden = true;
  });
  element.append(close);

  host.append(element);

  return {
    show: () => {
      element.hidden = false;
    },
    hide: () => {
      element.hidden = true;
    },
    toggle: () => {
      element.hidden = !element.hidden;
    },
    setVariant: (label) => {
      variant.textContent = `Finish: ${label}`;
    },
    dispose: () => {
      element.remove();
    },
  };
}
