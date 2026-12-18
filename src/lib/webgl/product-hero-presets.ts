import rawPresets from "./product-hero-presets.json";
import type { ProboPlanesConfig } from "./probo-planes-3d";

export type ProductHeroSlug = keyof typeof rawPresets;

export const productHeroPresets = rawPresets as Record<
  ProductHeroSlug,
  ProboPlanesConfig
>;

export function getProductHeroConfig(slug: ProductHeroSlug): ProboPlanesConfig {
  return productHeroPresets[slug];
}
