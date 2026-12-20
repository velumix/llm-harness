# Portal UI Component Audit & Reference Benchmark (`vb-2139.1`)

> **Scope:** Read-only architecture and component audit of `portal/src/` against (1) shadcn/ui composition & accessibility contracts, (2) the official `NousResearch/hermes-agent` web dashboard & TUI reference (`$env:TEMP/hermes-agent-ref`), and (3) the `terminal-dark` / structured log-viewer design pattern.
> **Target Delivery:** Downstream wave beads `vb-2139.2` (Shell), `vb-2139.3` (Data Panes), and `vb-2139.4` (Forms & Overlays).
> **Portal Baseline:** React `19.1.0`, Tailwind CSS `4.1.7` (`@tailwindcss/vite`), Lucide `0.511.0`, 6 runtime dependencies, **448 KB gzip** production bundle baseline served to desktop and **Pixel 7 Pro** over Tailscale HTTPS.

---

## 1. Executive Architectural Decision: Adopt vs. Adapt-Natively

### Decision: **ADAPT NATIVELY — Zero New Runtime Dependencies**

> **Binding Rule for Downstream Beads (`vb-2139.2`, `.3`, `.4`):**
> **DO NOT** add `@radix-ui/*`, `shadcn`, `cmdk`, `vaul`, `class-variance-authority`, `tailwind-merge`, or `clsx` to `portal/package.json`. Runtime dependencies remain frozen at the existing 6 packages (`dompurify`, `highlight.js`, `lucide-react`, `marked`, `react`, `react-dom`).

Instead, **adapt shadcn/ui's composition grammar, ARIA contracts, `data-slot` / `data-icon` semantics, and `hermes-agent` interaction patterns natively** as lightweight local primitives under `portal/src/components/ui/` (plain React 19 + existing Tailwind CSS v4 `@theme inline` tokens in `portal/src/index.css` + `lucide-react`).

### Quantitative Justification

#### A. Bundle-Size Impact Against the 448 KB Gzip Baseline

| Candidate Package (shadcn/Radix stack) | Minified | Gzipped (Bundlephobia) | Portal Purpose |
| --- | ---: | ---: | --- |
| `@radix-ui/react-dialog` (Dialog + Sheet) | ~41.1 KB | ~13.9 KB | `AuthModal`, `SettingsDrawer`, `CommandPalette` |
| `@radix-ui/react-select` | ~88.6 KB | ~29.7 KB | `ScratchpadPane` provider selector |
| `@radix-ui/react-tabs` | ~25.5 KB | ~8.5 KB | `PluginsPane` / `SettingsDrawer` tabs |
| `cmdk` | ~48.4 KB | ~16.3 KB | `CommandPalette` |
| `vaul` | ~34.0 KB | ~9.4 KB | Mobile drawer/sheet |
| `class-variance-authority` + `tailwind-merge` | ~23.5 KB | ~7.8 KB | Variant & class composition |
| **Combined Radix/shadcn Stack (gross / deduped est.)** | **~261 KB** | **~55–86 KB (+12–19%)** | **Exceeds budget on already-heavy 448 KB gz app** |
| **Native `portal/src/components/ui/` Primitives** | **~6–9 KB** | **~2.0–3.0 KB (+0.5%)** | **Full ARIA/composition parity at <5% of the cost** |

*The portal's 448 KB gzip baseline is already dominated by `highlight.js` (full language bundle) + `marked` + `dompurify` + React 19. Adding 55–86 KB gzip of headless primitives for only 11 components (3 overlays, 1 `<select>`, 1 palette) degrades first-load latency over mobile/Tailscale links with minimal leverage.*

#### B. Phone-First (Pixel 7 Pro) & Ecosystem Fit

1. **Native Mobile Input Ergonomics:** Keeping native `<select>` (enhanced with `<optgroup>` + custom chevron) preserves Android Chrome's native OS picker sheet on Pixel 7 Pro, avoiding Radix `Select` portal/scroll-lock glitches on small viewports.
2. **Gesture & Viewport Safety:** `vaul` drag-to-dismiss gestures routinely fight vertical form scrolling inside mobile settings sheets; a native CSS/portal `Sheet` with `h-dvh`, backdrop click, Escape handling, and focus trapping is faster and more predictable on touch devices.
3. **Precedent in `hermes-agent`:** Even the much larger official `hermes-agent` web dashboard (`$env:TEMP/hermes-agent-ref/web/package.json`) ships **zero** `@radix-ui/*`, `cmdk`, or `vaul` dependencies — its overlays (`ConfirmDialog.tsx`, `ModelPickerDialog.tsx`, `OAuthLoginModal.tsx`, `ToolsetConfigDrawer.tsx`) are native React `createPortal` components with a shared `useModalBehavior` hook.
4. **Vitest + jsdom 26 Stability:** Radix `Select` / `Dialog` and `vaul` require `ResizeObserver`, `PointerEvent`, `hasPointerCapture`, and `scrollIntoView` shims in `jsdom`, risking flaky CI tests across `App.test.tsx` and `AuthModal.test.tsx`.
5. **Re-evaluation Trigger:** Only revisit adopting individual headless primitives (e.g., `@floating-ui/react-dom` or a standalone Radix primitive) via a dedicated RFC bead if the portal expands past 25+ interactive views or requires nested submenus/comboboxes/date-pickers.

### Shared Native Primitives to Introduce (Zero Deps, Built in Wave `.2` / Extended in `.3`–`.4`)

Create small, zero-dependency modules under `portal/src/components/ui/`:
- `Button.tsx` — variants (`primary` | `secondary` | `outline` | `ghost` | `destructive`), sizes (`xs` | `sm` | `md` | `icon`), `pending` prop rendering `<Spinner data-icon="inline-start" />` + `disabled` + `aria-busy`.
- `Spinner.tsx` — `Loader2` (`lucide-react`) with `animate-spin` + `data-icon="inline-start" | "inline-end"` spacing convention.
- `Badge.tsx` — variants (`default` | `secondary` | `outline` | `success` | `warning` | `destructive`) + optional live pulse dot (`pulse` prop — dot pulses, never the entire badge).
- `Card.tsx` — composable `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter` bound strictly to `--color-surface` / `--color-surface-raised` / `--color-border`.
- `Table.tsx` — semantic `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` with hairline rules (`border-border-subtle`) and `tabular-nums`.
- `LoadErrorNotice.tsx` — persistent `role="alert"` error card with Retry action (adapted from `hermes-agent` `LoadErrorNotice.tsx`).
- `OverlayShell.tsx` & `ConfirmDialog.tsx` — `createPortal(..., document.body)` + focus trap + return-focus to `document.activeElement` + `document.body.style.overflow = "hidden"` + Escape close + required `Title` (`aria-labelledby`) & `Description` (`aria-describedby`).

---

## 2. Reference Benchmark Synthesis

### Reference 1: shadcn/ui Documentation (`https://ui.shadcn.com/docs/components/*`)

| Rule / Pattern | Source URL | Audit Enforcement Standard |
| --- | --- | --- |
| **Dashboard Composition** | `https://ui.shadcn.com/docs/components/sidebar`, `.../card`, `.../table` | Dashboards compose `Sidebar` + `Card` KPIs + `Table` structured inventory — not ad-hoc stacked `<div>` boxes. |
| **Settings Composition** | `https://ui.shadcn.com/docs/components/tabs`, `.../card`, `.../sheet` | Settings compose `Tabs` (or navigable sectioned groups) + `Card` containers + labeled form controls inside a `Sheet` / `Drawer`. |
| **Semantic Tokens Only** | `https://ui.shadcn.com/docs/theming` | Use semantic theme utilities (`bg-canvas`, `bg-surface`, `bg-surface-active`, `border-border`, `text-ink`, `text-destructive`). Eliminate raw `bg-black/*`, `shadow-black/*`, arbitrary `border-[var(--warm-glow)]`, and ad-hoc `bg-midground/[0.07]` opacity hacks. |
| **Overlay Accessible Title** | `https://ui.shadcn.com/docs/components/dialog`, `.../sheet`, `.../drawer` | Every `Dialog` / `Sheet` / `Drawer` MUST render an accessible `Title` (`DialogTitle` / `SheetTitle`, visible or `sr-only`) wired via `aria-labelledby`, plus optional `Description` (`aria-describedby`), focus trap, return-focus, and scroll lock. |
| **Button Pending Composition** | `https://ui.shadcn.com/docs/components/button`, `.../spinner` | Pending buttons compose `<Spinner data-icon="inline-start" />` + `disabled` + `aria-busy="true"` rather than swapping text alone while leaving static icons active. |
| **Command Grouping** | `https://ui.shadcn.com/docs/components/command` | Every `CommandItem` MUST be nested inside a `CommandGroup` (`role="group"` with heading), alongside `CommandEmpty` and `CommandSeparator` hairlines, plus `role="combobox"` + `aria-activedescendant`. |
| **Select Grouping** | `https://ui.shadcn.com/docs/components/select` | `SelectItem` options MUST be organized in `SelectGroup` (`<optgroup>` for native `<select>`) with clear group labels rather than flat ungrouped lists. |
| **Badge / Table / Card Variants** | `https://ui.shadcn.com/docs/components/badge`, `.../table`, `.../card` | Standardize `Badge` (`default`, `secondary`, `destructive`, `outline` + semantic `success`/`warning`), `Card` (`CardHeader`/`CardTitle`/`CardDescription`/`CardAction`/`CardContent`/`CardFooter`), and `Table` (`TableHeader`/`TableRow`/`TableHead`/`TableBody`/`TableCell`). |

