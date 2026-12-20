# Portal UI Motion Specification (`vb-e0d5.1`)

> **Scope:** Authoritative, zero-dependency motion engineering specification for `portal/src/` (React `19.1.0`, Tailwind CSS `4.1.7` via `@tailwindcss/vite`, Lucide `0.511.0`).
> **Runtime Constraints:** **Zero new npm dependencies** (runtime dependencies remain frozen at the existing 6 packages in `portal/package.json`). All motion is implemented with vanilla CSS custom properties, Tailwind CSS v4 `@theme inline` tokens, and lightweight React 19 primitives under `portal/src/components/ui/`.
> **Target Devices:** Desktop browsers (60–120 Hz) and **Pixel 7 Pro** mobile Chrome over Tailscale HTTPS, preserving the `LENS_0` ("Hermes Teal") flat-surface aesthetic and `terminal-dark` log clarity.

---

## 0. Ground Rules, Performance Engineering & Reference Synthesis

### 0.1 Authoritative Standards Cited

| Standard / Guide | Source | Binding Engineering Rule in This Spec |
| --- | --- | --- |
| **web.dev — Animations and Performance** | `https://web.dev/articles/animations-and-performance` | Target **compositor-only properties** (`transform`, `opacity`) for all continuous and spatial motion so frames skip Layout (reflow) and Paint on the main thread. Discrete color/border state shifts (`background-color`, `border-color`, `color`) are permitted ONLY on short (100–150 ms) pointer/focus transitions—never in infinite loops or high-frequency data ticks. |
| **web.dev — High-Performance CSS Animations & Layer Management** | `https://web.dev/articles/animations-guide`<br>`https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count` | Ban animating layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`). Enforce strict **`will-change` discipline**: never apply `will-change` globally or permanently to static nodes; only promote actively animating elements (CSS `@keyframes` auto-promotes `transform`/`opacity` in Blink/Gecko/WebKit, so `will-change: transform` is reserved strictly for continuous loops or measured jank hotspots and removed when idle). |
| **MDN — `will-change`** | `https://developer.mozilla.org/en-US/docs/Web/CSS/will-change` | Treat `will-change` as a last-resort compositor hint; over-promotion causes GPU memory bloat ("layer explosion") on mobile devices such as Pixel 7 Pro. |
| **MDN — `prefers-reduced-motion`** | `https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion` | Honor `@media (prefers-reduced-motion: reduce)` across every primitive and utility. Reduced motion does **not** mean hiding status feedback—replace spatial/looping motion with clear static or non-spatial fallbacks so loading and progress remain legible. |
| **MDN — `@property`** | `https://developer.mozilla.org/en-US/docs/Web/CSS/@property` | Typed CSS custom properties enable interpolating gradient stops/angles (`<angle>`, `<percentage>`), **but still invalidate Paint every frame** when referenced inside `conic-gradient()` or `linear-gradient()`. Use only where paint frequency is discrete or explicitly justified, never for 60 fps infinite loops. |
| **MDN — `@starting-style`** | `https://developer.mozilla.org/en-US/docs/Web/CSS/@starting-style` | Baseline 2024 progressive enhancement for DOM-mount transitions; however, because portal modals/toasts mount conditionally in React (`if (!open) return null`), `@keyframes` entrance classes work uniformly across all React mounts and jsdom/Vitest without transition-start race conditions. |
| **WCAG 2.2 — SC 2.3.3 Animation from Interactions (AAA)** | `https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html` | All user-triggered spatial motion (panel entrances, drawer slides, press micro-scales, focus transitions) must be disable-able via `prefers-reduced-motion: reduce` unless essential to function. |
| **WCAG 2.2 — SC 2.2.2 Pause, Stop, Hide (A)** | `https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html` | Any automatic, parallel motion lasting `> 5s` (indeterminate spinners, streaming dots, skeletons) must either terminate when the operation finishes or yield to `prefers-reduced-motion: reduce` without trapping the user's attention. |
| **WCAG 2.2 — SC 2.3.1 Three Flashes or Below Threshold (A)** | `https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html` | Keep all repeating opacity/shimmer cycles strictly `< 1.0 Hz` (period `>= 1200 ms`, never `>= 3 Hz`) with restrained contrast (`<= 14%` luminance delta on dark canvas). |

### 0.2 Restrained Reference UI Grammar (Synthesized, Not Copied)

Studying high-craft developer tools (**Linear**, **Vercel**, **Raycast**) alongside **shadcn/ui**'s Tailwind v4 composition grammar yields five concrete design constraints for this portal:

1. **Functional Minimalism Over Choreography:** Motion communicates causality and state transitions in `100–220 ms` and gets out of the way. Zero spring overshoots, zero elastic bounces, zero decorative idle animations, and **zero per-line entrance animation on streaming logs/tokens** (`TerminalPane`, `ScratchpadPane` markdown).
2. **Asymmetric Deceleration (`fast-out`):** Entrances start immediately on input and settle cleanly using an exponential ease-out curve (`cubic-bezier(0.16, 1, 0.3, 1)` for panels/overlays, `cubic-bezier(0.22, 1, 0.36, 1)` for micro-controls). Exits—where retained in DOM—are 30–40% faster with ease-in (`cubic-bezier(0.4, 0, 1, 1)`).
3. **Subtle Spatial Deltas:** Modals and command palettes enter with `scale(0.975) -> scale(1)` + `translateY(4px) -> 0` + `opacity(0 -> 1)` (never dramatic full-screen zooms); side drawers slide `translateX(16px) -> 0` (or `100% -> 0` only on full-height sheets `<= 220 ms`); toasts nudge `translateY(6px) -> 0`.
4. **shadcn/ui Composition & Data-Attribute Semantics:** Reuse the portal's existing `data-slot` (`button`, `card`, `badge`, `progress`, `spinner`, `skeleton`) and `data-icon="inline-start" | "inline-end"` conventions, paired with Tailwind CSS v4 `@theme inline` `--ease-*` and `--animate-*` tokens.
5. **Synchronous Unmount Compatibility:** Existing React Testing Library tests (`App.test.tsx`, `AuthModal.test.tsx`) expect dialogs, drawers, and toasts to disappear synchronously when closed. Therefore, **entrance animations are CSS-only on mount (`@keyframes`) and unmounts remain synchronous** (zero delayed unmount timers that cause test flakiness or input lag).

### 0.3 Pattern Research Decisions & Pipeline Cost Audit

