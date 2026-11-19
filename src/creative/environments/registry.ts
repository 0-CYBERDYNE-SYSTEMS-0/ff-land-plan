/**
 * Lane E — Environments: miniature dioramas of the indoor/protected growing
 * archetypes at plausible 3–8 m footprints (~30–80 voxels on the long side —
 * NOT full-canvas shells). Each entry composes a parametric shell + interior
 * equipment + a few live crops via makeCropFor, all deterministically (fixed
 * seeds, no Math.random anywhere in the lane). Positions are in VOXELS
 * (1 voxel = 10 cm). No tune() (avoids the studio light-restore ordering
 * trap); tick omitted — nothing here needs motion.
 *
 * Scene builders live in per-family files (per-piece craft ownership):
 * - ./scenes/protected   glass greenhouse, aquaponics, NFT gully
 * - ./scenes/enclosed    grow tent, spare room, grow shelf corner
 * - ./scenes/industrial  hoophouse, vertical-farm warehouse, container farm
 */
import type { AssetEntry } from '@/creative/registry-types';
import { entries as protectedEntries } from './scenes/protected';
import { entries as enclosedEntries } from './scenes/enclosed';
import { entries as industrialEntries } from './scenes/industrial';

const byId = new Map<string, AssetEntry>(
  [...protectedEntries, ...enclosedEntries, ...industrialEntries].map((e) => [e.id, e]),
);

/** Canonical sheet order (matches the original pre-split registry). */
const CANONICAL_ORDER = [
  'env-greenhouse',
  'env-hoophouse',
  'env-grow-tent',
  'env-grow-room',
  'env-grow-shelf',
  'env-warehouse',
  'env-container-farm',
  'env-aquaponics',
  'env-nft-gully',
] as const;

export const entries: AssetEntry[] = CANONICAL_ORDER.map(
  (id) => byId.get(id) ?? (() => { throw new Error(`missing environment scene ${id}`); })(),
);
