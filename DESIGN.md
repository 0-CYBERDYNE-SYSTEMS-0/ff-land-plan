---
version: alpha
name: FarmFriend
description: Warm cream architectural-botanical design system anchored in the stepped Cerulean Teal and Botanical Jade FF monogram with a Burnt Terracotta accent.
omitted:
  - section: spacing
    reason: Tailwind default spacing scale is inherited without custom spacing tokens.
  - section: motion
    reason: Transition timings and keyframes are authored directly in CSS utilities and Tailwind config rather than a separate motion token map.
  - section: components
    reason: Component variants are governed by typed class-variance-authority primitives under src/components/ui/.
colors:
  background: "#F8F5EE"
  foreground: "#172A26"
  card: "#FCFBF7"
  card-foreground: "#172A26"
  card-border: "#DFD9CC"
  popover: "#FCFBF7"
  popover-foreground: "#172A26"
  sidebar: "#F2EDE3"
  sidebar-foreground: "#172A26"
  sidebar-border: "#DCD5C9"
  primary: "#247A52"
  primary-foreground: "#FCFBF7"
  primary-border: "#1D6745"
  secondary: "#E4F0F1"
  secondary-foreground: "#1F5E66"
  secondary-border: "#B9D7DA"
  muted: "#EFEAE0"
  muted-foreground: "#4E635E"
  accent: "#E3F0E9"
  accent-foreground: "#1B5E3F"
  teal: "#21717A"
  teal-foreground: "#FCFBF7"
  teal-muted: "#E2F0F1"
  jade: "#42B67E"
  logo-teal: "#3B9CA4"
  logo-jade: "#39AA73"
  terracotta: "#B94A1E"
  terracotta-foreground: "#FCFBF7"
  terracotta-border: "#DFB7A4"
  terracotta-muted: "#F7E7DF"
  terracotta-ink: "#9E3C15"
  destructive: "#B83228"
  destructive-foreground: "#FCFBF7"
  destructive-border: "#9D2820"
  border: "#D8D1C5"
  input: "#798983"
  ring: "#21717A"
  chart-1: "#309164"
  chart-2: "#2F8993"
  chart-3: "#C75223"
  chart-4: "#335B53"
  chart-5: "#BA7D26"
typography:
  sans:
    fontFamily: "Plus Jakarta Sans"
  mono:
    fontFamily: "JetBrains Mono"
rounded:
  sm: 0.375rem
  md: 0.5rem
  lg: 0.625rem
---

## Overview

FarmFriend is a browser-local farm planning and simulation workspace pairing scale plot drafting, botanical crop modeling, weather coupling, and photoreal three-dimensional growing worlds. Its visual language treats the interface as an architectural drafting table and botanical field manual: soft off-white cream vellum surfaces replace clinical pure white, the stepped triple-line `FF` monogram establishes a dual-hue partnership between Slate-Cerulean Teal and Botanical Jade, and Burnt Terracotta provides selective focal warmth for active navigation bookmarks, harvest windows, and advisory states.

## Colors

- **Warm Cream Surface Hierarchy (`background`, `card`, `popover`, `sidebar`, `muted`):** Use `background` for the main workspace canvas, `card` and `popover` for elevated ivory sheets and form fields, `sidebar` for peripheral navigation rails and segmented control tracks, and `muted` for recessed wells and empty tracks.
- **Botanical Jade (`primary`, `accent`, `jade`):** Assign `primary` to primary planting, creation, and confirmation actions, and `accent` to subtle botanical fills, outdoor surface tags, and selection highlights. Pair `teal` and `primary` across planting coverage progress indicators to echo the dual-hue brand mark.
- **Slate-Cerulean Teal (`secondary`, `teal`, `teal-muted`, `ring`):** Assign `secondary` and `teal` to spatial three-dimensional world entries, blueprint drafting mode, enclosed controlled-environment badges, hydrological readouts, frost markers, and keyboard focus rings.
- **Burnt Terracotta (`terracotta`, `terracotta-muted`, `terracotta-ink`, `terracotta-border`):** Reserve `terracotta` for active sidebar bookmark indicators, harvest timeline bars, unsaved edit badges, drought or thermal advisories, and high-feeder agronomic signals. Render text over `terracotta-muted` with `terracotta-ink` to preserve reading contrast.
- **Ink & Control Boundaries (`foreground`, `muted-foreground`, `border`, `card-border`, `input`):** Pair `border` and `card-border` with structural containment, and apply `input` to interactive text fields, selects, textareas, and native form boundaries so controls maintain non-text boundary contrast against cream surfaces.
- **Destructive (`destructive`):** Reserve `destructive` exclusively for irreversible deletion, critical alerts,save failures, and severe heat-stress failures.

## Themes

Light mode is the default Warm Cream Atelier palette defined in frontmatter. Dark mode switches via the root `.dark` class while synchronizing root `color-scheme` and `accent-color` for native browser controls:

| Token | Dark Value |
|---|---|
| `background` | `#0F1A18` |
| `foreground` | `#F3EFE6` |
| `card` | `#152321` |
| `card-foreground` | `#F3EFE6` |
| `card-border` | `#263935` |
| `popover` | `#13201E` |
| `popover-foreground` | `#F3EFE6` |
| `sidebar` | `#121E1C` |
| `sidebar-foreground` | `#F3EFE6` |
| `sidebar-border` | `#233431` |
| `primary` | `#48BF85` |
| `primary-foreground` | `#0C1D15` |
| `primary-border` | `#39A26F` |
| `secondary` | `#193034` |
| `secondary-foreground` | `#B8E3E7` |
| `secondary-border` | `#2A4C51` |
| `muted` | `#1C2D2A` |
| `muted-foreground` | `#9DB2AC` |
| `accent` | `#223731` |
| `accent-foreground` | `#F3EFE6` |
| `teal` | `#57B8C1` |
| `teal-foreground` | `#0B1C1E` |
| `teal-muted` | `#193034` |
| `jade` | `#28805A` |
| `logo-teal` | `#4CB3BC` |
| `logo-jade` | `#48BE85` |
| `terracotta` | `#E47343` |
| `terracotta-foreground` | `#1A0D07` |
| `terracotta-border` | `#6F3F2A` |
| `terracotta-muted` | `#2E1E18` |
| `terracotta-ink` | `#F2A27D` |
| `destructive` | `#E96960` |
| `destructive-foreground` | `#1A0D07` |
| `destructive-border` | `#B53930` |
| `border` | `#273A36` |
| `input` | `#5E7D75` |
| `ring` | `#57B8C1` |
| `chart-1` | `#51C28C` |
| `chart-2` | `#57BEC7` |
| `chart-3` | `#E77A4B` |
| `chart-4` | `#97C4B7` |
| `chart-5` | `#EAB253` |

## Typography

- **Primary Interface & Display (`sans`):** Use `sans` across all navigation, headings, controls, cards, and agronomic prose with tightened heading letter-spacing and ligatures enabled.
- **Numeric Telemetry (`tabular-nums`):** Apply tabular numeral alignment on `sans` for dimensions, temperatures, planting percentages, yields, day counts, and zoom readouts rather than switching to monospace.
- **Technical Diagnostics (`mono`):** Restrict `mono` to diagnostic payloads, schema identifiers, keyboard shortcut caps, and inline code blocks.
- **Casing:** Use sentence case or title case on section headings and navigation groups rather than tracked-out uppercase micro-labels.

## Layout

- **Workspace Shell:** Pair a resizable `sidebar` rail on desktop with an independent scrolling main canvas and a compact persistent local-storage status footer; collapse navigation into a slide-over `sidebar` drawer and single-line top bar on narrow viewports.
- **Direct Workspace Entry:** Open operational pages directly into live farm grids, crop catalogs, or the drafting canvas without marketing hero banners.
- **Plot Designer Invariants:** Keep the desktop designer in a full-height flex column where the canvas container absorbs toolbar wrapping while the right inspector rail scrolls independently; on smaller viewports stack the canvas above page-scrolled inspector panels, and render default three-dimensional world mode full-bleed without leaking two-dimensional painting rails.

## Elevation & Depth

- **Surface Layering First:** Establish hierarchy primarily through the three-step warm surface progression (`sidebar` and `muted` recessed, `background` canvas neutral, `card` and `popover` elevated) reinforced by crisp `card-border` hairlines and subtle pine-tinted ambient shadows.
- **Canvas Floating Chrome:** Float blueprint and world HUD pills over active canvases using translucent `card` or `background` fills with backdrop blur and explicit borders so telemetry stays legible over both soil and foliage.

## Shapes

- **Architectural Corner Hierarchy:** Apply full card rounding to primary cards, dialogs, and brand-mark seal tiles, medium rounding (`rounded.md`) to buttons, inputs, selects, and navigation items, and pill rounding exclusively to category filter capsules and progress tracks.
- **Stepped Monogram Framing:** Frame the stepped two-tone `FF` SVG mark (`@src/components/layout/Logo.tsx`) inside a bordered `card` tile on `sidebar` headers so both logo hues maintain clean figure-ground separation in light and dark themes.

## Components

- **Buttons (`@src/components/ui/button.tsx`):** Use `default` (`primary`) for the lead action in a region, `secondary` (`secondary`) for spatial and scenario companions, `terracotta` for high-emphasis warm focal actions when needed, `outline` (`card` surface) for neutral utility actions, and `ghost` for dense toolbar icon clusters.
- **Cards (`@src/components/ui/card.tsx`):** Group farm summaries, specimen records, and operational panels on `card` surfaces with `card-border` rules; divide internal subsections with hairlines or left accent bars (`teal` or `terracotta`) instead of nesting bordered cards inside cards.
- **Badges (`@src/components/ui/badge.tsx`):** Differentiate outdoor growing worlds with `accent` botanical tint, enclosed controlled-environment worlds with `secondary` cerulean tint, non-critical advisories or harvest states with `terracotta`, and critical failures with `destructive`.
- **Form Controls (`@src/components/ui/input.tsx`, `@src/components/ui/select.tsx`, `@src/components/ui/textarea.tsx`):** Render text fields and select triggers on `card` backgrounds bounded by `input` borders and focused with `ring` outlines; tint native checkboxes, radios, sliders, and progress elements via root `accent-color`.
- **View Switcher (`@src/components/designer/ViewToggle.tsx`):** Seat the Blueprint and World mode buttons inside a `sidebar` segmented track, illuminating active Blueprint mode in `teal` and active World mode in `primary`.

## Do's and Don'ts

- Do keep light-mode canvases and cards in the warm cream hierarchy (`background` and `card`) and sync root `color-scheme` whenever switching themes.
- Don't introduce pure `#FFFFFF` surface backgrounds in light mode.
- Do maintain WCAG AA text contrast and `input` boundary contrast across both light and dark modes, pairing color states with labels, borders, or icons.
- Don't animate `scrollbar-color` or use `transition-all` on interactive controls; declare explicit transitioned properties and honor `prefers-reduced-motion`.
- Don't nest interactive `<button>` and `<a>` elements inside one another or leave icon-only controls without an accessible label.
- Don't add default-on visual layers to `@src/lib/renderPlan.ts` (`drawPlan` must remain opt-in so PNG exports and ground tiles stay untainted) or fork plan mutations outside `@src/components/designer/usePlanEditor.ts`.