| Pattern | Rejected Anti-Pattern | Adopted Pattern | Pipeline Stage | Notes |
| --- | --- | --- | --- | --- |
| **ProgressBar (Determinate)** | Animating `width: ${pct}%` (currently in `TopBar.tsx:127`) | Full-width inner fill bar with `transform-origin: left center` and `transform: scaleX(ratio)` (`0..1`) | **Composite only** | Eliminates main-thread Layout + Paint on every telemetry update; `overflow: hidden` on track clips rounded ends cleanly. |
| **ProgressBar (Indeterminate)** | Animating `left` / `margin-left` or `background-position` | Inner indicator bar translating via `@keyframes` `translateX(-100%) scaleX(0.35)` → `translateX(100%) scaleX(0.55)` → `translateX(260%) scaleX(0.25)` | **Composite only** | Smooth 60/120 fps on GPU; `contain: strict` on track bounds clip area. |
| **RingProgress (Circular)** | Continuous 60 fps `conic-gradient` animated via `@property --ring-angle` | **Determinate:** SVG `<circle pathLength="100">` with `stroke-dashoffset` transition (only fires on discrete value updates, e.g., 10 s telemetry poll, NOT continuous 60 fps).<br>**Indeterminate:** Fixed-arc SVG (`stroke-dasharray="28 72"`) rotated via `transform: rotate(360deg)` on the `<svg>` container. | **Determinate:** Rare discrete Paint on value change.<br>**Indeterminate:** **Composite only** (GPU rotation). | See detailed comparison below. |
| **Spinner** | Animating `stroke-dasharray` morphing every frame on main thread | Static 270° SVG arc (or `Loader2` icon) rotated with `transform: rotate(0deg -> 360deg)` (`linear`, `750ms`) | **Composite only** | Zero layout or paint invalidation per frame. |
| **Skeleton** | Animating `background-position: 200% 0 -> -200% 0` (repaints every frame) or full-element `animate-pulse` on large grids | Base surface block (`position: relative; overflow: hidden; contain: paint`) with `::after` linear-gradient sheen swept via `transform: translateX(-100%) -> translateX(100%)` | **Composite only** | Gradient is rasterized once; compositor translates the layer across the clipped box. |
| **Buttons** | `transition-all` (triggers layout/paint checks on unintended properties) or no press/busy feedback | Explicit `transition-[background-color,border-color,color,opacity,transform]`, `120ms` ease-standard, `active:scale-[0.98]` (enabled only), `<Spinner data-icon="inline-start" />` + `aria-busy` | **Composite (`transform`/`opacity`) + short discrete Paint (colors)** | Strict 6-state matrix prevents double-clicks and dead taps on Pixel 7 Pro. |
| **Panels / Toasts / Lists** | Animating `height`/`max-height` or staggering 50+ sidebar rows | Mount-only `@keyframes` with `opacity` + `translate`/`scale`; cap list entrance stagger at `0 ms` (or at most first 6 items `<= 120 ms` total) on view switch only, never on filter/typing or log append | **Composite only** | Preserves instantaneous feel for keyboard power users (`Ctrl+K`, `Ctrl+B`). |

#### Deep-Dive: Circular Progress (`SVG stroke-dashoffset` vs. `conic-gradient` + `@property`)

| Evaluation Axis | SVG `<circle>` + `stroke-dashoffset` (Adopted) | CSS `conic-gradient()` + `@property --pct` |
| --- | --- | --- |
| **Continuous Indeterminate Cost** | **Compositor-only** when rotating a fixed-arc `<svg>` with `transform: rotate(360deg)` (0 main-thread repaints/sec). | **Main-thread / GPU raster Paint every frame**—`@property` enables typed interpolation of `<angle>`/`<percentage>`, but the gradient image itself must be re-rasterized across the entire element box on every tick. |
| **Determinate Update Cost** | Localized vector stroke repaint **only during the 240 ms transition** when `value` changes (e.g., once per 10 s telemetry poll); idle cost = 0. | Full-box gradient raster repaint during transition + radial `mask` composite to punch out the inner hole. |
| **Visual Fidelity at Small Sizes (16–48 px)** | Crisp anti-aliased vector stroke, native `stroke-linecap="round"` caps, clean inner track color, exact `pathLength="100"` math without `2πr` rounding drift. | Aliasing jaggedness on diagonal stops at `< 32px`, requires extra `radial-gradient` or `mask-composite: exclude` hacks for ring cutout, cannot natively produce rounded stroke caps without layered pseudo-dot trigonometry. |
| **Fallback & Testability** | Works in 100% of browsers and jsdom; `stroke-dashoffset` and `aria-valuenow` are directly inspectable in Vitest. | Requires `@property` support; jsdom does not parse or interpolate `@property` custom syntax. |
| **Decision** | **Use SVG `stroke-dashoffset` for determinate `RingProgress`, and `transform: rotate()` on a fixed-arc SVG for indeterminate `RingProgress`.** | **Do not use `@property` + `conic-gradient` for rings in this portal.** Reserve `@property` strictly for future non-looping decorative accents if ever needed. |

---

## 1. Motion Token Table (Vanilla CSS + Tailwind v4 `@theme inline`)

Add Section `1.5 Motion Tokens` inside `:root` and register matching utilities inside `@theme inline` in `portal/src/index.css`. All durations stay `<= 240 ms` for interactive transitions so the portal never feels sluggish.

### 1.1 Interaction Class Token Matrix

| Interaction Class | CSS Duration Token | Value | CSS Easing Token | Cubic-Bezier / Curve | Allowed Animated Properties | Example Usage |
| --- | --- | ---: | --- | --- | --- | --- |
| **Instant / Press** | `--motion-duration-instant` | `90ms` | `--motion-ease-snappy` | `cubic-bezier(0.2, 0, 0, 1)` | `transform`, `opacity` | Button `:active` press (`scale(0.98)`), switch/radio press |
| **Micro-control** | `--motion-duration-fast` | `140ms` | `--motion-ease-standard` | `cubic-bezier(0.22, 1, 0.36, 1)` | `background-color`, `border-color`, `color`, `opacity`, `transform` | Button hover, focus ring, row hover/selection, tab switch, copy `Check` swap |
| **Panel / Overlay Enter** | `--motion-duration-normal` | `180ms` | `--motion-ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | `transform`, `opacity` | `AuthModal`, `CommandPalette`, `DeletePluginDialog`, `ConfirmDialog`, `Toast`, `ShellNotices`, `Jump to bottom` |
| **Drawer / Sheet Enter** | `--motion-duration-panel` | `220ms` | `--motion-ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | `transform`, `opacity` | `SettingsDrawer` slide-in from right, mobile `JobSidebar` overlay slide-in from left |
| **Determinate Data** | `--motion-duration-data` | `240ms` | `--motion-ease-standard` | `cubic-bezier(0.22, 1, 0.36, 1)` | `transform` (`scaleX`), `stroke-dashoffset` | `ProgressBar` fill (`TopBar` RAM, `TelemetryPane`), `RingProgress` gauge |
| **Exit (DOM-retained)** | `--motion-duration-exit` | `110ms` | `--motion-ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | `transform`, `opacity` | Backdrop fade / inline collapsible states retained in DOM |
| **Spinner Loop** | `--motion-duration-spin` | `750ms` | `--motion-ease-linear` | `linear` | `transform` (`rotate`) | `Spinner`, `RingProgress` indeterminate arc, `RefreshCw` busy icon |
| **Indeterminate Sweep** | `--motion-duration-indeterminate` | `1400ms` | `--motion-ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | `transform` (`translateX`, `scaleX`) | `ProgressBar` indeterminate bar |
| **Skeleton Shimmer** | `--motion-duration-shimmer` | `1600ms` | `--motion-ease-linear` | `linear` | `transform` (`translateX`) | `Skeleton` `::after` sweep |
| **Ambient Status Pulse** | `--motion-duration-pulse` | `2200ms` | `--motion-ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | `opacity` (`1 -> 0.35 -> 1`) | `1.5px` live status dots (`Tailscale`, `streaming`, `running`), waiting cursor bar |

### 1.2 Reference CSS Declaration (`portal/src/index.css` Addition)

```css
/* Inside :root */
:root {
  --motion-duration-instant: 90ms;
  --motion-duration-fast: 140ms;
  --motion-duration-normal: 180ms;
  --motion-duration-panel: 220ms;
  --motion-duration-data: 240ms;
  --motion-duration-exit: 110ms;

  --motion-duration-spin: 750ms;
  --motion-duration-indeterminate: 1400ms;
  --motion-duration-shimmer: 1600ms;
  --motion-duration-pulse: 2200ms;

  --motion-ease-snappy: cubic-bezier(0.2, 0, 0, 1);
  --motion-ease-standard: cubic-bezier(0.22, 1, 0.36, 1);
  --motion-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --motion-ease-in: cubic-bezier(0.4, 0, 1, 1);
  --motion-ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
  --motion-ease-linear: linear;
}