### Reference 2: Official `NousResearch/hermes-agent` Clone (`$env:TEMP/hermes-agent-ref`)

| Reference File | Key Reusable Patterns Cited in Audit |
| --- | --- |
| `web/src/components/ChatSessionList.tsx` | Active row `border-l-2 border-primary bg-primary/10`, header refresh `Button` with `animate-spin`, explicit initial `<Spinner />` loading state, inline error card with `Retry`, and `onPicked` callback closing mobile drawer on row selection. |
| `web/src/components/ChatSidebar.tsx` | `Card` header pairing runtime-first model selector with `Badge tone={STATE_TONE[state]}`, shared warning/error notice `Card` with Reconnect / Reload / Switch Model recovery actions. |
| `web/src/components/ConfirmDialog.tsx` & `DeleteConfirmDialog.tsx` | `createPortal(..., document.body)`, auto-focus `[data-confirm]`, restore `prevActive?.focus()` on unmount, body scroll lock, Escape handler, `aria-labelledby`/`aria-describedby`, destructive `AlertTriangle` header. |
| `web/src/components/ModelPickerDialog.tsx` | Two-stage provider -> model dialog mirroring `ui-tui/src/components/modelPicker.tsx`, `fuzzyRank` search with matched-character highlighting, manual refresh spinner, expensive-model confirmation handoff. |
| `web/src/components/LoadErrorNotice.tsx` | Persistent `role="alert"` error `Card` with `RotateCcw` Retry button — explicitly replaces transient 3s error toasts that vanish and leave users on empty screens. |
| `web/src/components/ShellNotices.tsx`, `MemoryPressureBanner.tsx`, `ProfileScopeBanner.tsx` | App-wide stacked notice bar above `<main>`: worst-first resource pressure escalation (`disk_critical` -> `mem_critical` -> `elevated`), session-scoped dismiss with auto-reset on recovery. |
| `web/src/components/ModelInfoCard.tsx` | Compact metadata card displaying context window, max output, and capability chips (`Tools`, `Vision`, `Reasoning`). |
| `web/src/components/PlatformsCard.tsx` | `Card` + `CardHeader` + `CardContent` list of subsystem rows with state icons (`Wifi`/`AlertTriangle`/`PowerOff`) and `Badge tone="success"` featuring a pulsing `1.5px` inner dot (instead of pulsing the entire badge). |
| `web/src/components/OAuthProvidersCard.tsx` | Connected/expired status badges, `CopyButton` with inline `"Copied"` state swap, CLI fallback row, and `ConfirmDialog` guarding destructive Disconnect/Sign Out. |
| `web/src/components/AuthWidget.tsx` | Compact `role="status"` identity indicator with truncated user identifier, provider subtitle, and accessible logout icon button (`min-h-[24px] min-w-[24px]`). |
| `web/src/components/OAuthLoginModal.tsx` | Explicit OAuth phase state machine (`starting` -> `awaiting_user` -> `submitting` -> `polling` -> `approved` -> `error`), live expiry countdown, and inline copy confirmation. |
| `web/src/components/ToolsetConfigDrawer.tsx` | Portal-mounted side drawer with per-action busy indicators and embedded live log tail. |
| `web/src/pages/LogsPage.tsx` | Responsive `role="toolbar"` with `FilterGroup` + `Segmented` controls (wrapping cleanly on mobile), `classifyLine` semantic row coloring, and Live auto-refresh toggle badge. |
| `ui-tui/src/theme.ts` | Contrast math (`contrastRatio`/`ensureContrast`), unified semantic status tokens (`statusGood`, `statusWarn`, `statusBad`, `statusCritical`, `shellDollar`). |
| `ui-tui/src/components/overlay.tsx` & `overlayPrimitives.tsx` | Canonical 9-zone `Overlay` + bordered `Dialog` (`title` + `hint`), shared `listRowStyle`/`chipRowProps` so every list surface agrees on selected-row contrast, `clampOverlayWidth`, and `useMenu` keyboard nav. |
| `ui-tui/src/components/appChrome.tsx` | Fixed-width duration & verb reservation (`MAX_DURATION_WIDTH`, `VERB_PAD_LEN`) preventing horizontal status-bar jitter during streaming updates. |
| `ui-tui/src/components/messageLine.tsx` | Consistent `[HH:MM]` fixed timestamp gutter, intrinsic `leadGap` visual grouping, collapsible long system blocks. |
| `ui-tui/src/components/pluginsHub.tsx` | Scope toggle (`user` vs `all`), compact `✓`/`✗` status glyph, bounded visible window + keyboard `OverlayHint`. |

### Reference 3: `terminal-dark` & Log-Viewer Conventions (`https://inspireca.design/design-skills/terminal-dark`)

- **Surface & Borders:** Near-black / deep sunken panels (`#000000` / `#021212`) separated by crisp `1px` hairlines (`--border-subtle` / `--border-default`) rather than heavy boxes or glowing shadows.
- **Typography:** Monospace (`JetBrains Mono`) labels and log lines with `tabular-nums` alignment; warm off-white foreground (`#f0e6d2`) avoids `#FFFFFF` bloom on dark surfaces.
- **Single Signal Color Discipline:** Reserve Hermes amber (`#ffb938`) sparingly for active focus/indicators; isolate log severity color to compact fixed-width level tags instead of painting rainbow full-width rows.
- **Canonical Per-Line Log Anatomy:**
  ```text
  [HH:MM:SS]  [TAG]  [SOURCE] │ Message payload...
  ```
  - **Timestamp:** Fixed-width muted `tabular-nums` (`text-terminal-foreground/40`).
  - **Level / Stream Tag:** Uniform 3-char fixed-width tag (`OUT`, `ERR`, `SYS`, `CMD`) — single signal color on `ERR` (`text-error`), muted on `SYS`, accent/cream on `CMD`.
  - **Source Label:** Subtle origin tag (`shell`, `daemon`, `plugin`, or run provider) separated from the payload by a dim vertical hairline (`border-r border-terminal-foreground/10` or `│`).

---

## 3. Component-by-Component Audit (All 11 Portal Components)

### Summary Priority Matrix

| # | Component | File | Wave Bead | Highest Priority | Test-Hook Risk |
| --- | --- | --- | :---: | :---: | :---: |
| 1 | **App Shell & Toasts** | `portal/src/App.tsx`, `index.css` | `.2` | **P0** | Low |
| 2 | **TopBar** | `portal/src/components/TopBar.tsx` | `.2` | **P1** | Medium |
| 3 | **ActivityRail** | `portal/src/components/ActivityRail.tsx` | `.2` | **P1** | Medium |
| 4 | **JobSidebar** | `portal/src/components/JobSidebar.tsx` | `.2` | **P0** | **High** |
| 5 | **ScratchpadPane** | `portal/src/components/ScratchpadPane.tsx` | `.3` | **P1** | Medium |
| 6 | **TerminalPane** | `portal/src/components/TerminalPane.tsx` | `.3` | **P0** | Medium |
| 7 | **TelemetryPane** | `portal/src/components/TelemetryPane.tsx` | `.3` | **P1** | Medium |
| 8 | **PluginsPane** | `portal/src/components/PluginsPane.tsx` | `.3` | **P0** | **High** |
| 9 | **SettingsDrawer** | `portal/src/components/SettingsDrawer.tsx` | `.4` | **P0** | **High** |
| 10 | **AuthModal** | `portal/src/components/AuthModal.tsx` | `.4` | **P0** | **High** |
| 11 | **CommandPalette** | `portal/src/components/CommandPalette.tsx` | `.4` | **P0** | Medium |

---

### 1. App Shell & Toasts (`portal/src/App.tsx`, `portal/src/index.css`) — Wave `.2`

- **Current State:**
  - Root container uses `h-screen w-screen overflow-hidden flex flex-col bg-canvas text-ink relative` (`App.tsx:68`).
  - Mobile sidebar backdrop uses raw `bg-black/70` (`App.tsx:78`).
  - Horizontal split handle (`role="separator"`, `h-2`, `App.tsx:99-133`) resizes `ScratchpadPane` / `TerminalPane` with default `270px` terminal height across all viewports.
  - Toast (`App.tsx:157-166`) renders a single `pointer-events-none` pill at `fixed bottom-4 right-4` with `truncate` and `2600ms` auto-dismiss (`store.tsx:206`), no severity differentiation, and no app-wide banner stack (`ShellNotices`).
