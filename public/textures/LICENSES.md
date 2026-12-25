# Photoreal 3D Textures & HDRI Licenses

All textures and HDRI environment maps in `public/textures/` are sourced from
[Poly Haven](https://polyhaven.com/) under the **CC0 1.0 Universal (Public Domain)**
license. No attribution is legally required, and all assets are freely usable
for commercial and non-commercial distribution.

| Local Path | Poly Haven Asset ID | License | Usage |
| --- | --- | --- | --- |
| `hdri/day_sky_1k.hdr` | `kloofendal_48d_partly_cloudy_puresky` | CC0 | Daylight sky IBL reflection environment |
| `pbr/grass/` | `grass_ground` | CC0 | Outdoor meadow turf & countryside valley |
| `pbr/soil/` | `farm_soil` | CC0 | Raised bed loam, in-ground rows, greenhouse soil |
| `pbr/mulch/` | `wood_chips` | CC0 | Woodchip garden pathways |
| `pbr/gravel/` | `gravel_floor` | CC0 | Crushed gravel garden pathways |
| `pbr/cedar/` | `japanese_cedar_planks` | CC0 | Cedar raised beds, shed, coop, beehive, compost bin |
| `pbr/roof/` | `corrugated_iron_02` | CC0 | Corrugated metal roofing (shed, chicken coop) |
| `pbr/stone/` | `dry_river_pebbles` | CC0 | Pond basin pebbles & stone pathways |
| `pbr/bark/` | `bark_brown_01` | CC0 | Orchard fruit tree & countryside tree trunks |
| `pbr/concrete/` | `concrete_floor_02` | CC0 | Greenhouse range, grow room, and vertical warehouse concrete floors |
| `pbr/metal/` | `metal_plate_02` | CC0 | Industrial trays, hardware, wheelbarrows, and CEA steel frames |
| `pbr/fabric/` | `hessian_230` | CC0 | Burlap seed bags and woven canvas micro-texture |

## Lightweight Botanical & World Detail Derivatives (`public/art/`)

First-party runtime derivatives generated for FarmFriend (`AGPL-3.0-only`, first-party commercial/open-source redistribution rights via Google Gemini Nano Banana image generation; development trial validated on local MFLUX `FLUX.1-schnell`) and repacked into optimized WebP sheets with raw source grids stored outside the shipped application (see `quality/LIGHTWEIGHT-GRAPHICS-REPORT.md`):

| Local Path (`public/art/`) | Master Slots | Format & Resolution | Usage |
| --- | --- | --- | --- |
| `crops-atlas.webp` | 4 (`1..4`) | `880×616` RGBA WebP (`10×7`, `88 px` cells, `5 px` mip-bleed inset) | 70 built-in botanical crop illustrations (Crop Library, Crop Palette, zoomed Blueprint) |
| `world/leaf-broad.webp` | 1 (`5`) | `512×512` neutral grayscale WebP | Broad-leaf botanical venation detail (`plants.ts`) |
| `world/leaf-narrow.webp` | 1 (`6`) | `512×512` neutral grayscale WebP | Parallel-vein grass/grain/allium leaf detail (`plants.ts`) |
| `world/meadow-detail.webp` | 1 (`7`) | `512×512` neutral grayscale WebP | Outdoor meadow blade striations & tip variation (`realGround.ts`) |
| `world/canopy-orchard.webp` | 1 (`8`) | `512×512` sRGB RGBA cutout WebP | Shared orchard & pastoral valley woodland leaf-card canopy spray (`pbrAssets.ts`) |
