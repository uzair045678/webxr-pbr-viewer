export interface Variant {
  id: string;
  label: string;
  color: number;
  metalness: number;
  roughness: number;
}

export const VARIANTS: readonly Variant[] = [
  { id: 'aluminium', label: 'Brushed aluminium', color: 0xb9bec4, metalness: 1.0, roughness: 0.38 },
  { id: 'polymer', label: 'Matte polymer', color: 0x2f6f8f, metalness: 0.0, roughness: 0.85 },
  { id: 'gold', label: 'Polished gold', color: 0xffc65c, metalness: 1.0, roughness: 0.15 },
];