- **Top Gaps:**
  1. **(P0) Mobile viewport clipping (`h-screen`):** On Pixel 7 Pro Android Chrome, `100vh` (`h-screen`) extends behind the dynamic address bar, clipping the `TerminalPane` command input bar.
  2. **(P0) Missing global notice/banner slot:** When `healthErr` is active or `stats.mem_used_pct >= 85%` / disk `>= 85%`, there is no persistent app-wide warning banner (only a 135px truncated pill in `TopBar`).
  3. **(P1) Toast truncation & missing error severity / dismiss:** Long errors (`Delete failed: HTTP 500: ...`) get truncated by `.truncate` and vanish in `2.6s` with no dismiss or `error` tone; missing `env(safe-area-inset-bottom)` padding on mobile.
  4. **(P1) Raw palette & split-handle ergonomics:** `bg-black/70` violates semantic-tokens-only rule; `h-2` (8px) split bar is hard to grab on touch screens, and `270px` default terminal height crowds `ScratchpadPane` on `<md` viewports.
  5. **(P2) Missing semantic `--color-accent-glow` / `--color-scrim` tokens in `index.css`:** Downstream components resort to `border-[var(--warm-glow)]`, `bg-black/70`, and `shadow-black/70`.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/theming` (semantic tokens only)
  - `hermes-agent-ref/web/src/components/ShellNotices.tsx` & `MemoryPressureBanner.tsx` (app-wide resource/connection banner stack)
  - `hermes-agent-ref/web/src/components/LoadErrorNotice.tsx` (persistent alert vs vanishing toast)
- **Concrete Styling & Structural Change:**
  - Change root shell (`App.tsx:68`) from `h-screen` to `h-dvh` (keeping `min-h-0` chain intact) and add `--color-scrim` / `--color-accent-border` in `index.css` `@theme inline`.
  - Replace mobile backdrop `bg-black/70` (`App.tsx:78`) with `bg-canvas/80 backdrop-blur-[1px]`.
  - Insert a compact `<ShellNotices />` bar directly below `<TopBar />` (above `<main>`): displays a dismissible `role="alert"` bar for Tailscale unreachable (`healthErr`, with Retry `syncAll()`) or RAM/Disk pressure (`>=85%` warning, `>=92%` critical) using semantic `border-warning/40 bg-warning/10 text-warning` and `border-error/40 bg-error/10 text-error`.
  - Expand split separator touch area via an invisible hit-padding pseudo-layer (`relative h-2.5 before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0`) and replace `bg-midground/10` with `bg-surface-active` / `border-accent/50`; default `terminalHeight` to `180px` when `window.innerWidth < 768`.
  - Upgrade toast container: `bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-4 sm:left-auto sm:right-4 max-w-md pointer-events-auto`, remove `.truncate` in favor of `line-clamp-2 break-words`, infer error tone when message starts with `* failed:` (`border-error/40 bg-surface-raised text-ink` + `bg-error` dot), and keep `role="status"` / `aria-live="polite"`.
- **Priority:** **P0** (`h-dvh` + `ShellNotices` offline/pressure banner), **P1** (toast wrapping/tone/safe-area + semantic backdrop + touch split handle), **P2** (`@theme` glow/scrim tokens).
- **Test-Hook Risk:** **Low.** `App.test.tsx:362` asserts `screen.findByText(/Delete failed: HTTP 500: sqlite busy/i)` — removing `.truncate` preserves full text. Keep `role="separator"` and `aria-label="Resize scratchpad and terminal panes"`.

---

### 2. TopBar (`portal/src/components/TopBar.tsx`) — Wave `.2`

- **Current State:**
  - `h-12` bar with mobile sidebar toggle, `LH` monogram + `LLM Harness`, Tailscale status pill (`max-w-[135px] sm:max-w-[230px]`), `xl:flex` live telemetry button (`RAM | Disk | Heap | Active`), `md:block` Daemon URL `<input type="url">`, Google OAuth pill, Command Palette button, Sync button (`RefreshCw`), and Settings button.
- **Top Gaps:**
  1. **(P1) Missing Button pending composition:** `Sync daemon state` and `Sign in with Google` provide no `<Spinner data-icon="inline-start" />` + `disabled` feedback during async sync/auth start (violates shadcn Button pending rule).
  2. **(P1) Dirty URL state is invisible:** Typing into `Daemon URL` isolates `draftUrl` (tested in `App.test.tsx:333`), but gives zero visual indicator that the draft is unsynced until Enter or Sync is clicked.
  3. **(P1) Mobile tap targets & header density:** Icon buttons (`p-1.5` = ~28px) fall below 36–40px mobile touch targets; two `rounded-full` status pills (`Tailscale` + `Antigravity`) look visually identical instead of separating passive status (`Badge`) from interactive trigger (`Button`).
  4. **(P2) Telemetry strip chrome & thresholds:** Uses raw text `|` dividers instead of `1px` vertical hairlines (`w-px h-3 bg-border-subtle`); RAM bar uses `bg-midground/10` / `bg-midground` without warning/error escalation at `>=80%` / `>=90%`, and lacks fixed-width numeric reservation (`appChrome.tsx` anti-jitter).
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/button`, `.../spinner`, `.../badge`
  - `hermes-agent-ref/web/src/components/AuthWidget.tsx` & `SidebarStatusStrip.tsx`
  - `hermes-agent-ref/ui-tui/src/components/appChrome.tsx` (fixed-width status-bar budget)
- **Concrete Styling & Structural Change:**
  - Replace ad-hoc action buttons with shared `Button` primitive (`size="sm"` / `size="icon"`, `min-h-8 min-w-8 sm:min-h-7 sm:min-w-7`), adding local `syncing` pending state (`<Spinner data-icon="inline-start" />` or spinning `RefreshCw` + `disabled`) on Sync and `authModalBusy` spinner on Google Sign-In.
  - Differentiate passive Tailscale `<Badge variant={connected ? "outline" : healthErr ? "destructive" : "secondary"} pulse={connected}>` from the interactive Google Auth `<Button variant="outline">` (use `rounded-md` on the button so pills = status badges only, rectangles = actions).
  - Highlight dirty `draftUrl !== baseUrl` on `Daemon URL` input with `border-warning/60` and show a subtle `Enter ↵` hint badge inside the input wrapper without altering `aria-label="Daemon URL"`.
  - Replace text `|` separators in the `xl:flex` telemetry strip with `<span className="h-3 w-px bg-border-subtle" aria-hidden="true" />`, style the RAM track with `bg-surface-hover`, and escalate bar fill (`memPct >= 90 ? "bg-error" : memPct >= 75 ? "bg-warning" : "bg-primary"`).
- **Priority:** **P1** (pending states, dirty URL cue, badge vs button hierarchy, mobile hit targets), **P2** (telemetry strip hairlines & RAM thresholds).
- **Test-Hook Risk:** **Medium.** Preserve exact hooks:
  - `screen.findByText("harness-phone · c0deconnoiseur@gmail.com")` (`App.test.tsx:327`)
  - `screen.getByLabelText("Daemon URL")` with isolated draft state (`App.test.tsx:331`)
  - `screen.findByRole("button", { name: /sign in with google antigravity/i })` (`AuthModal.test.tsx:161`)
  - `screen.getByRole("button", { name: "Open Daemon Settings" })` (`App.test.tsx:523`)

---

### 3. ActivityRail (`portal/src/components/ActivityRail.tsx`) — Wave `.2`

- **Current State:**
  - Permanent `w-12` left icon rail (`nav aria-label="Workspace navigation"`) with 5 workspace view buttons, divider, sidebar toggle (`aria-pressed`), and bottom Command Palette + Settings buttons.
