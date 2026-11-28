export interface ProductSpec {
  sku: string;
  name: string;
  dimensions: string;
  /** Real-world height, used to scale the model in AR. */
  heightM: number;
  mass: string;
  material: string;
}

// Sample data for the demo asset; a real build would load this from the product backend.
export const PRODUCT: ProductSpec = {
  sku: 'DH-01-HELMET',
  name: 'Damaged Helmet',
  dimensions: '220 × 240 × 260 mm',
  heightM: 0.26,
  mass: '1.8 kg',
  material: 'Titanium shell, polycarbonate visor',
};