/* Inside @theme inline (generates Tailwind v4 ease-* & animate-* utilities) */
@theme inline {
  --ease-snappy: var(--motion-ease-snappy);
  --ease-standard: var(--motion-ease-standard);
  --ease-out-expo: var(--motion-ease-out);
  --ease-in-fast: var(--motion-ease-in);

  --animate-spin-fast: ui-spin var(--motion-duration-spin) var(--motion-ease-linear) infinite;
  --animate-progress-indeterminate: ui-progress-indeterminate var(--motion-duration-indeterminate) var(--motion-ease-in-out) infinite;
  --animate-skeleton-shimmer: ui-skeleton-shimmer var(--motion-duration-shimmer) var(--motion-ease-linear) infinite;
  --animate-status-pulse: ui-status-pulse var(--motion-duration-pulse) var(--motion-ease-in-out) infinite;
  --animate-fade-in: ui-fade-in var(--motion-duration-fast) var(--motion-ease-out) both;
  --animate-dialog-in: ui-dialog-in var(--motion-duration-normal) var(--motion-ease-out) both;
  --animate-drawer-right-in: ui-drawer-right-in var(--motion-duration-panel) var(--motion-ease-out) both;
  --animate-drawer-left-in: ui-drawer-left-in var(--motion-duration-panel) var(--motion-ease-out) both;
  --animate-toast-in: ui-toast-in var(--motion-duration-normal) var(--motion-ease-out) both;
  --animate-notice-in: ui-notice-in var(--motion-duration-fast) var(--motion-ease-out) both;
}

@keyframes ui-spin {
  to { transform: rotate(360deg); }
}

@keyframes ui-progress-indeterminate {
  0%   { transform: translateX(-100%) scaleX(0.32); }
  50%  { transform: translateX(65%)   scaleX(0.52); }
  100% { transform: translateX(220%)  scaleX(0.28); }
}