- **Top Gaps:**
  1. **(P1) Token drift (`bg-midground/*`):** Uses `bg-midground/10`, `bg-midground/5`, `bg-midground/[0.07]` instead of semantic `bg-surface-active`, `bg-surface-hover`, `bg-surface-raised`.
  2. **(P1) Short/mobile viewport overflow & touch width:** Bottom utility icons (`Command`, `Settings`) duplicate `TopBar` and have no `overflow-y-auto`, clipping on landscape mobile phones (`~390px` height); `w-12` left rail + `left-12` drawer eats 13% width on 360px portrait phones.
  3. **(P2) Missing ambient status dot & keyboard tooltip:** No subtle status dot on Telemetry (when memory/disk pressure or `healthErr`) or Mission Control (when `stats.active_runs > 0`); native `title` attribute is invisible on keyboard focus.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/sidebar` (`SidebarMenuButton`, semantic active styling)
  - `hermes-agent-ref/web/src/components/SidebarStatusStrip.tsx` & `SidebarFooter.tsx`
- **Concrete Styling & Structural Change:**
  - Migrate all `bg-midground/*` classes (`ActivityRail.tsx:86-119`) to semantic tokens: active `bg-surface-active text-ink`, inactive `text-ink-secondary hover:text-ink hover:bg-surface-hover`, sidebar toggle active `bg-surface-raised text-ink`.
  - Add `overflow-y-auto` on the rail container and `hidden sm:flex` on the duplicated bottom `Command` + `Settings` group (both remain permanently accessible in `TopBar` on `<sm`), freeing vertical room on compact mobile viewports.
  - Add a subtle `1.5px` semantic indicator dot (`bg-accent` on `mission_control` when `stats.active_runs > 0`, `bg-error` on `telemetry` when `healthErr`) using `aria-hidden="true"`.
  - Keep `w-11 sm:w-12` with `w-9 h-9` (or `w-10 h-10` on touch) hit areas and ensure `App.tsx`'s mobile `JobSidebar` offset matches (`left-11 sm:left-12 md:left-auto`).
- **Priority:** **P1** (semantic token alignment, mobile overflow/dedup), **P2** (ambient status dots, focus-visible styling).
- **Test-Hook Risk:** **Medium.** Preserve exact `aria-label` names and `aria-current="page"`:
  - `screen.getByRole("button", { name: "Python Plugins Studio" })` (`App.test.tsx:461`)
  - `screen.getByRole("button", { name: "Pixel 7 Pro Telemetry & Health" })` (`App.test.tsx:501`)

---

### 4. JobSidebar (`portal/src/components/JobSidebar.tsx`) — Wave `.2`

- **Current State:**
  - `w-[264px]` `<aside aria-label="Job Queue Sidebar">` with SQLite count header, search input (`aria-label="Search runs"`), 4 status filter buttons (`All`, `Active`, `Done`, `Failed`), and scrollable run rows implemented as `<div role="button">` containing nested `<button>`s for Load-to-Composer and Delete.
- **Top Gaps:**
  1. **(P0) Nested interactive `<button>` inside `<div role="button">`:** `JobSidebar.tsx:163-224` violates WAI-ARIA/HTML validity (nested interactive controls break screen readers and keyboard Tab flow).
  2. **(P0) Missing loading & fetch-error states (`LoadErrorNotice`):** When daemon is unreachable (`healthErr`) or fetching runs fails, `JobSidebar` misleads the user with `"No runs recorded yet"` and offers no `Refresh` or `Retry` button (compare `hermes-agent` `ChatSessionList.tsx`).
  3. **(P1) Mobile drawer does not auto-close on selection:** Tapping a run row on `<md` leaves the overlay covering the Scratchpad/Terminal (compare `ChatSessionList.tsx` `onPicked?.()`).
  4. **(P1) Noisy whole-badge `animate-pulse` & semantic token drift:** Running status pill (`JobSidebar.tsx:148`) pulses the entire badge instead of a `1.5px` status dot; rows and badges use `bg-midground/10`, `bg-midground/[0.08]`, `bg-midground/[0.06]`, `bg-midground/5` instead of semantic surface tokens.
  5. **(P1) Delete button has no pending spinner:** Firing `deleteRun(run.id)` shows no disabled/spinner state while in-flight, allowing double-deletes.
  6. **(P2) Missing clear-search affordance & status filter counts:** No quick `X` clear button inside search input; filter pills lack subtle counts.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/sidebar` (`SidebarMenuItem` + `SidebarMenuAction`), `.../badge`
  - `hermes-agent-ref/web/src/components/ChatSessionList.tsx` (loading spinner, inline error + Retry, refresh icon, `onPicked` mobile close, `border-l-2` active row)
  - `hermes-agent-ref/web/src/components/LoadErrorNotice.tsx`
  - `hermes-agent-ref/ui-tui/src/components/overlayPrimitives.tsx` (`listRowStyle` unified selection chip)
- **Concrete Styling & Structural Change:**
  - **Fix nested button structure:** Render each run inside a `<ul>` -> `<li className="relative group">` containing a full-row primary `<button type="button" onClick={...}>` for selecting the run, and a sibling `<div className="absolute top-1.5 right-1.5 flex items-center gap-0.5">` holding the `Load run into composer` and `Delete run` `<button>`s (matching shadcn `SidebarMenuItem` + `SidebarMenuAction`).
  - Add a header `RefreshCw` icon button (`aria-label="Refresh runs"`) and render `<LoadErrorNotice what="run queue" detail={healthErr} onRetry={() => refreshRuns()} />` when `runs.length === 0 && healthErr`.
  - Auto-close mobile overlay on selection: `if (window.innerWidth < 768) setSidebarOpen(false)` inside row selection handler.
  - Migrate all `bg-midground/*` tokens to `bg-surface-active` (selected), `bg-surface-hover` (hover), `bg-surface-raised` (provider badge), and replace full-pill `animate-pulse` with `<Badge variant="warning" pulse>` (static pill + `1.5px` pulsing dot).
  - Track `deletingId` locally so the clicked `Delete run` button disables and swaps `<Trash2 />` for `<Spinner />` while awaiting `deleteRun(run.id)`.
- **Priority:** **P0** (fix nested interactive `<button>` inside `role="button"`, add `LoadErrorNotice` + refresh), **P1** (mobile auto-close, pending delete spinner, semantic tokens & calm dot pulse), **P2** (search clear button & filter counts).
- **Test-Hook Risk:** **HIGH — Read Carefully in Wave `.2`!**
  - `App.test.tsx:350, 354, 365`: `within(sidebar).getByRole("button", { name: "Done" })`, `{ name: "Failed" }`, `{ name: "All" }` use **EXACT** accessible-name strings. If counts are rendered inside filter buttons, set explicit `aria-label={f.label}` and `aria-hidden="true"` on the count span so the accessible name stays `"Done"`, `"Failed"`, `"All"`.
  - `App.test.tsx:359-363`: Clicks `Delete run` and **immediately** expects `DELETE /api/runs/run-fail` + toast `Delete failed: HTTP 500: sqlite busy`. **Do NOT gate `JobSidebar` row deletion behind a modal `ConfirmDialog`** without updating `App.test.tsx`; instead use pending spinner + error surfacing (reserve `ConfirmDialog` for destructive `PluginsPane` delete and `SettingsDrawer` sign-out where tests do not assume 1-click).
  - Preserve `aria-label="Job Queue Sidebar"`, `aria-label="Search runs"`, and `aria-label="Delete run"`.

---

### 5. ScratchpadPane (`portal/src/components/ScratchpadPane.tsx`) — Wave `.3`

- **Current State:**
  - `h-9` header (`LLM Scratchpad`, `selectedRunId`, `streaming` badge, `Stop`, `Copy`, status pill), raised composer card (`textarea`, native `<select aria-label="Provider">`, `<input list="scratchpad-model-options">`, `Run` button), and scrollable output area with error alert, waiting placeholder, empty suggestion pills, and `.md-prose` output card.
- **Top Gaps:**
  1. **(P1) Flat `<select>` violates `SelectGroup` rule:** All 6 providers (`antigravity`, `echo`, `anthropic`, `openai`, `gemini`, `shell`) are ungrouped; native select lacks a crisp `ChevronDown` affordance matching the rest of the UI.
  2. **(P1) Pending button & copy feedback gaps:** `Run` lacks `<Spinner data-icon="inline-start" />` + `disabled` during submission (`POST /api/runs`); `Copy` button gives only a toast with no inline `Copy` -> `Check` confirmation (`hermes-agent` `OAuthProvidersCard.tsx` `CopyButton`).
  3. **(P1) Error alert lacks recovery action (`LoadErrorNotice` pattern):** When a run fails (e.g., `"missing key"`), the `role="alert"` box provides no `"Edit in Composer"` or `"Open Settings"` recovery button (`hermes-agent` `ChatSidebar.tsx` credential warning pattern).
  4. **(P1) Output Card lacks structured `Card` slots & metadata density:** Prompt header and `.md-prose` live in a bare `<div>` without `CardHeader`/`CardAction` (e.g., quick "Rerun" / "Copy Raw" action) or clear token/provider badge separation.
  5. **(P2) Mobile `<datalist>` UX & touch target sizing:** `<datalist>` suggestions render poorly on Android Chrome; `Run` button (`h-7` = 28px) is slightly tight on phones (upgrade to `h-9 sm:h-7`), and composer toolbar wrapping can leave awkward gaps at 360px.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/select` (`SelectGroup`), `.../button`, `.../spinner`, `.../card`
  - `hermes-agent-ref/web/src/components/ChatSidebar.tsx` (credential warning -> `Add key` / `Switch model`), `LoadErrorNotice.tsx`, `ModelInfoCard.tsx`, `OAuthProvidersCard.tsx` (`CopyButton`)
  - `hermes-agent-ref/ui-tui/src/components/messageLine.tsx` (clean header/body separation)
- **Concrete Styling & Structural Change:**
  - Group `<select aria-label="Provider">` options into semantic `<optgroup label="Cloud & OAuth">` (`antigravity`, `anthropic`, `openai`, `gemini`) and `<optgroup label="Local & Shell">` (`echo`, `shell`), wrapped in a relative container with `appearance-none pr-7` + `ChevronDown` (`pointer-events-none`).
  - Wrap composer `Run` in `<Button variant="primary" pending={submitting}>` (`h-9 sm:h-7 px-3.5`) with `<Spinner data-icon="inline-start" />` while `launchRun` is in-flight, and add a 1.5s `Check` icon swap on `Copy` (`Copy` -> `Copied`).
  - Upgrade the failed-run `role="alert"` block using `LoadErrorNotice` layout with action buttons: `"Reload into Composer"` (populates prompt/provider/model) and, when `errorMessage` matches `/key|auth|sign.?in|401/i`, `"Open Settings"` (`setSettingsOpen(true)`).
  - Refactor the output container to `<Card>` with `<CardHeader>` (prompt preview + `<Badge variant="secondary">{provider}</Badge>` + model mono label) and `<CardContent>` (`.md-prose`).
- **Priority:** **P1** (`<optgroup>` Select grouping, pending `Run`/copied feedback, error recovery actions, `Card` anatomy), **P2** (mobile touch sizing & model suggestion polish).
- **Test-Hook Risk:** **Medium.** Preserve:
  - `screen.getByLabelText("Prompt input")`, `screen.getByRole("button", { name: "Run prompt" })` (`App.test.tsx:387-389`)
  - `screen.getByLabelText("LLM Scratchpad")` (`App.test.tsx:419`)
  - `within(scratchpad).findByRole("heading", { name: "Live Stream" })` (`App.test.tsx:421`)
  - `within(scratchpad).findByText("done · 42ms")` (`App.test.tsx:603`) — keep exact `${wsStatus} · ${dur}` string inside status badge!

---

### 6. TerminalPane (`portal/src/components/TerminalPane.tsx`) — Wave `.3`

- **Current State:**
  - `h-9` header (`Termux Console`, WS badge, `hidden md:flex` stream filter group `all`/`stdout`/`stderr`/`system`, `Ctrl+C`, `Copy`, `Clear`), `#000000` viewport rendering `[tsLabel] [line.text]`, floating `Jump to bottom` button, and bottom `u0_a329@pixel7pro:~$` command input + `Exec` button.
- **Top Gaps:**
  1. **(P0) Missing canonical log-viewer per-line anatomy (`terminal-dark` standard):** Lines render ONLY `[tsLabel]` + `[line.text]`. There is **no fixed-width level/stream tag** (`OUT`/`ERR`/`SYS`/`CMD`), **no source label** (`shell`/`daemon`/`plugin`), and **no hairline column divider** (`│` / `border-r`). In `all` view, `stdout` vs `system` vs `command` are barely distinguishable, and `stderr` tints the entire message red instead of isolating the signal color to a crisp fixed-width tag + subtle row wash.
  2. **(P0) Stream filters completely hidden on mobile (`hidden md:flex`, `TerminalPane.tsx:172`):** On Pixel 7 Pro / `<768px`, operators have **zero access** to `all` / `stdout` / `stderr` / `system` filters!
  3. **(P1) Mobile shell prompt steals 20 columns (`u0_a329@pixel7pro:~$`):** On 360–412px phone widths, the fixed prefix leaves less than half the bar for typing commands.
  4. **(P1) Missing search/filter within logs, line-wrap toggle, and `Exec` pending / `Copy` check feedback:** Long outputs have no quick substring filter; `break-all` splits words mid-character (prefer `break-words` with optional nowrap horizontal scroll); `Copy` lacks `"Copied"` icon confirmation.
  5. **(P2) Header chrome density & hairline consistency:** WS status badge hidden on `<sm` (`hidden sm:inline-flex`), leaving phones blind to `streaming`/`error` state in `terminal_only` view.
- **Reference URL / File:**
  - `https://inspireca.design/design-skills/terminal-dark` (near-black panel, JetBrains Mono, `1px` hairlines, single signal color)
  - `hermes-agent-ref/web/src/pages/LogsPage.tsx` (responsive `role="toolbar"` with `FilterGroup` + `Segmented` controls, semantic line classification)
  - `hermes-agent-ref/ui-tui/src/components/messageLine.tsx` (fixed timestamp gutter) & `theme.ts` (`shellDollar`)
- **Concrete Styling & Structural Change:**
  - **Implement canonical per-line log anatomy** (`TerminalPane.tsx:266-288`):
    ```text
    05:10:02  OUT  shell │ Linux pixel7pro 6.1.75
    05:10:03  ERR  shell │ warn: minor notice
    05:10:01  SYS  daemon│ starting bash
    ```
    - Timestamp: `w-[4.5rem] shrink-0 text-terminal-foreground/40 tabular-nums select-none`
    - Level/Stream tag (fixed 3-char width, single signal color): `OUT` (`text-terminal-foreground/65 bg-terminal-foreground/[0.06]`), `ERR` (`text-error bg-error/15 border border-error/30`), `SYS` (`text-terminal-foreground/50 bg-terminal-foreground/[0.04]`), `CMD` (`text-accent bg-accent/10 border border-accent/25`)
    - Source label: `hidden sm:inline-block w-14 truncate text-terminal-foreground/45 border-r border-terminal-foreground/10 pr-2 select-none` (derived from `selectedRun?.provider || selectedRun?.mode || "shell"`, or `"daemon"` for `system` lines)
    - Message payload: keep `line.text` as an isolated `<span>` (`whitespace-pre-wrap break-words text-terminal-foreground/90`, with subtle `bg-error/[0.06]` row wash on `stderr` so multi-line errors stay legible without eye fatigue).
  - **Expose stream filters on mobile:** Move or wrap `STREAM_FILTERS` into a responsive `flex` row (inline on `md+`, compact horizontal scrollable strip directly below the terminal header on `<md` with `border-b border-border-subtle bg-surface/80`), removing `hidden md:flex`.
  - **Shorten mobile prompt prefix:** Render `<span className="hidden sm:inline">u0_a329@pixel7pro:~</span><span className="text-accent">$</span>` in the command bar (`TerminalPane.tsx:303`), and upgrade `Exec` to `Button` with `min-h-8 sm:min-h-0` and pending `<Spinner data-icon="inline-start" />` during `launchShell`.
  - Show a compact pulsing dot for WS status on `<sm` so `terminal_only` mobile users see live/error state.
- **Priority:** **P0** (canonical `[TS] [TAG] [SOURCE] │ MSG` log-viewer row anatomy + unhide stream filters on `<md`), **P1** (compact mobile shell prompt, `break-words`, `Exec` pending + `Copy` check state), **P2** (inline log text search / wrap toggle).
- **Test-Hook Risk:** **Medium.** Preserve:
  - `screen.getByLabelText("Termux Console")`, `within(terminal).getByLabelText("Termux shell command")` (`App.test.tsx:425-426`)
  - `within(terminal).getByRole("button", { name: /^stderr/i })`, `{ name: /^all/i }` (`App.test.tsx:450, 455`) — NOTE: if rendering stream filters in a single responsive container (not duplicated DOM nodes for mobile + desktop), `getByRole` will remain unique! Never duplicate the filter buttons in two DOM branches.
  - Exact text nodes for `line.text` (`"Linux pixel7pro 6.1.75"`, `"warn: minor notice"`, `"starting bash"` in `App.test.tsx:446-456`) — keep `line.text` inside its own `<span>` separate from the new `[TAG]` and `[SOURCE]` spans!

---

### 7. TelemetryPane (`portal/src/components/TelemetryPane.tsx`) — Wave `.3`

- **Current State:**
  - Header (`Pixel 7 Pro · Termux + Go tsnet`, Refresh button), 4 KPI cards (`Memory (12GB LPDDR5)`, `Storage & SQLite`, `Go tsnet Runtime`, `System & Uptime`) with 16-segment `SegmentedBar`, and 4 `One-Click Phone Diagnostics` buttons.
- **Top Gaps:**
  1. **(P1) Missing `Table` half of shadcn Dashboard (`Sidebar + Card + Table`) composition:** No structured host/subsystem inventory table showing service health, Tailscale identity, kernel/arch, SQLite DB metrics, Python runtime, and Antigravity OAuth status in one scannable grid.
  2. **(P1) Missing pressure thresholds & `LoadErrorNotice`:** `SegmentedBar` stays calm cream/emerald even at 95% RAM/Disk; `/api/system` errors are silently swallowed (`store.tsx:222`) with no persistent error alert; Refresh button lacks pending `<Spinner />` + `disabled`.
  3. **(P1) Hardcoded `"12GB LPDDR5"` label & missing progressbar ARIA:** `TelemetryPane.tsx:125` hardcodes device RAM hardware spec instead of deriving from `stats.mem_total_mb` (`System Memory`); `SegmentedBar` is `aria-hidden="true"` instead of exposing `role="progressbar"` + `aria-valuenow`.
  4. **(P2) Card slot structure & diagnostic affordances:** Metric cards are bare `<div>`s rather than `Card`/`CardHeader`/`CardContent`/`CardFooter`; diagnostic cards lack command badge styling (`bg-sunken border border-border-subtle px-1.5 py-0.5 rounded-sm`).
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/card`, `.../table`, `.../badge`, `.../button`
  - `hermes-agent-ref/web/src/components/PlatformsCard.tsx` (subsystem status rows + pulsing `Badge`), `MemoryPressureBanner.tsx` (threshold bands), `LoadErrorNotice.tsx`, `web/src/pages/SystemPage.tsx`
- **Concrete Styling & Structural Change:**
  - Refactor the 4 KPI cards to `<Card>` (`CardHeader` with `CardTitle` + icon, `CardContent` with KPI value + accessible `<SegmentedBar role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100} />`, `CardFooter` with `tabular-nums` detail).
  - Escalate `SegmentedBar` fill color at `>=75%` (`bg-warning`) and `>=90%` (`bg-error`) on Memory and Storage cards, and rename `"Memory (12GB LPDDR5)"` -> `"System Memory"` (keep total MB in footer).
  - Add a **Host & Subsystems `<Card>` + `<Table>`** section between the 4 KPI cards and Diagnostics, listing `Tailscale Daemon` (`health.service` / `health.user`), `Kernel & Arch` (`os/arch · kernel`), `SQLite Store` (`db_size_kb KB · run_count runs`), `Python Plugins` (`python_version · count`), and `Google Antigravity` (`version · signed_in`) with semantic `<Badge>` status pills (matching `PlatformsCard.tsx`).
  - Wire `refreshing` pending state (`<Spinner data-icon="inline-start" />` + `disabled`) on the Refresh button and display `<LoadErrorNotice>` when `healthErr` is present.
- **Priority:** **P1** (add `Card + Table` subsystem inventory, threshold coloring, progressbar ARIA, Refresh pending + error notice), **P2** (diagnostic code pill polish).
- **Test-Hook Risk:** **Medium.** Preserve:
  - `screen.findByText(/Pixel 7 Pro · Termux \+ Go tsnet/i)` (`App.test.tsx:504`)
  - `screen.getByText("40.0%")` (`App.test.tsx:506`)
  - `screen.getByText("18.5 MB")` (`App.test.tsx:507`)
  - `screen.getByRole("button", { name: /System & Kernel Summary/i })` (`App.test.tsx:510`)

---

### 8. PluginsPane (`portal/src/components/PluginsPane.tsx`) — Wave `.3`

- **Current State:**
  - `flex-col md:flex-row` studio: left `md:w-80` catalog (header, Refresh, `+ New`, Python runtime status strip, `divide-y` plugin list) + right workspace with 2-button mode switcher (`Run Plugin` / `Edit Python & Manifest`), `Run` form card, and `Edit` manifest+code card (`Save Plugin to Phone`, `Delete Plugin`).
- **Top Gaps:**
  1. **(P0) Destructive `Delete Plugin` has ZERO confirmation dialog:** Clicking `Delete Plugin` (`PluginsPane.tsx:786`) immediately deletes the plugin files from Pixel 7 Pro (`DELETE /api/plugins/:name`) with no `ConfirmDialog`!
  2. **(P0) Pending buttons violate shadcn `Spinner + data-icon + disabled` composition:** `Run on Pixel 7 Pro` (`runningPlugin ? "Launching..."`) and `Save Plugin to Phone` (`edBusy ? "Saving..."`) keep static `<Play>` / `<Save>` icons while busy (`PluginsPane.tsx:621, 821`) and omit `aria-busy`.
  3. **(P0) Raw CSS var arbitrary classes (`border-[var(--warm-glow)]`, `focus:ring-[var(--warm-glow)]`):** Used 10+ times across `PluginsPane.tsx` instead of semantic Tailwind v4 tokens (`border-accent/40`, `focus:ring-accent/35`).
  4. **(P1) Mode switcher lacks proper active/pressed state ARIA & catalog lacks search + active rail:** `Run Plugin` / `Edit Python & Manifest` buttons omit `aria-pressed` (note test-hook constraint below before changing to `role="tab"`!); selected catalog row lacks the unified `border-l-2 border-l-accent` active rail shared by `JobSidebar` and `ChatSessionList.tsx`; catalog has no search/category filter.
  5. **(P1) Mobile catalog `max-h-64` crowds editor & no `LoadErrorNotice`:** On `<md` phones, the fixed `max-h-64` catalog eats ~35% of the viewport above the Python code editor; when `python_installed === false` or plugin load fails, there is no structured `LoadErrorNotice` + Retry.
  6. **(P2) Form & Card structure:** Both Run and Edit views should use composable `Card` (`CardHeader`/`CardContent`/`CardFooter`) and `Badge` variants (`outline`/`secondary`/`destructive` for `required` arg tag).
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/tabs`, `.../button`, `.../spinner`, `.../card`, `.../badge`
  - `hermes-agent-ref/web/src/components/DeleteConfirmDialog.tsx` & `ConfirmDialog.tsx`
  - `hermes-agent-ref/web/src/components/LoadErrorNotice.tsx`
  - `hermes-agent-ref/ui-tui/src/components/pluginsHub.tsx` (scope filter + status glyphs)
- **Concrete Styling & Structural Change:**
  - Gate `Delete Plugin` behind `<ConfirmDialog destructive title="Delete plugin?" description={...} confirmLabel="Delete Plugin" loading={edBusy} />` (zero test regressions — no existing test triggers plugin deletion).
  - Replace `Run on Pixel 7 Pro`, `Save Plugin to Phone`, and `Delete Plugin` buttons with `<Button pending={...}>` rendering `<Spinner data-icon="inline-start" />` + `disabled` + `aria-busy`.
  - Replace every `border-[var(--warm-glow)]` / `focus:ring-[var(--warm-glow)]` with semantic `border-accent/40` / `focus:ring-accent/35`.
  - Add `aria-pressed={activeTab === "run"}` / `aria-pressed={activeTab === "code" || creatingNew}` on the mode switcher (preserving `role="button"` — see Test-Hook Risk below!) and wrap the switcher in `role="group" aria-label="Plugin studio mode"`.
  - Add `border-l-2 border-l-accent bg-surface-active` to selected catalog items, add a compact filter input above the catalog list, and make the mobile catalog collapsible (`<details>` or toggle bar showing active plugin on `<md`) so the Python code editor gets full viewport height on Pixel 7 Pro.
- **Priority:** **P0** (`ConfirmDialog` on delete, Button pending `<Spinner data-icon>`, eliminate arbitrary CSS var classes), **P1** (switcher ARIA, catalog active rail + filter, mobile collapsible catalog, `LoadErrorNotice`), **P2** (`Card`/`Badge` slot polish).
- **Test-Hook Risk:** **HIGH — Read Carefully in Wave `.3`!**
  - `App.test.tsx:467-468, 482`: Queries `screen.getByRole("button", { name: /Edit Python & Manifest/i })` and `screen.getByRole("button", { name: /Run Plugin/i })`. **Do NOT put `role="tab"` on those two buttons** unless `App.test.tsx` is explicitly updated in the same PR — `role="tab"` overrides implicit `button` role and WILL break `getByRole("button")`. Use `role="group"` + `aria-pressed` (segmented toggle pattern, matching `hermes-agent` `Segmented` in `LogsPage.tsx`) to keep 100% test compatibility while fixing accessibility!
  - Preserve `findByLabelText(/Target URL/i)`, `getByLabelText(/Max Chars/i)`, `getByRole("button", { name: /Save Plugin to Phone/i })`, `getByRole("button", { name: /Run on Pixel 7 Pro/i })`, and `findByRole("alert")` text `'"Target URL" is required.'`.

---

### 9. SettingsDrawer (`portal/src/components/SettingsDrawer.tsx`) — Wave `.4`

- **Current State:**
  - Slide-over overlay (`fixed inset-0 z-50 bg-canvas/80 backdrop-blur-xs flex justify-end`) with `role="dialog" aria-modal="true" aria-label="Settings"`. Single 550-line scroll body containing Daemon URL card, Google Antigravity OAuth card, Default LLM Provider radiogroup, Default Model, System Prompt, OpenAI Base URL, and 3 API Key password inputs with reveal toggles, plus footer (`statusMsg` + `Save to Phone`).
- **Top Gaps:**
  1. **(P0) Missing Sheet/Dialog Accessibility Primitives:** No `createPortal(..., document.body)`, no focus trap, no initial focus, no return-focus to trigger button on close, no body scroll lock, and no `SheetTitle` / `SheetDescription` wired via `aria-labelledby` / `aria-describedby` (violates shadcn `Sheet`/`Dialog` rules & `hermes-agent` `ConfirmDialog.tsx`).
  2. **(P0) Destructive `Sign Out` lacks confirmation & pending buttons lack `<Spinner data-icon>`:** Clicking `Sign Out` (`SettingsDrawer.tsx:277`) immediately logs out Google Antigravity without a `ConfirmDialog` (`hermes-agent` `OAuthProvidersCard.tsx`); `Save to Phone` (`saving ? "Saving..."`) and `Sign Out` (`authBusy ? "Signing out..."`) lack `<Spinner data-icon="inline-start" />` + `aria-busy`.
  3. **(P1) Flat 550-line scroll violates shadcn Settings (`Tabs + Card + forms`) composition:** Connection, OAuth, Model Defaults, and API Keys are stacked linearly; separating them into structured `Card` sections with a lightweight segmented tab bar (`General & Models` | `API Keys & Auth`) reduces scroll fatigue on Pixel 7 Pro while keeping `Default Model` visible on the initial tab!
  4. **(P1) Token violations & truncated error feedback:** Uses `shadow-black/60` and 11× `border-[var(--warm-glow)]` / `focus:ring-[var(--warm-glow)]`; footer `statusMsg` applies `.truncate` (`SettingsDrawer.tsx:531`), clipping `Save failed: ...` errors on mobile instead of rendering a wrapping `role="alert"` banner.
  5. **(P2) No unsaved-changes dirty indicator:** Editing fields and pressing Escape/backdrop silently drops unsaved changes with no visual cue.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/sheet`, `.../tabs`, `.../card`, `.../button`, `.../spinner`, `.../badge`
  - `hermes-agent-ref/web/src/components/ToolsetConfigDrawer.tsx` (portal drawer), `OAuthProvidersCard.tsx` (`ConfirmDialog` on disconnect), `ConfirmDialog.tsx` (focus & scroll lock), `web/src/pages/ConfigPage.tsx`
- **Concrete Styling & Structural Change:**
  - Mount via `OverlayShell` (`createPortal`, focus trap, return-focus, body scroll lock, `h-dvh`).
  - Wire accessible `SheetTitle` + `SheetDescription`: keep `aria-label="Settings"` (or set `<h2 id="settings-sheet-title">Settings</h2>` with subtitle `<p id="settings-sheet-desc">Pixel 7 Pro Daemon, OAuth &amp; API Keys</p>` wired via `aria-labelledby="settings-sheet-title" aria-describedby="settings-sheet-desc"` — see Test-Hook Risk below!).
  - Organize body into **2 clean Tabs** (`role="tablist"`):
    - **Tab 1 (default): `Defaults & Daemon`** — `Card` for Tailscale Daemon URL + `Card` for Default Provider, Default Model, System Prompt, OpenAI Base URL (ensures `Default Model` is immediately rendered on open!).
    - **Tab 2: `Auth & API Keys`** — `Card` for Google Antigravity OAuth (with `<ConfirmDialog destructive>` guarding `Sign Out`) + `Card` for Anthropic / OpenAI / Gemini keys using shared `<Badge>` for `configured` / `unset`.
  - Replace all `border-[var(--warm-glow)]`, `focus:ring-[var(--warm-glow)]`, and `shadow-black/60` with semantic `border-accent/40`, `focus:ring-accent/35`, and `shadow-2xl`.
  - Upgrade `Save to Phone` and `Sign Out` to `<Button pending={...}>` (`<Spinner data-icon="inline-start" />` + `disabled` + `aria-busy`), move `isSaveError` into a wrapping `role="alert"` bar above the footer, and show a subtle `"Unsaved changes"` `<Badge variant="warning">` in the footer when form state differs from `settings`.
- **Priority:** **P0** (Sheet portal/focus-trap/Title a11y, `ConfirmDialog` on Sign Out, pending `<Spinner data-icon>`), **P1** (`Tabs + Card` Settings composition, semantic tokens, non-truncated error alert), **P2** (dirty state badge, mobile footer stacking).
- **Test-Hook Risk:** **HIGH — Read Carefully in Wave `.4`!**
  - `App.test.tsx:526`: `screen.findByRole("dialog", { name: "Settings" })` requires the **EXACT** accessible name `"Settings"` (NOT `"Phone Daemon Settings"`!). Either make `<h2 id="settings-title">Settings</h2>` + subtitle `"Phone Daemon"`, OR keep `aria-label="Settings"`.
  - `App.test.tsx:529`: Immediately after opening `SettingsDrawer`, queries `within(settingsDialog).getByLabelText("Default Model")` WITHOUT clicking any tab! Therefore **Default Model MUST be on the initial active tab** (Tab 1: `Defaults & Daemon`), and `Save to Phone` MUST remain in the persistent sticky footer across all tabs.
  - Preserve `getByRole("button", { name: /Save to Phone/i })` and `getByRole("button", { name: "Close settings" })`.

---

### 10. AuthModal (`portal/src/components/AuthModal.tsx`) — Wave `.4`

- **Current State:**
  - Centered `max-w-md` modal (`role="dialog" aria-modal="true" aria-label="Google Antigravity Sign-In"`) supporting 3 states: Signed-in success, Auto Pixel 7 Pro loopback waiting state, and Remote Browser Code / Callback URL paste fallback with auto-submit.
- **Top Gaps:**
  1. **(P0) Missing Dialog Accessibility Primitives:** No `createPortal`, no focus trap, no return-focus on close, no body scroll lock, and `h2` (`Google Antigravity Sign-In`) + subtitle (`headerSubtitle`) are not bound via `aria-labelledby` / `aria-describedby` (shadcn `DialogTitle` / `DialogDescription` rule).
  2. **(P0) Missing Button pending `<Spinner data-icon>` composition:** `Verify` (`submitting ? "Verifying..."`), `Switch to Remote Browser Code Flow` (`authModalBusy`), and `Re-open on Phone` omit `<Spinner data-icon="inline-start" />` + `aria-busy`.
  3. **(P1) Mobile paste input ergonomics & missing copy confirmation:** Code/callback `<input>` lacks `autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url"` (Android Gboard auto-capitalizes/corrupts OAuth codes!), and `Copy URL` lacks inline `Check` confirmation (`OAuthLoginModal.tsx` `copyStatus`).
  4. **(P1) Token drift & backdrop-vs-cancel clarity:** Uses `shadow-black/70` and `border-[var(--warm-glow)]` / `focus:ring-[var(--warm-glow)]`; backdrop click closes UI silently (`setAuthModalOpen(false)`) without cancelling phone OAuth (`cancelGoogleLogin()`), whereas footer `Cancel` cancels server-side — footer/header should make close vs cancel clear (keep existing behavior for tests, add subtle hint or `Hide` tooltip on `X`).
  5. **(P2) Elapsed polling indicator:** Unlike `hermes-agent` `OAuthLoginModal.tsx`, auto loopback state shows no elapsed wait time or timeout guidance if the phone screen is locked.
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/dialog`, `.../button`, `.../spinner`, `.../badge`
  - `hermes-agent-ref/web/src/components/OAuthLoginModal.tsx` (phase state machine, timer, inline copy confirmation)
  - `hermes-agent-ref/web/src/components/ConfirmDialog.tsx` (`createPortal`, focus restore, scroll lock)
- **Concrete Styling & Structural Change:**
  - Wrap modal in `OverlayShell` (`createPortal`, focus trap, return-focus, body scroll lock) and wire `aria-labelledby="auth-modal-title"` -> `<h2 id="auth-modal-title">Google Antigravity Sign-In</h2>` and `aria-describedby="auth-modal-desc"` -> `<p id="auth-modal-desc">{headerSubtitle}</p>`.
  - Upgrade `Verify` and `Switch to Remote Browser Code Flow` buttons to `<Button pending={...}>` with `<Spinner data-icon="inline-start" />` + `aria-busy`.
  - Add `autoCapitalize="none" autoCorrect="off" spellCheck={false}` to the code/callback `<input>`, allow `flex-col sm:flex-row` stacking on `<xs` (`<380px`) if needed, and swap `Copy` -> `Check` (`Copied`) for 1.5s on `Copy URL`.
  - Replace `shadow-black/70` and `border-[var(--warm-glow)]` / `focus:ring-[var(--warm-glow)]` with semantic `shadow-2xl`, `border-accent/40`, and `focus:ring-accent/35`. *(Note: `GoogleMark` SVG retains Google's 4 official brand hex fills as a documented third-party brand-mark exception.)*
- **Priority:** **P0** (Dialog portal/focus-trap/`DialogTitle` a11y + pending `<Spinner data-icon>`), **P1** (mobile input attributes, semantic tokens, inline copy check), **P2** (polling elapsed timer & phone-unlock hint).
- **Test-Hook Risk:** **HIGH — Read Carefully in Wave `.4`!**
  - Keep named export `isAutoSubmittableAuthInput` untouched (`AuthModal.test.tsx:5, 16-41`).
  - Preserve exact accessible names & text assertions in `AuthModal.test.tsx`:
    - `dialog` name `"Google Antigravity Sign-In"` (`:167`)
    - `/Google Sign-In opened on your Pixel 7 Pro/i` (`:172`)
    - `/Waiting for phone sign-in · :43210/i` (`:174`)
    - Buttons: `/Paste Callback URL Fallback/i`, `/Switch to Remote Browser Code Flow/i`, `/Open Sign-In Here/i`, `/Copy URL/i`, `"Cancel"` (`:179, 224, 240, 241, 244`)
    - Placeholder: `/Paste code or http:\/\/localhost:\.\.\. callback URL/i` (`:182`)
    - Heading text: `/Paste Google authorization code/i` (`:238`)

---

### 11. CommandPalette (`portal/src/components/CommandPalette.tsx`) — Wave `.4`

- **Current State:**
  - `Ctrl+K` modal (`role="dialog" aria-modal="true" aria-label="Command Palette"`) with `Search` input (`aria-label="Search commands"`), `ESC` button, flat `role="listbox"` of 19 static `ACTIONS` (`role="option"`), and keyboard-hint footer.
- **Top Gaps:**
  1. **(P0) Violates `CommandItem` inside `CommandGroup` rule:** All 19 actions render in a single ungrouped flat list with repetitive tag pills (`View`, `Plugins`, `Shell`, `Provider`) instead of structured `CommandGroup` sections (`role="group"` + heading) separated by `1px` hairlines (`CommandSeparator`).
  2. **(P0) Missing Combobox / `aria-activedescendant`, `DialogTitle`, focus trap & `scrollIntoView`:** Search input lacks `role="combobox"`, `aria-expanded="true"`, `aria-controls`, and `aria-activedescendant`; arrowing past item ~7 scrolls off-screen because the active option never calls `scrollIntoView({ block: "nearest" })`; modal lacks `sr-only` `DialogTitle`, `createPortal`, focus trap, and return-focus.
  3. **(P1) Phone keyboard viewport clipping:** `pt-16 sm:pt-20` + `max-h-80` pushes results behind the Android soft keyboard on Pixel 7 Pro.
  4. **(P1) Static plugins & substring-only filtering:** Only hardcodes `plugin:sys-audit` instead of merging live `pluginsInfo.plugins` from `useApp()`; simple `.includes()` misses multi-token queries (compare `hermes-agent` `ModelPickerDialog.tsx` fuzzy ranking + matched-char highlighting).
  5. **(P2) Token & active-row alignment:** Uses `shadow-black/70` and full-box `border-border-bright` instead of the unified `border-l-2 border-l-accent bg-surface-active` selection treatment (`ui-tui/src/components/overlayPrimitives.tsx` `listRowStyle`).
- **Reference URL / File:**
  - `https://ui.shadcn.com/docs/components/command` (`CommandGroup`, `CommandItem`, `CommandEmpty`, `CommandSeparator`), `.../dialog` (`sr-only` `DialogTitle`)
  - `hermes-agent-ref/web/src/components/ModelPickerDialog.tsx` (fuzzy filter + match highlight)
  - `hermes-agent-ref/ui-tui/src/components/overlayPrimitives.tsx` (`listRowStyle`, `useMenu`)
- **Concrete Styling & Structural Change:**
  - Mount inside `OverlayShell` (`createPortal`, focus trap, return-focus, body scroll lock) with `<h2 id="cmd-palette-title" className="sr-only">Command Palette</h2>` wired via `aria-labelledby="cmd-palette-title"`.
  - Group matched actions into ordered `CommandGroup` blocks (`Views`, `Plugins`, `Diagnostics`, `Providers`, `System & Auth`), each rendered as `<div role="group" aria-labelledby={`cmd-group-${group}`}>` with `<div id={...} className="label-display px-2.5 pt-2 pb-1 text-[10px] text-ink-muted">{group}</div>` and `border-t border-border-subtle` dividers between groups. Keep a flat indexed array alongside the grouped view so `ArrowDown`/`ArrowUp` wrap seamlessly across groups.
  - Add `role="combobox"`, `aria-expanded="true"`, `aria-controls="command-palette-list"`, `aria-activedescendant={activeAction ? `cmd-opt-${activeAction.id}` : undefined}` on the search input, and `el.scrollIntoView?.({ block: "nearest" })` (optional-chained for `jsdom` safety!) when `activeIndex` changes.
  - Dynamically merge `pluginsInfo.plugins` into the `Plugins` group (deduplicated against `sys-audit` so `"sys-audit"` always resolves cleanly to `plugin:sys-audit`).
  - Adjust mobile positioning to `pt-4 sm:pt-20` with `max-h-[55dvh] sm:max-h-80`, replace `shadow-black/70` with `shadow-2xl`, and apply unified active row `border-l-2 border-l-accent bg-surface-active text-ink`.
- **Priority:** **P0** (`CommandGroup` grouping, `combobox` + `aria-activedescendant` + `scrollIntoView`, `DialogTitle` + portal/focus-trap), **P1** (mobile soft-keyboard viewport height, dynamic plugin commands + multi-token filter), **P2** (unified active-row chip & match highlight).
- **Test-Hook Risk:** **Medium.** Preserve:
  - `screen.findByRole("dialog", { name: "Command Palette" })` (`App.test.tsx:557`)
  - `within(paletteDialog).getByLabelText("Search commands")` (`App.test.tsx:560`)
  - Typing `"sys-audit"` + `{Enter}` MUST run `POST /api/plugins/sys-audit/run` and close the palette (`App.test.tsx:561-571`).
  - Guard `scrollIntoView` with `?.` because `jsdom` does not implement `Element.prototype.scrollIntoView` by default!

---

## 4. Wave Bead Execution Map (`.2` / `.3` / `.4`)

Every audit finding maps cleanly to one downstream wave bead with non-overlapping file ownership:

| Wave Bead | Owned Files | Scope & Key Deliverables | Dependencies / Guardrails |
| --- | --- | --- | --- |
| **`vb-2139.2`** *(Shell & Shared Native Primitives)* | `portal/src/index.css`<br>`portal/src/App.tsx`<br>`portal/src/components/TopBar.tsx`<br>`portal/src/components/ActivityRail.tsx`<br>`portal/src/components/JobSidebar.tsx`<br>`portal/src/components/ui/Button.tsx`<br>`portal/src/components/ui/Spinner.tsx`<br>`portal/src/components/ui/Badge.tsx`<br>`portal/src/components/ui/Card.tsx`<br>`portal/src/components/ui/Table.tsx`<br>`portal/src/components/ui/LoadErrorNotice.tsx`<br>`portal/src/components/ShellNotices.tsx` | **P0:** `h-dvh` root shell; `<ShellNotices />` offline + RAM/disk pressure bar; fix nested `<button>` inside `JobSidebar` `role="button"`; add `LoadErrorNotice` + Refresh in `JobSidebar`; build zero-dep `components/ui/` primitives.<br>**P1:** `TopBar` pending Spinners, dirty URL cue, Badge-vs-Button separation, mobile touch targets; `ActivityRail` semantic tokens + mobile dedup/overflow; `JobSidebar` mobile auto-close, pending delete spinner, calm pulsing dot; toast wrapping + error tone + safe-area inset.<br>**P2:** `@theme` scrim/glow tokens; telemetry strip hairlines + RAM thresholds; rail status dots. | **NO new npm deps.** Preserve exact `JobSidebar` filter button accessible names (`"All"`, `"Done"`, `"Failed"`) and 1-click delete flow for `App.test.tsx`. |
| **`vb-2139.3`** *(Data Panes)* | `portal/src/components/ScratchpadPane.tsx`<br>`portal/src/components/TerminalPane.tsx`<br>`portal/src/components/TelemetryPane.tsx`<br>`portal/src/components/PluginsPane.tsx` | **P0:** `TerminalPane` canonical `[HH:MM:SS] [TAG] [SOURCE] │ MSG` row anatomy + unhide stream filters on `<md`; `PluginsPane` `ConfirmDialog` before delete (or inline native confirm if `.4` hasn't merged `ConfirmDialog` yet — coordinate import from `ui/ConfirmDialog.tsx`), pending `<Spinner data-icon>` on Run/Save/Delete, purge arbitrary `border-[var(--warm-glow)]`.<br>**P1:** `ScratchpadPane` `<optgroup>` Select grouping, pending Run + Copy check, error recovery actions, `Card` output slots; `TerminalPane` compact mobile `$` prompt + `break-words` + pending `Exec`; `TelemetryPane` add `Card + Table` subsystem inventory, pressure thresholds, `role="progressbar"`, Refresh spinner + `LoadErrorNotice`; `PluginsPane` `aria-pressed` mode group, catalog active rail + search + collapsible mobile catalog.<br>**P2:** Model chips, log wrap toggle, diagnostic code badges. | **NO new npm deps.** Keep `PluginsPane` mode toggles as `<button aria-pressed>` (NOT `role="tab"`) so `App.test.tsx:467, 482` passes. Keep `TerminalPane` `line.text` in its own text node and stream filter buttons non-duplicated in DOM. |
| **`vb-2139.4`** *(Forms & Overlays)* | `portal/src/components/ui/OverlayShell.tsx`<br>`portal/src/components/ui/ConfirmDialog.tsx`<br>`portal/src/components/SettingsDrawer.tsx`<br>`portal/src/components/AuthModal.tsx`<br>`portal/src/components/CommandPalette.tsx` | **P0:** Native `OverlayShell` (`createPortal`, focus trap, return-focus, body scroll lock, Escape, `aria-labelledby`/`aria-describedby`) applied to all 3 overlays; `SettingsDrawer` `ConfirmDialog` on Sign Out + pending `<Spinner data-icon>`; `AuthModal` `DialogTitle`/`DialogDescription` + pending `<Spinner data-icon>`; `CommandPalette` `CommandGroup` sections + `role="combobox"` + `aria-activedescendant` + safe `scrollIntoView?.()` + `sr-only` `DialogTitle`.<br>**P1:** `SettingsDrawer` 2-tab (`Defaults & Daemon` default + `Auth & API Keys`) `Tabs + Card` layout, non-truncated error alert, semantic tokens; `AuthModal` mobile `autoCapitalize="none" autoCorrect="off" spellCheck={false}` + inline `Copy URL` check + semantic tokens; `CommandPalette` mobile `max-h-[55dvh]` soft-keyboard clearance + dynamic `pluginsInfo.plugins` merge.<br>**P2:** Unsaved-changes badge in Settings, polling timer in AuthModal, match highlight in CommandPalette. | **NO new npm deps.** Keep `SettingsDrawer` dialog name exact `"Settings"` and `Default Model` visible on initial tab (`App.test.tsx:526-529`). Keep `isAutoSubmittableAuthInput` export and all `AuthModal.test.tsx` strings intact. Optional-chain `scrollIntoView?.()` for `jsdom`. |

---

## 5. Cross-Cutting Verification Checklist for Downstream Waves

Before merging `.2`, `.3`, or `.4`, verify:
1. `portal/package.json` runtime dependencies unchanged (6 packages only) and `npm run build` gzipped output remains `<= 452 KB` (flat vs 448 KB baseline).
2. `npm run typecheck`, `npm run lint`, and `npm run test` pass with zero warnings (`App.test.tsx`, `AuthModal.test.tsx`, `api.test.ts`, `markdown.test.ts`).
3. Zero occurrences of `bg-black/`, `shadow-black/`, `border-[var(--warm-glow)]`, `focus:ring-[var(--warm-glow)]`, or `bg-midground/` in `portal/src/components/`.
4. Manual/responsive check at **390×844** (Pixel 7 Pro portrait) and **1440×900** (desktop): no clipped terminal prompt bar (`h-dvh`), stream filters reachable on mobile, all overlays trap focus and restore focus on Escape.