@keyframes ui-skeleton-shimmer {
  0%   { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}

@keyframes ui-status-pulse {
  0%, 100% { opacity: 1; }
  50%      { opacity: 0.35; }
}

@keyframes ui-fade-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes ui-dialog-in {
  from { opacity: 0; transform: translateY(4px) scale(0.975); }
  to   { opacity: 1; transform: translateY(0)   scale(1); }
}

@keyframes ui-drawer-right-in {
  from { opacity: 0.7; transform: translateX(20px); }
  to   { opacity: 1;   transform: translateX(0); }
}

@keyframes ui-drawer-left-in {
  from { opacity: 0.7; transform: translateX(-20px); }
  to   { opacity: 1;   transform: translateX(0); }
}

@keyframes ui-toast-in {
  from { opacity: 0; transform: translateY(6px) scale(0.985); }
  to   { opacity: 1; transform: translateY(0)   scale(1); }
}

@keyframes ui-notice-in {
  from { opacity: 0; transform: translateY(-4px); }
  to   { opacity: 1; transform: translateY(0); }
}
```

> **Note on `will-change`:** None of the keyframes above hardcode `will-change` on resting elements. Only `.ui-skeleton::after` and `.ui-progress-indeterminate`—when mounted and actively sweeping—may carry `will-change: transform` (and only inside `@media (prefers-reduced-motion: no-preference)`), ensuring `0` extra GPU layers when idle.

---

## 2. Primitive APIs (`portal/src/components/ui/`)

All primitives use **React 19** (`ref` as a standard prop, no `forwardRef` boilerplate), semantic tokens from `portal/src/index.css`, `data-slot` attributes, and zero external dependencies.

### 2.1 `ProgressBar` (`portal/src/components/ui/ProgressBar.tsx`)

```ts
export type ProgressTone = "primary" | "accent" | "success" | "warning" | "error" | "auto";
export type ProgressSize = "xs" | "sm" | "md"; // 4px (h-1), 6px (h-1.5), 8px (h-2)

export interface ProgressBarProps {
  /** 0..max for determinate mode; omit or pass null/undefined for indeterminate shimmer. */
  value?: number | null;
  /** Maximum value (default 100). */
  max?: number;
  /** Accessible name (required for role="progressbar"). */
  label: string;
  /** Visual fill tone. "auto" maps >=90% -> error, >=75% -> warning, else primary. */
  tone?: ProgressTone;
  size?: ProgressSize;
  /** Optional secondary remainder fill class (e.g., bg-series-output/45 for memory split). */
  trackClassName?: string;
  className?: string;
}
```

- **DOM & ARIA Contract:**
  - Root track: `<div data-slot="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={isDeterminate ? Math.round(clamped) : undefined} aria-busy={!isDeterminate || undefined}>` with `relative w-full overflow-hidden rounded-full bg-surface-hover contain-strict`.
  - **Determinate fill:** `<span data-slot="progress-indicator" className="block h-full w-full origin-left rounded-full transition-transform duration-[var(--motion-duration-data)] ease-standard motion-reduce:transition-none" style={{ transform: \`scaleX(\${ratio})\` }} />` where `ratio = clamped / max`.
    - **Why `scaleX`:** Keeps `width: 100%` constant; updating `ratio` touches **only** the compositor thread—zero layout/reflow.
  - **Indeterminate fill:** `<span data-slot="progress-indicator" data-state="indeterminate" className="ui-progress-indeterminate block h-full w-1/2 rounded-full origin-left" />` animated via `animate-progress-indeterminate` (compositor `translateX` + `scaleX`).
  - **Reduced motion fallback:** Indeterminate indicator switches to static `w-full opacity-55` dashed/tinted fill (no off-screen freeze; see Section 4).

### 2.2 `RingProgress` (`portal/src/components/ui/RingProgress.tsx`)

```ts
export type RingTone = "primary" | "accent" | "success" | "warning" | "error" | "auto";

export interface RingProgressProps {
  /** 0..max for determinate arc; omit or pass null for indeterminate spinning arc. */
  value?: number | null;
  max?: number;
  /** Outer diameter in px (default 40). */
  size?: number;
  /** Stroke thickness in px (default 3). */
  strokeWidth?: number;
  tone?: RingTone;
  /** Accessible name (required when standalone; omit + set decorative if paired with text). */
  label?: string;
  /** Optional centered content (e.g., percentage readout or GoogleMark icon). */
  children?: React.ReactNode;
  className?: string;
}
```

- **DOM & Motion Mechanics:**
  - Uses normalized `<svg viewBox="0 0 36 36">` with two concentric `<circle cx="18" cy="18" r={r} fill="none" pathLength={100} />` (track + indicator), rotated `-90deg` so `0%` starts at 12 o'clock.
  - **Determinate:** `strokeDasharray="100 100"`, `strokeDashoffset={100 - pct}`, `strokeLinecap="round"`, `transition-[stroke-dashoffset] duration-[var(--motion-duration-data)] ease-standard motion-reduce:transition-none`. Only repaints during discrete data updates (e.g., 10 s telemetry refresh).
  - **Indeterminate:** Fixed arc `strokeDasharray="28 72"` (`strokeDashoffset="0"`), wrapping `<svg>` rotates continuously via `motion-safe:animate-spin-fast` (`transform: rotate(360deg)` — **100% compositor-only**).
  - **ARIA:** If `label` is provided: `role="progressbar"`, `aria-label={label}`, `aria-valuemin={0}`, `aria-valuemax={max}`, `aria-valuenow={isDeterminate ? Math.round(clamped) : undefined}`; if purely decorative around an icon (e.g., `AuthModal` status ring while text says `"Waiting for phone sign-in"`), set `aria-hidden="true"` on the SVG.

### 2.3 `Spinner` (`portal/src/components/ui/Spinner.tsx`)

```ts
export type SpinnerSize = "xs" | "sm" | "md" | "lg"; // 12px, 14px, 16px, 20px

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Matches shadcn/ui button icon slot spacing. */
  "data-icon"?: "inline-start" | "inline-end";
  /** Provide only for standalone spinners; omit inside aria-busy buttons. */
  label?: string;
  className?: string;
}
```

- **Mechanics:** Renders a crisp `Loader2` (`lucide-react`) or lightweight 270° stroke SVG (`currentColor`, `strokeWidth={2}`) with `shrink-0 motion-safe:animate-spin-fast` (`transform: rotate(360deg)`, `750ms linear infinite`).
- **Reduced motion:** Stops rotation (`animation: none`) and remains visibly rendered at full contrast (`opacity-90`) so pending state stays obvious alongside `aria-busy="true"` / `"Saving..."` text (never hidden or collapsed).
- **ARIA:** When `label` is omitted (inside buttons), `aria-hidden="true"`. When `label` is provided (standalone loader), wraps in `<span role="status" aria-label={label}>` with `<span className="sr-only">{label}</span>`.

### 2.4 `Skeleton` (`portal/src/components/ui/Skeleton.tsx`)

```ts
export type SkeletonVariant = "text" | "block" | "circle";

export interface SkeletonProps {
  variant?: SkeletonVariant;
  /** Optional multi-line text helper (renders N lines with last line at 72% width). */
  lines?: number;
  className?: string;
}
```

- **Mechanics (Zero-Repaint `translateX` Shimmer):**
  - Container: `<span data-slot="skeleton" aria-hidden="true" className="ui-skeleton relative block overflow-hidden bg-surface-raised border border-border-subtle/60 rounded-sm" />` with `contain: paint`.
  - Shimmer pseudo-element (`.ui-skeleton::after`):
    ```css
    .ui-skeleton::after {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-100%);
      background: linear-gradient(
        90deg,
        transparent 0%,
        color-mix(in srgb, var(--midground-base) 8%, transparent) 50%,
        transparent 100%
      );
      animation: ui-skeleton-shimmer var(--motion-duration-shimmer) var(--motion-ease-linear) infinite;
    }
    ```
  - **Luminance discipline:** Peak sheen is `8%` cream over `4–6%` surface (`<= 8%` contrast delta) — calm, zero harsh white flash on dark teal `#041c1c`.
  - **Container ARIA:** Parent loading region sets `aria-busy="true"` and `<span className="sr-only">Loading ...</span>`; individual `<Skeleton />` blocks remain `aria-hidden="true"`.
  - **Reduced motion:** `.ui-skeleton::after { display: none; }` — shows a calm static `bg-surface-raised` placeholder without freezing a bright stripe mid-element.

### 2.5 `Button` & 6-State Interaction Matrix (`portal/src/components/ui/Button.tsx`)

```ts
export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
export type ButtonSize = "xs" | "sm" | "md" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Replaces leading icon with <Spinner data-icon="inline-start" />, sets disabled + aria-busy. */
  pending?: boolean;
  /** Optional alternate text while pending (preserves layout stability). */
  pendingLabel?: string;
  ref?: React.Ref<HTMLButtonElement>;
}
```

#### Canonical 6-State Button Matrix

| State | Trigger / Selector | Visual Treatment | Motion Spec | Accessibility & Pointer Rules |
| --- | --- | --- | --- | --- |
| **1. `rest`** | Default | Semantic surface/border/ink per `variant` (`primary`: `bg-primary text-primary-foreground`; `secondary`: `bg-surface-raised border-border text-ink`; `outline`: `bg-transparent border-border text-ink`; `ghost`: `bg-transparent text-ink-secondary`; `destructive`: `bg-destructive/10 border-destructive/35 text-destructive` or solid in confirm CTA) | Resting `transform: scale(1)` | `type="button"` default; `min-h-8` on mobile (`<sm`) for touch ergonomics |
| **2. `hover`** | `:hover:not(:disabled)` | Subtle surface elevation (`bg-surface-hover` / `border-border-bright`; `primary`: `bg-primary/90`; `destructive`: `bg-destructive/20`) | `transition-[background-color,border-color,color,opacity,transform]` `140ms` (`--motion-ease-standard`) | Pointer cursor; no scale-up on hover (restrained developer-tool aesthetic) |
| **3. `active`** | `:active:not(:disabled)` | Pressed fill (`bg-surface-active`) + tactile micro-compression **`scale(0.98)`** (`motion-safe:active:scale-[0.98]`) | `90ms` (`--motion-ease-snappy`) via `transform` (compositor-only) | Never triggers when `disabled` or `pending`; disabled under `prefers-reduced-motion: reduce` |
| **4. `focus-visible`** | `:focus-visible` | `2px` crisp Hermes amber ring (`box-shadow: 0 0 0 2px var(--brand-accent-base)`) inherited from `index.css:225-233` | Immediate (zero ring lag) so keyboard Tab scanning feels instant | Never show focus ring on mouse click; never suppress `:focus-visible` |
| **5. `disabled`** | `disabled={true}` (non-pending) | `opacity-45`, muted surface/border, no hover/active shifts | `transition-none` on pointer events | `disabled` attribute, `cursor-not-allowed` (or `pointer-events-none` when paired with tooltip-free controls) |
| **6. `loading` (`pending`)** | `pending={true}` | `opacity-75` (distinct from inert disabled), leading `<Spinner data-icon="inline-start" />` replaces static start icon, optional `pendingLabel` (`"Saving..."`, `"Running..."`) | Spinner rotates via `animate-spin-fast` (`750ms linear`, compositor-only) | Sets BOTH `disabled={true}` AND `aria-busy="true"` so double-submit is impossible and screen readers announce busy state |

### 2.6 Entrance Utility Classes (Panels, Overlays, Toasts, Notices)

Rather than adding wrapper JS state machines, expose composable CSS utility classes in `portal/src/index.css` backed by the `@theme inline` animations in Section 1.2:

| Utility Class | Keyframe | Duration & Easing | Intended Surface |
| --- | --- | --- | --- |
| `ui-enter-backdrop` | `ui-fade-in` | `140ms` `ease-out-expo` | Modal / Drawer / Mobile Sidebar scrim (`bg-canvas/80`) |
| `ui-enter-fade` | `ui-fade-in` | `140ms` `ease-out-expo` | Subtle opacity-only indicator/panel reveals (`ActivityRail` active bar, optional `SettingsDrawer` tab switch) |
| `ui-enter-dialog` | `ui-dialog-in` | `180ms` `ease-out-expo` | Centered modals (`AuthModal`, `CommandPalette`, `DeletePluginDialog`, `ConfirmDialog`) |
| `ui-enter-drawer-right` | `ui-drawer-right-in` | `220ms` `ease-out-expo` | Right-docked sheet (`SettingsDrawer`) |
| `ui-enter-drawer-left` | `ui-drawer-left-in` | `220ms` `ease-out-expo` | Mobile left overlay (`JobSidebar` on `<md`) |
| `ui-enter-toast` | `ui-toast-in` | `180ms` `ease-out-expo` | Floating notification toast (`App.tsx`) & `Jump to bottom` pill (`TerminalPane`) |
| `ui-enter-notice` | `ui-notice-in` | `140ms` `ease-out-expo` | Top banner (`ShellNotices` in `App.tsx`) and inline `role="alert"` error cards |

> **List Entrance Discipline:** Do **NOT** animate individual rows on filter/search updates (`JobSidebar`, `CommandPalette`) or live WebSocket appends (`TerminalPane` log lines, `ScratchpadPane` markdown stream). High-frequency updates must paint immediately with `0 ms` entrance delay to protect readability and 60 fps scrolling on Pixel 7 Pro.

---

## 3. Per-Component Application Map (All 11 Portal Components)

This map covers every component in `portal/src/` against its **current implementation** so downstream implementation beads apply motion surgically without breaking existing test hooks.

| # | Component & File | Current Motion / Anti-Patterns | Target Motion Primitives & Changes | Explicitly Un-Animated (Keep `0ms`) & Test-Hook Guardrails |
| --- | --- | --- | --- | --- |
| **1** | **App Shell & Toasts**<br>`portal/src/App.tsx` | Mobile sidebar backdrop (`:199-205`) has `transition-opacity` on a conditional mount (never transitions!); drawer wrapper (`:208-216`), notice banner (`:154-193`), and toast (`:296-326`) snap with no mount entrance; split handle (`:225-261`) transitions colors only. | - Apply `ui-enter-notice` to `<div role="alert">` (`ShellNotices`, `:156`).<br>- Apply `ui-enter-backdrop` to mobile sidebar scrim (`:203`) and `max-md:ui-enter-drawer-left` to mobile `JobSidebar` container (`:210`).<br>- Apply `ui-enter-toast` to floating toast (`:300`) keyed on `toast` so new toast messages subtly re-cue.<br>- Apply Button 6-state press (`motion-safe:active:scale-[0.98]`) on `Retry`, `Dismiss notice`, `Dismiss notification`.<br>- Add thin subtle `ProgressBar` indeterminate bar? No—keep shell chrome calm; only use `Suspense` fallback `<Skeleton>` for lazy panes (`PluginsPane`, `TelemetryPane`, `:273-282`) instead of `fallback={null}` so slow phone loads never flash blank canvas. | - **Split drag resize (`:225-267`):** NEVER transition `height` on the terminal wrapper (`:263`) during drag—must track pointer at `0 ms`.<br>- **Test hooks:** Keep `role="separator"`, `aria-label="Resize scratchpad and terminal panes"`, and full toast text (`App.test.tsx:362`). Synchronous unmount on dismiss. |
| **2** | **TopBar**<br>`portal/src/components/TopBar.tsx` | **Layout anti-pattern (`:127`):** RAM bar uses `transition-[width,background-color] duration-150` + `style={{ width: \`${memPct}%\` }}` (triggers Layout reflow every poll!). `Tailscale` dot uses Tailwind `animate-pulse` (`2s`, strong 50% dip). Action buttons lack tactile `:active` press micro-scale. | - **Replace RAM bar (`:125-130`)** with `<ProgressBar value={memPct} tone="auto" size="sm" label="Pixel 7 Pro memory usage" className="w-14" />` (`scaleX` compositor-only!).<br>- Migrate `Tailscale` live dot (`:106`) to `motion-safe:animate-status-pulse` (`2200ms`).<br>- Apply `<Button>` 6-state matrix + `<Spinner data-icon="inline-start" />` to mobile toggle, Google Auth, Command Palette, Sync (`RefreshCw` uses `animate-spin-fast`), and Settings buttons. | - **Daemon URL `<input>` (`:172`):** Color/border transition only (`140ms`); zero width change on dirty badge.<br>- **Test hooks:** Preserve exact `"harness-phone · c0deconnoiseur@gmail.com"`, `aria-label="Daemon URL"`, `Sign in with Google Antigravity`, `Open Daemon Settings`. |
| **3** | **ActivityRail**<br>`portal/src/components/ActivityRail.tsx` | Nav buttons (`:97-135`), sidebar toggle (`:140-163`), and utility buttons (`:171-191`) transition colors only; active left indicator (`:113-116`) snaps without fade; active-run dot (`:119-123`) is static. | - Apply Button 6-state matrix (`motion-safe:active:scale-[0.98]`, `140ms` standard ease) to rail buttons.<br>- Apply `ui-enter-fade` (`140ms`) to the `2px` active left accent bar (`:113`).<br>- Add `motion-safe:animate-status-pulse` to the `showActiveRunDot` (`:120`, when `stats.active_runs > 0`) while keeping `showTelemetryDot` static (avoids noisy flashing on error). | - **Zero tooltip bounce or icon wobble.**<br>- **Test hooks:** Preserve exact `aria-label` values (`"Python Plugins Studio"`, `"Pixel 7 Pro Telemetry & Health"`) and `aria-current="page"`. |
| **4** | **JobSidebar**<br>`portal/src/components/JobSidebar.tsx` | Missing initial loading `Skeleton` (shows `"No runs recorded yet"` flash before first `/api/runs` resolves); row actions (`:410-445`) transition opacity/color on hover; delete button spins `Loader2`; status pill uses `motion-safe:animate-pulse` (`:35`). | - Add `Skeleton` (3 stacked compact run-card skeletons using `translateX` shimmer) when initial runs fetch is pending (if `runsLoading` exposed or tracked locally on first mount/refresh when `runs.length === 0`).<br>- Apply Button 6-state matrix + `<Spinner>` to `Refresh runs`, `Retry`, `Reset filters`, `Delete run`, and filter pills (`All`, `Active`, `Done`, `Failed`).<br>- Apply `ui-enter-notice` to the `showLoadError` alert (`:280`).<br>- Switch active run dot (`:35`) to `motion-safe:animate-status-pulse`. | - **Run list rows (`:349-450`):** **ZERO mount/stagger animation** on search/filter changes so typing in `Search runs` feels instant.<br>- **Test hooks (HIGH RISK):** Keep exact accessible names `"All"`, `"Done"`, `"Failed"`, `aria-label="Job Queue Sidebar"`, `aria-label="Search runs"`, `aria-label="Delete run"`, and immediate 1-click delete (`App.test.tsx:350-365`). |
| **5** | **ScratchpadPane**<br>`portal/src/components/ScratchpadPane.tsx` | Streaming pill (`:228`) and waiting caret (`:452`, `:533`) use `animate-pulse`; buttons lack `motion-reduce:transition-none` and `:active` press feedback; error alert (`:385`) snaps in; waiting-for-first-token state (`:449-455`) shows only a tiny bar rather than a structured loading cue. | - Apply Button 6-state matrix (`Run`, `Stop`, `Copy`, `Reload into Composer`, `Open Settings`, `Reuse`, suggestion pills) with `<Spinner data-icon="inline-start" />` on `Run` (`submitting`).<br>- Add a subtle `1.5px` `<ProgressBar value={null} tone="accent" size="xs" label="Streaming response" />` along the top edge of the active output `<article>` (or beneath `card-header`) while `isSelectedActive` is true, paired with 2–3 calm `<Skeleton variant="text" />` lines while waiting for the first token (`!renderedMd && isSelectedActive`).<br>- Apply `ui-enter-notice` to the `hasError` `role="alert"` card (`:385`).<br>- Switch streaming dot + caret (`:228`, `:533`) to `motion-safe:animate-status-pulse`. | - **Rendered Markdown prose (`.md-prose`, `:524-528`):** **ZERO transition/animation on streamed text chunks**—DOM updates on every token frame must never trigger transitions.<br>- **Test hooks:** Preserve `"Prompt input"`, `"Run prompt"`, `"LLM Scratchpad"`, heading `"Live Stream"`, and exact `"${wsStatus} · ${dur}"` badge string (`App.test.tsx:387-603`). |
| **6** | **TerminalPane**<br>`portal/src/components/TerminalPane.tsx` | Floating `Jump to bottom` pill (`:386-395`) snaps in/out; header/action buttons omit `motion-reduce:transition-none` and press scale; WS dot uses `animate-pulse`; `Exec` button uses `Loader2`. | - Apply `ui-enter-toast` to the floating `Jump to bottom` button (`:386`) when scrolled up.<br>- Apply Button 6-state matrix + `<Spinner>` to `Exec`, `Ctrl+C`, `Copy`, `Clear`, and stream filter buttons (`all`, `stdout`, `stderr`, `system`).<br>- Switch `wsDotClass` (`:172`) to `motion-safe:animate-status-pulse`. | - **Terminal log lines (`:324-380`):** **STRICTLY ZERO entrance/transform animation** per line (prevents compositor layer explosion during 1,000-line stdout bursts). Keep only lightweight `:hover` background wash.<br>- **Test hooks:** Keep single non-duplicated stream filter group (`/^stderr/i`, `/^all/i`), `"Termux Console"`, `"Termux shell command"`, and isolated `line.text` span (`App.test.tsx:425-456`). |
| **7** | **TelemetryPane**<br>`portal/src/components/TelemetryPane.tsx` | `SegmentedBar` (`:56-77`) transitions 16 spans' colors (`duration-300`, missing `motion-reduce:transition-none`); `StatusBadge` (`:108`) uses `animate-pulse`; no skeleton state before initial `/api/system` load; `Refresh` button uses `Loader2`. | - Upgrade the 4 KPI bars: either replace `SegmentedBar` with `<ProgressBar tone="auto" />` (`scaleX` compositor-only) OR add a compact `<RingProgress value={memPct} size={40} strokeWidth={3.5} tone="auto" />` beside the primary Memory & Storage KPI readouts while converting linear tracks to `<ProgressBar />` (removing 64 individual color-transitioning `<span>` nodes across 4 cards!).<br>- Show `<Skeleton>` placeholders inside KPI values when `stats.daemon_uptime_secs === 0 && !healthErr && refreshing`.<br>- Apply `ui-enter-notice` to `healthErr` alert (`:250`).<br>- Apply Button 6-state matrix + `<Spinner>` to `Refresh`, `Retry`, and `One-Click Phone Diagnostics` cards (`motion-safe:active:scale-[0.99]` for larger cards).<br>- Switch `StatusBadge` pulse (`:108`) to `motion-safe:animate-status-pulse`. | - **Table rows (`:452-475`):** Hover background transition (`140ms`) only; zero row mount animations.<br>- **Test hooks:** Preserve `/Pixel 7 Pro · Termux \+ Go tsnet/i`, `"40.0%"`, `"18.5 MB"`, and `/System & Kernel Summary/i` (`App.test.tsx:504-510`). |
| **8** | **PluginsPane**<br>`portal/src/components/PluginsPane.tsx` | `DeletePluginDialog` (`:108-174`) snaps onto screen with no backdrop/dialog entrance; Python runtime dot (`:560`) uses `animate-pulse`; mode switcher, catalog items, `Run on Pixel 7 Pro`, `Save Plugin to Phone`, `Delete Plugin`, `Refresh`, `+ New` lack `:active` scale and `motion-reduce:transition-none`; no loading skeleton when switching plugins (`getPlugin` async fetch `:229`). | - Apply `ui-enter-backdrop` + `ui-enter-dialog` to `DeletePluginDialog` (`:109-125`).<br>- Apply Button 6-state matrix + `<Spinner>` to `Run on Pixel 7 Pro`, `Save Plugin to Phone`, `Delete Plugin`, `Confirm Delete`, `Cancel`, `Refresh`, `+ New`, and mode switcher buttons.<br>- Show compact `<Skeleton variant="block" />` inside the code editor area while `getPlugin()` is fetching an unselected plugin's code.<br>- Apply `ui-enter-notice` to `runError` (`:908`), `edMsg` (`:1076`), and `Catalog Unavailable` (`:624`).<br>- Switch Python runtime dot (`:560`) to `motion-safe:animate-status-pulse`. | - **Catalog filter (`:586-608`):** Zero row enter/exit animation while typing.<br>- **Test hooks (HIGH RISK):** Keep `Run Plugin` and `Edit Python & Manifest` as `<button aria-pressed>` (NOT `role="tab"`), keep `"Target URL"`, `"Max Chars"`, `Save Plugin to Phone`, `Run on Pixel 7 Pro`, and `'"Target URL" is required.'` (`App.test.tsx:467-490`). |
| **9** | **SettingsDrawer**<br>`portal/src/components/SettingsDrawer.tsx` | Right drawer (`:345-360`) and nested `Confirm Sign-Out` modal (`:845-916`) snap onto screen with no entrance; tab switches (`:393-420`), provider radios (`:481-505`), API key reveal buttons, `Save to Phone`, and `Sign Out` omit `:active` scale and `motion-reduce:transition-none`; save error banner (`:789`) snaps in. | - Apply `ui-enter-backdrop` to outer overlay (`:347`) and `ui-enter-drawer-right` (`220ms`, `translateX(20px) -> 0`) to the drawer panel (`:358`).<br>- Apply `ui-enter-backdrop` + `ui-enter-dialog` to the nested Sign-Out `ConfirmDialog` (`:847-863`).<br>- Apply `ui-enter-notice` to `isSaveError` banner (`:789`) and `authErr` (`:607`).<br>- Apply Button 6-state matrix + `<Spinner>` to `Save to Phone`, `Apply & Sync`, `Sign Out`, `Sign in with Google`, `Refresh`, tab buttons, and key reveal buttons. | - **Tab panel switch (`:425-785`):** Keep instant (or subtle `ui-enter-fade` `140ms` opacity-only, zero slide) so switching tabs never delays form input.<br>- **Test hooks (HIGH RISK):** Keep exact dialog name `"Settings"`, keep `"Default Model"` rendered on default tab (`defaults`), keep `Save to Phone` and `Close settings` (`App.test.tsx:526-535`). Synchronous unmount on close. |
| **10** | **AuthModal**<br>`portal/src/components/AuthModal.tsx` | Modal backdrop & card (`:228-242`) snap onto screen; loopback status ring (`:318-327`) uses a pulsing static border (`animate-pulse`) rather than a crisp spinning progress ring; mode switch (`auto` ↔ `code`) snaps; buttons lack `:active` scale and `motion-reduce:transition-none`. | - Apply `ui-enter-backdrop` + `ui-enter-dialog` to modal scrim & dialog (`:228-242`).<br>- **Replace loopback status ring (`:318-327`)** with `<RingProgress value={null} size={56} strokeWidth={2} tone="accent"><GoogleMark className="w-5 h-5" /></RingProgress>` (indeterminate compositor-rotated arc — far calmer and more informative than a pulsing circle!).<br>- Switch waiting pill dot (`:341`) to `motion-safe:animate-status-pulse`.<br>- Apply `ui-enter-notice` to `authModalError` (`:558`).<br>- Apply Button 6-state matrix + `<Spinner>` to `Verify`, `Switch to Remote Browser Code Flow`, `Re-open on Phone`, `Open Sign-In Here`, `Copy URL` (with crisp `Check` icon swap), `Done`, and `Cancel`. | - **Auto-submit on paste (`:498-512`):** Zero delay before calling `submitCode()`.<br>- **Test hooks (HIGH RISK):** Keep named export `isAutoSubmittableAuthInput`, dialog name `"Google Antigravity Sign-In"`, and all exact copy assertions (`AuthModal.test.tsx:161-245`). Synchronous unmount on close. |
| **11** | **CommandPalette**<br>`portal/src/components/CommandPalette.tsx` | Backdrop & modal (`:435-447`) snap onto screen; option rows (`:555-586`) transition colors without `motion-reduce:transition-none`; `ESC` button lacks press feedback. | - Apply `ui-enter-backdrop` (`:436`) + `ui-enter-dialog` (`180ms`, `scale(0.975)` + `4px` rise, `:446`) for Raycast/Linear-style crisp appearance.<br>- Apply Button 6-state hover/focus/active transitions (`140ms`, `motion-reduce:transition-none`) on `ESC` close button; keep option rows on fast `100ms` background/border highlight (no per-option scale!). | - **Filtered listbox options (`:519-595`):** **ZERO mount/stagger animation** on query typing or arrow-key navigation; `scrollIntoView({ block: "nearest" })` stays instant (no smooth-scroll lag during rapid `ArrowDown` hold).<br>- **Test hooks:** Preserve dialog name `"Command Palette"`, `"Search commands"`, and `"sys-audit"` + `{Enter}` execution (`App.test.tsx:557-571`). Synchronous unmount on close. |

---

## 4. Reduced-Motion Behavior Matrix (`prefers-reduced-motion: reduce`)

### 4.1 Critical Fix for `portal/src/index.css:250-258`

The existing stylesheet contains a blanket reduced-motion kill-switch:

```css
/* Existing portal/src/index.css:250-258 */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

**Bug to Prevent:** While `animation-duration: 0.01ms !important; animation-iteration-count: 1 !important;` works cleanly for finite entrance keyframes (`from { opacity: 0 } to { opacity: 1 }`, snapping them to their visible `to` state), it **breaks infinite translate-based loaders**:
- `.ui-skeleton::after` finishes at `100% { transform: translateX(100%) }` (off-canvas) — benign, though `display: none` is cleaner and avoids an unnecessary layer.
- `.ui-progress-indeterminate` finishes at `100% { transform: translateX(220%) }` — **completely off-canvas, making an indeterminate progress bar look empty (0%)!**

Therefore, inside `@media (prefers-reduced-motion: reduce)` in `portal/src/index.css`, append explicit static-fallback rules immediately after the global safeguard:

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }

  /* Keep indeterminate progress bars visibly filled (static striped/tinted bar)
   * instead of frozen off-canvas at translateX(220%). */
  .ui-progress-indeterminate {
    animation: none !important;
    width: 100% !important;
    transform: none !important;
    opacity: 0.55;
    background-image: repeating-linear-gradient(
      -45deg,
      currentColor 0 6px,
      transparent 6px 12px
    );
  }

  /* Show calm static placeholder surface with zero shimmer layer. */
  .ui-skeleton::after {
    display: none !important;
  }

  /* Keep spinner and indeterminate ring static at 12 o'clock (never hidden). */
  .ui-spinner,
  .ui-ring-indeterminate {
    animation: none !important;
    transform: none !important;
  }
}
```

### 4.2 Complete Reduced-Motion Matrix

| Primitive / Surface | `prefers-reduced-motion: no-preference` | `prefers-reduced-motion: reduce` | WCAG Alignment |
| --- | --- | --- | --- |
| **`ProgressBar` (Determinate)** | Smooth `240ms` `scaleX()` transform transition | Instant `scaleX()` snap (`0.01ms`); fill accuracy unchanged | SC 2.3.3 |
| **`ProgressBar` (Indeterminate)** | `1400ms` compositor `translateX`/`scaleX` sweep | Static full-width tinted/striped indicator (`opacity: 0.55`, `transform: none`) + `aria-busy="true"` | SC 2.2.2, SC 2.3.3 |
| **`RingProgress` (Determinate)** | `240ms` `stroke-dashoffset` transition on data update | Instant `stroke-dashoffset` update; exact arc percentage preserved | SC 2.3.3 |
| **`RingProgress` (Indeterminate)** | `750ms` linear compositor `rotate(360deg)` on fixed 28% arc | Static 28% arc at top (`transform: none`) + paired status copy (`"Waiting for phone sign-in..."`) | SC 2.2.2, SC 2.3.3 |
| **`Spinner`** | `750ms` linear compositor `rotate(360deg)` | Static crisp spinner icon (`transform: none`, full contrast) paired with `aria-busy="true"` + verb (`"Saving..."`) | SC 2.2.2 |
| **`Skeleton`** | `1600ms` `translateX(-100% -> 100%)` 8%-alpha sheen on `::after` | Static `bg-surface-raised` block (`::after` hidden via `display: none`) + container `aria-busy="true"` | SC 2.2.2, SC 2.3.3 |
| **`Button` (6 States)** | `140ms` color/border transition + `90ms` `:active` `scale(0.98)` | Instant state color/border swap; `:active` stays `scale(1)` (`motion-reduce:active:scale-100`); `:focus-visible` amber ring unchanged | SC 2.3.3 |
| **Modals & Command Palette** | `180ms` `ui-dialog-in` (`opacity` + `translateY(4px)` + `scale(0.975)`) + `140ms` backdrop fade | Instant appearance at final `opacity: 1; transform: none` | SC 2.3.3 |
| **Drawers (`SettingsDrawer`, mobile `JobSidebar`)** | `220ms` `ui-drawer-right-in` / `ui-drawer-left-in` (`20px` slide + opacity) | Instant appearance at final position (`transform: none`) | SC 2.3.3 |
| **Toasts, Notices & Jump-to-Bottom** | `140–180ms` `opacity` + `4–6px` vertical nudge | Instant appearance at final position (`opacity: 1; transform: none`) | SC 2.3.3 |
| **Ambient Status Dots & Streaming Caret** | `2200ms` `opacity` breath (`1 -> 0.35 -> 1`, `0.45 Hz` `< 3 Hz`) | Static solid dot/caret at `opacity: 1` (semantic color still conveys connected/streaming) | SC 2.2.2, SC 2.3.1 |
| **Scroll Behavior** | Native scrolling (instant on log auto-follow and `scrollIntoView`) | `scroll-behavior: auto !important` enforced globally | SC 2.3.3 |

---

## 5. Performance & Bundle Budget + Verification Protocol

### 5.1 Hard Budgets

| Budget Dimension | Current Baseline | Ceiling After Motion Implementation | Rationale |
| --- | --- | --- | --- |
| **Runtime Dependencies (`portal/package.json`)** | `6` (`dompurify`, `highlight.js`, `lucide-react`, `marked`, `react`, `react-dom`) | **`6` (+0)** | Zero motion libraries (`framer-motion`, `motion`, `@react-spring/*`, `tailwindcss-animate`, `tw-animate-css` are all banned). |
| **Production Bundle Total (gzipped)** | `~448 KB` (per `docs/ui-component-audit.md`) | **`<= 453 KB` (+5.0 KB max delta)** | Protects cold load on Pixel 7 Pro over Tailscale HTTPS. |
| **CSS Motion Delta (gzipped)** | `0 KB` | **`<= +2.0 KB` gzip** | Tokens, 9 `@keyframes`, utility classes, and reduced-motion fallbacks in `portal/src/index.css`. |
| **JS Primitive Delta (gzipped)** | `0 KB` | **`<= +2.5 KB` gzip** | `ProgressBar`, `RingProgress`, `Spinner`, `Skeleton`, `Button` under `portal/src/components/ui/`. |
| **Layout-Triggering Animated Properties** | `1` (`TopBar.tsx:127` `transition-[width]`) | **`0`** | Zero `transition-[width|height|top|left|margin|padding]` or `transition-all` in `portal/src/`. |
| **Static/Permanent `will-change` Nodes** | `0` | **`0` at rest; `<= 8` active promoted layers** | Prevents GPU tile exhaustion on mobile Chrome (Pixel 7 Pro). |
| **Continuous 60 fps Main-Thread Paint Loops** | `0` | **`0`** | No `background-position`, `box-shadow`, `filter`, or `@property` `conic-gradient` infinite keyframes. |
| **Frame Time Budget (Mobile 60 Hz)** | `<= 16.67 ms` / frame | **`<= 16.67 ms` P95; `0` dropped frames during modal/drawer open & skeleton/spinner idle** | Verified under 4x CPU throttle in Chromium DevTools / Playwright trace. |

### 5.2 How the Verify Bead Measures Every Budget

Downstream verification (`vb-e0d5.*` verify bead) runs a 4-stage automated + browser-trace check:

#### Stage A — Static Source & Dependency Audit (CI / PowerShell / Node, `< 5s`)
1. **Zero-dep gate:** Assert `Object.keys(require('./portal/package.json').dependencies).length === 6`.
2. **Forbidden animation property grep** across `portal/src/`:
   - Fail on `transition-all`
   - Fail on `transition-\[[^\]]*(width|height|top|left|right|bottom|margin|padding|background-position)`
   - Fail on `@keyframes` animating `width`, `height`, `top`, `left`, `margin`, `padding`, `background-position`, `box-shadow`, or `conic-gradient`
   - Fail on unconditional `will-change:` outside `@media (prefers-reduced-motion: no-preference)` or active loader selectors
   - Fail on `animate-bounce` or `animate-ping` (banned noisy patterns)
3. **Reduced-motion rule presence:** Assert `portal/src/index.css` defines `.ui-progress-indeterminate`, `.ui-skeleton::after`, and `.ui-spinner` / `.ui-ring-indeterminate` overrides inside `@media (prefers-reduced-motion: reduce)`.

#### Stage B — Build & Bundle Size Verification (`npm run build` in `portal/`)
1. Run `npm run typecheck`, `npm run lint`, and `npm run build`.
2. Measure gzipped sizes of `portal/dist/assets/*.js` and `portal/dist/assets/*.css` (via Node `zlib.gzipSync` or Vite build report).
3. Assert:
   - Total gzipped assets `<= 453 KB` (and delta vs. pre-motion commit `<= +5.0 KB` total, CSS `<= +2.0 KB`, new UI primitives `<= +2.5 KB`).
   - Lazy chunks (`AuthModal`, `CommandPalette`, `PluginsPane`, `SettingsDrawer`, `TelemetryPane`) remain code-split from the initial shell chunk.

#### Stage C — Unit & Accessibility Contract Tests (`npm run test` in `portal/`)
Extend Vitest + Testing Library coverage for the new primitives and existing suites (`App.test.tsx`, `AuthModal.test.tsx`):
1. **`ProgressBar`:** Determinate renders `role="progressbar"`, `aria-valuenow`, and `transform: scaleX(0.4)` (never `style.width`); indeterminate omits `aria-valuenow`, sets `aria-busy="true"`, and attaches `.ui-progress-indeterminate`.
2. **`RingProgress`:** Determinate updates `stroke-dashoffset` accurately (`100 - pct` on `pathLength="100"`); indeterminate applies `animate-spin-fast` on `<svg>` with fixed `stroke-dasharray`.
3. **`Button` 6-state contract:** `pending={true}` sets `disabled`, `aria-busy="true"`, renders `[data-icon="inline-start"]` spinner, and prevents duplicate `onClick` invocations.
4. **`Skeleton`:** Individual shapes have `aria-hidden="true"` and `.ui-skeleton` class.
5. **Regression gate:** 100% of existing assertions in `portal/src/App.test.tsx` and `portal/src/components/AuthModal.test.tsx` pass unmodified (verifying synchronous unmounts and preserved accessible names).

#### Stage D — Headless Browser Compositor & Reduced-Motion Trace (Playwright / Chromium CDP)
Run against `npm run preview` at **390×844** (Pixel 7 Pro viewport, `4×` CPU throttle) and **1440×900** (desktop):
1. **Zero Paint Flashing on Continuous Loaders:** Enable CDP `Performance` / `Tracing` (`blink.user_timing`, `devtools.timeline`) for 2 seconds while `Skeleton`, `Spinner`, `ProgressBar` (indeterminate), and `RingProgress` (indeterminate) are mounted. Assert `Layout` event count `=== 0` and steady-state `Paint` events after initial rasterization `=== 0`.
2. **Compositor Layer Cap:** Query CDP `LayerTree.layerTreeDidChange` / layer snapshot while `Mission Control` + `SettingsDrawer` are open; assert active animated promoted layers `<= 8`.
3. **Reduced-Motion Visual & Computed-Style Audit:** Call `page.emulateMedia({ reducedMotion: 'reduce' })` and verify:
   - `.ui-progress-indeterminate` has computed `animationName === 'none'`, `transform === 'none'`, and visible bounding box `width > 0` (NOT frozen off-screen).
   - `.ui-skeleton::after` has computed `display === 'none'`.
   - `.ui-spinner` and `.ui-ring-indeterminate` have `animationName === 'none'` and `opacity >= 0.8`.
   - Opening `CommandPalette`, `SettingsDrawer`, and `AuthModal` reaches `opacity === '1'` and `transform === 'none'` on the first painted frame with zero layout shift (`CLS === 0`).
