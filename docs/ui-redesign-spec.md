# LLM Harness UI redesign · Night Log

**Build a dark operator’s logbook.** Give each run a line in a register. Carry its time, source and state into the open record. Leave the rest of the screen for the prompt and the stream. On a phone, put the next action at the bottom, where the operator’s thumb already rests.

The test for this identity is a failed shell command at 02:00. Can the operator recognize the right run, read the error, load the command for editing and deliberately run it again with one hand? The design should still work with color turned off and the web fonts unavailable.

This is the visual direction for `vb-877b.1`. It replaces the Hermes styling and ornamental motion in the [component audit](ui-component-audit.md) and [motion spec](ui-motion-spec.md). Keep their keyboard, reduced-motion and dependency constraints. No new npm packages, API fields or theme switcher.

## What reads as generic today

Source audit at `2e21537`. Paths below are relative to `portal/`. The problem is repetition across unrelated tasks. Even with all the words removed, a control, a status and a suggestion should have different silhouettes.

| Tell | Evidence | Cost to the operator |
| --- | --- | --- |
| Uniform dashboard cards | `src/components/TelemetryPane.tsx:279-290`, `src/components/TelemetryPane.tsx:338-345`, `src/components/TelemetryPane.tsx:390-397`, `src/components/TelemetryPane.tsx:446-453` give memory, storage, runtime and uptime the same rounded, bordered box in a 1/2/4-column grid. Diagnostics repeat that treatment at `src/components/TelemetryPane.tsx:569-582`. | On mobile four stacked summaries push subsystem failures down. An action resembles a reading. |
| Badges inside badges | `src/components/TopBar.tsx:114-128` encloses identity in a pill. `src/components/JobSidebar.tsx:417-432` pairs a boxed provider with a status capsule and dot. `src/components/ScratchpadPane.tsx:235-240`, `src/components/ScratchpadPane.tsx:274-276`, `src/components/ScratchpadPane.tsx:530-551` repeat capsules for live state, duration and suggestions with nested provider pills. | Static information looks tappable. The queue spends its narrowest columns on padding and borders. |
| Centered hero | `src/components/ScratchpadPane.tsx:515-558` centers “LLM Scratchpad Ready”, a provider pitch, suggestions and a shortcut below the composer. `src/components/JobSidebar.tsx:347-368` centers another icon and message. | The empty screen teaches a reading order that disappears after the first run. |
| Gradient-adjacent layers | `src/index.css:18-68` mixes cream `#FFE6CB` into teal `#041C1C` at 4/6/9/13%. Accent and warning share `#FFB938`. Noise overlays the canvas at `src/index.css:533-546` and `index.html:21-22`. The base fills are flat. Actual gradients occur in skeleton shimmer and reduced-motion stripes at `src/index.css:422-434`, `src/index.css:505-518`. | Small tonal steps, grain and tinted washes soften boundaries. Amber gives selection and caution the same voice. |
| Generic dark SaaS chrome | `src/index.css:90-112`, `src/index.css:198-202`, `src/index.css:548-553` and `index.html:15-18` combine uppercase tracked Oswald, Mona Sans and JetBrains Mono with 4–16px corners. `src/components/CommandPalette.tsx:436-446` and `src/components/AuthModal.tsx:244-255` both use blur, large rounding and deep shadows. | The same floating panel and display treatment introduce quick commands and consequential sign-in steps. |
| Ornament in the most useful view | `src/components/TerminalPane.tsx:326-340`, `src/components/TerminalPane.tsx:367-390` box every stream tag, fade timestamps to 40% and reserve a fixed gutter. `src/index.css:79-81` gives the terminal its own black canvas. | The time is harder to read than the tag. Nominal 40% `#F0E6D2` over black gives about 3.16:1 contrast. |

Preserve the good structure. The active/history split and the selected row’s left edge in `src/components/JobSidebar.tsx:122-138`, `src/components/JobSidebar.tsx:401-415`, the stream labels above and the keyboard-resizable split in `src/App.tsx:249-297` already describe this product.

## Three references and the decision

The linked products supply specific layout ideas. Colors, Google Fonts pairings, geometry and transitions below are proposed translations for this portal.

### 1 · Terminal logbook — selected

[The Logfile Navigator](https://docs.lnav.org/en/latest/ui.html) keeps content between status lines, locates the interactive prompt on the last line and identifies a current record with a highlighted cursor line. Borrow the stable reading position and the single selected line.

Use near-black graphite, warm gray ink and a single copper index mark. [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono) aligns times, short states and commands. [IBM Plex Sans](https://fonts.google.com/specimen/IBM+Plex+Sans) carries prompts, prose and controls. Square rows share 1px rules, controls turn at 2px, shadows stay off. Move the index immediately and append output in place. This keeps a long error readable at low brightness and leaves room for a bottom command line. Translate keyboard commands into labeled touch targets. A literal desktop terminal would spend too much width on source columns.

### 2 · Industrial instrument — sole fallback

The [Teenage Engineering TX–6](https://teenage.engineering/products/tx-6) assigns six channels to a small physical surface with configurable controls and adjustable indicator brightness. Borrow the fixed position of each function. Use a charcoal faceplate, pale gray legends and safety orange for the armed control. Pair [Barlow Semi Condensed](https://fonts.google.com/specimen/Barlow+Semi+Condensed) with [Roboto Mono](https://fonts.google.com/specimen/Roboto+Mono). Separate vertical channels with 1px seams, give 3px keys a hard 1px lower edge and use a single 80ms press with no bounce.

Stable keys help a thumb find Stop in the dark. Repeated channel strips would squeeze wrapped output, and tiny simulated knobs lose the hardware’s tactile cues. Revisit this direction only if operating several simultaneous runs becomes the main task. Do not ship it alongside Night Log.

### 3 · Public-service editorial — rejected

The [GOV.UK layout guide](https://design-system.service.gov.uk/styles/layout/) starts with one column and limits reading width on larger screens. Its [type scale](https://design-system.service.gov.uk/styles/type-scale/) uses a regular line-height rhythm and responsive sizing. Translate that into a narrow, left-aligned article, a smaller reference column on desktop and full-width form actions on mobile. Use a dark navy page, ivory text and underlined sky-blue links. Pair [Public Sans](https://fonts.google.com/specimen/Public+Sans) for controls with [Source Serif 4](https://fonts.google.com/specimen/Source+Serif+4) for answers. Square sections, 2px chapter rules, no shadow and immediate page changes.

This would make long answers and one-handed settings forms comfortable at night. Generous heading intervals put fewer events above the keyboard. Prose hierarchy gives little help matching a timestamp to a failed run.

## The selected record

Use the same reading order in the queue, Scratchpad header and Terminal. Reserve a **3px copper rule on the leading edge** for the selected record. It spans both lines in the queue and reappears beside the open record heading. The mark stays copper when the run fails. A separate word and symbol convey the outcome. Never draw the selection rule on every log event.

Example at phone width, showing successive views of one illustrative record. The lines denote shared boundaries. Text is selectable HTML.

```text
Runs                             1 failed
─────────────────────────────────────────
▌02:14:08  shell              × failed
▌          cat report.txt
 02:11:45  echo                ✓ done
           Test stream
─────────────────────────────────────────

▌02:14:08  shell              × failed
─────────────────────────────────────────
 02:14:08  CMD  cat report.txt
 02:14:08  ERR  cat: report.txt: No such
                file or directory
─────────────────────────────────────────
 $  Enter command                    Run
─────────────────────────────────────────
 Runs      Pad      Logs     Split   More
```

Use `Run.created_at` and `TerminalLine.ts` with the existing eight-character `shortTime` convention. Keep the raw timestamp available in detail. Use `--:--:--` when missing. Bind selection to `selectedRunId` even if two runs share a second. Use provider or mode for the source and show model and duration when known. Leave absent duration blank. While details load, show “Loading run” in the same slot. Never invent a time, progress percentage or successful result.

| State | Visible cue | Ink |
| --- | --- | --- |
| Queued / connecting | Open square and the actual word | Secondary |
| Running / streaming | Solid triangle and the actual word | Ink |
| Done | Check and “done” | Success |
| Cancelled | Slash and “cancelled” | Secondary |
| Failed | Cross and “failed”, then the error in the record | Error |
| Daemon unreachable | Warning triangle and “Offline” in the host line | Warning |

Keep host reachability, live socket state and saved run outcome separate. Use `wsStatus` for transport and `Run.status` for the saved record. A closed socket alone cannot establish failure. Unknown states keep their literal text in neutral ink.

## Visual system

### Opaque color tokens

Use these literal values in `src/index.css`. Contrast is calculated from sRGB relative luminance against `#29302D`, the lightest dark fill, except where noted. Values are rounded to two decimals.

| Tailwind theme token | Value | Role | Contrast |
| --- | --- | --- | ---: |
| `--color-canvas` | `#111413` | Continuous page, prose, logs, code and field interiors | — |
| `--color-surface` | `#191D1C` | Fixed bars, queue header, sheets | — |
| `--color-surface-hover` | `#222725` | Hover on interactive rows only | — |
| `--color-surface-active` | `#29302D` | Selected row or pressed control | — |
| `--color-ink` | `#E6E4DB` | Main text, stdout, labels | 10.60:1 |
| `--color-ink-secondary` | `#C0C3BE` | Supporting copy and controls | 7.58:1 |
| `--color-ink-muted` | `#A1A7A4` | Timestamps, placeholders, units | 5.52:1 |
| `--color-border` | `#333937` | Decorative dividers only | 1.15:1 |
| `--color-border-bright` | `#79837E` | Essential outlines, input edges, split handle | 3.45:1 |
| `--color-accent` | `#FF9D62` | Selection rule, focus, primary action, underlined links | 6.59:1 |
| `--color-accent-foreground` | `#111413` | Text on copper and selected text on copper | 9.05:1 on accent |
| `--color-warning` | `#F4D46B` | Degraded service or caution | 9.31:1 |
| `--color-error` | `#FF8686` | Failure, stderr tag and destructive verb | 5.79:1 |
| `--color-success` | `#87D7AF` | Completed result and confirmed connection | 7.95:1 |

Use at most one solid copper action per visible work area. In Split, give it to the focused pane and outline the other action. Default to the prompt. Use a labeled, error-outlined Stop while busy. Give links underlines and use canvas ink on filled semantic colors. Keep body text fully opaque through hover, selection and loading. The scrim behind a modal can use 72% canvas with no filter.

### Type and spacing

Replace the font request in `portal/index.html` with [Plex Sans and Mono, 400 and 600, swap](https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans:wght@400;600&display=swap). Remove Oswald, Mona Sans and JetBrains Mono from the request and stacks. Use the browser root size and rem units. The table shows CSS pixels at a 16px root.

| Role | Family and weight | Size / line height | Usage |
| --- | --- | --- | --- |
| Record title | Sans 600 | 20 / 26 | Selected prompt heading, dialog title, Markdown h1 |
| Section | Sans 600 | 16 / 22 | Pane names, h2, group headings |
| Reading | Sans 400 | 16 / 24 | Markdown and instructions, max 68ch |
| Entry | Sans 400 or Mono 400 for code | 16 / 24 | Inputs, selects, editors and command line |
| Action | Sans 600 | 14 / 20 | Buttons, active tabs, h3 |
| Log | Mono 400 | 14 / 20 | Terminal, code blocks, telemetry values |
| Metadata | Mono 400, 600 for state | 12 / 18 | Timestamps, sources, units, stream labels |
| Navigation | Sans 600 | 12 / 16 | Short visible phone labels |

Use sentence case, normal tracking and tabular digits. Reserve capitals for literal identifiers and short stream codes. Disable ligatures in commands and code. Preserve indentation and allow local scrolling of preformatted blocks. Remap syntax colors including comments in the imported highlight.js theme to the verified palette.

- Use a 4px spacing unit. Set icon gaps to 4px, related controls to 8px apart, mobile gutters to 12px, desktop gutters to 16px and section breaks to 24px. Give logs a continuous 20px baseline and no per-event border.
- Make interactive rows at least 48px high, two-line run entries at least 60px and individual touch targets at least 44 × 44 CSS px. Keep icons 18–20px inside that area. Let rows grow with text size.
- Use 0px radii for panes, sheets, bars, meters and rows, 2px for buttons and fields. Use one shared 1px boundary between regions, a 2px underline for active tabs and the 3px index for records. Reserve mark space even on unselected rows. Use no drop or inset shadows.

### Tailwind v4 handoff

Retain the existing [inline theme mapping](https://tailwindcss.com/docs/theme#referencing-other-variables) in `src/index.css:141-221`. Put each table value in its backing `:root` property once. The following excerpt shows the pattern to merge into the existing blocks.

```css
:root {
  color-scheme: dark;
  --background-base: #111413;
  --surface-canvas: var(--background-base);
  --surface-sunken: var(--surface-canvas);
  --surface-base: #191d1c;
  --surface-raised: var(--surface-base);
  --midground-base: #e6e4db;
  --text-primary: var(--midground-base);
  --brand-accent-base: #ff9d62;
  --semantic-warning: #f4d46b;
  --terminal-bg: var(--surface-canvas);
  --terminal-fg: var(--text-primary);
  --theme-font-sans: "IBM Plex Sans", system-ui, sans-serif;
  --theme-font-display: var(--theme-font-sans);
  --theme-font-mono: "IBM Plex Mono", ui-monospace, Consolas, monospace;
  --theme-base-size: 1rem;
  --theme-line-height: 1.5;
}
@theme inline {
  --spacing: 0.25rem;
  --color-canvas: var(--surface-canvas);
  --color-ink: var(--text-primary);
  --color-accent: var(--brand-accent-base);
  --color-input: var(--border-bright);
  --radius-sm: 2px;
  --radius-md: 2px;
  --radius-lg: 0px;
  --radius-xl: 0px;
  --text-log: 0.875rem;
  --text-log--line-height: 1.25rem;
  --text-meta: 0.75rem;
  --text-meta--line-height: 1.125rem;
}
```

Set `--border-subtle` equal to the decorative rule. Give fields `border-input` instead of the decorative `border-border`. Map `primary` and `ring` to accent, `primary-foreground` to canvas, `destructive` to error and `card` and `popover` to surface. Keep existing data aliases for input and output. Update the favicon colors and replace both selection styles with copper overlaid by canvas-colored text. Keep the existing font utilities and remove the uppercase transform from `.label-display`.

Theme changes alone cannot replace the hard-coded geometry in JSX. In the implementation pass, change those utility strings and markup in the components below. Replace `rounded-full`, arbitrary radii, opacity-suffixed text, tinted panels, `shadow-*`, `backdrop-blur-*` and local focus suppression at their call sites. Use existing React, native controls, Lucide and plain CSS. No package or build configuration changes.

## Layout and component contracts

**Below 48rem**, use a full-width work area between a 48px host line and a 52px bottom navigation row plus `env(safe-area-inset-bottom)`. Reclaim the old rail gutter and remove the drawer’s `left-11` / `left-12` offsets in `src/App.tsx:227-246`. Open Runs as a full-width sheet with its own scroll area. Keep the current split and single-pane views. In a short Split viewport, let the pane stack scroll when minimum heights cannot fit. Keep both inputs reachable.

**At 48rem and above**, place a 56px rail on the left, an optional 18rem queue next to it and a flexible workspace. Use an overlay queue if docking it would leave less than 28rem for work. Keep the vertical Scratchpad/Terminal split, drag, arrow resizing and reset. Provide tap controls to adjust the divider without dragging.

Use a `100dvh` shell, `min-height: 0` on scrolling flex children and `min-width: 0` on flexible columns. Keep the composer or shell line in the pane’s final grid row, outside the scrolling output. Keep the focused field and action visible when the software keyboard opens. Allow the host line and navigation to scroll away on short screens. Reserve space for notices above actions.

| Component | Composition and behavior |
| --- | --- |
| **TopBar** | Print “LLM Harness” and host reachability on one baseline. Show the Tailscale identity as text. On narrow screens prioritize host state, Sync and Settings. Keep the daemon URL and sign-in reachable in Settings. On desktop retain inline URL editing, sign-in, command shortcut and a single text link with heap and active counts to Telemetry. |
| **ActivityRail** | Desktop keeps the five workspace destinations plus queue, commands and settings. On mobile use **Runs · Pad · Logs · Split · More**. Runs toggles the queue. More opens the existing command palette with Plugins, Telemetry and Settings easy to find before typing. Mark the active view with an underline and expose its full accessible name. Use the existing view IDs. |
| **JobSidebar** | Lead with search and plain All / Active / Done / Failed filters with inline counts. Keep active and history groups. Line one shows time, provider and state. Line two starts the prompt under the provider. Move long model names and duration to detail when space runs out. On touch, show Load and Delete in a separate action row for the selected entry. Keep both outside the selection button. Selecting closes the phone drawer. Load copies into the composer without dispatching. |
| **Scratchpad** | Show the current record above one left-aligned Markdown column. First use begins with “No run selected” and three plain, ruled actions for Test Echo, Phone Sysinfo and Storage & Memory. These prefill the composer. Keep native provider select, model, prompt and Run together at the bottom. Spell out “Run shell” for shell mode. Preserve Ctrl+Enter, Stop, Reload, Copy Markdown and code copy. Put failure text and Reload beside the affected prompt. Offer Settings for authentication errors. |
| **Terminal** | Show socket state in words and underline the current stream filter. Lay out an 8ch time, 3ch CMD / OUT / ERR / SYS, optional desktop source and flexible message. Size each column in its own font. Wrap continuations under the message. At very narrow widths move time and tag above long text. Color only ERR red and keep the error itself in ink. Keep history, Ctrl+C action, Copy, Clear and the bottom shell field. When scrolled up, expose a rectangular “Jump to latest” above the field and hold the reading position. |
| **Telemetry** | Begin with reachability, last successful reading if available and Refresh. Put failing subsystems first. Use a single definition list with right-aligned numbers and explicit units for memory, disk, SQLite, heap, goroutines and uptime. Give measured memory use one straight bar and a number. Keep the subsystem table, stacking detail under the name on phones. End with ruled diagnostic actions showing the command and a Run verb. Mark unavailable data with “Unavailable”. |
| **Plugins** | Use a searchable index and one work area. On phones stack a collapsible catalog above the selected plugin. Show Python version, virtual environment and output mode as text. Underline Run or Edit, keep typed argument fields and separate Save from execution. Use mono editors for Python and manifest JSON. Confirm deletion with the plugin name. |
| **Settings** | Use a full-height sheet, 28rem maximum on desktop. Underline Defaults & Daemon or Auth & API Keys. Group fields by function with persistent labels and inline errors. Distinguish Apply & Sync for the URL from Save for defaults. Keep masked secrets, reveal controls, the blank-key hint and sign-out confirmation. |
| **Auth** | Lead with the next step, such as “Choose an account on your phone”. Show waiting, success or failure on one left-aligned status line with port when known. Retain remote code, copy link, paste callback, reopen and cancel paths. Replace the centered spinner medallion with text. |
| **CommandPalette** | Use a bottom sheet on phones and a 32rem maximum dialog on desktop. Put search first and keep it visible above the keyboard. Group navigation separately from commands that execute. Show the actual diagnostic command on a second line. Use one indexed active option, plain shortcut text and a left-aligned no-match message. Preserve Ctrl+K, arrows, Enter, Escape and combobox/listbox semantics. |

## Removal and motion

Remove the hero pitch, sparkle tiles, decorative dots, nested chips, status pills, floating metric cards and circular progress ornament. Remove canvas noise, gradients including shimmer and striped loading states, glow variables and washes, backdrop blur, shadows, bouncing button scales and pulsing status lights. Replace blockquote washes with a plain rule. Keep actual instructions and useful starter actions.

- Update selection, focus, errors, log lines and numeric values immediately. A press changes fill for 90ms. Sheets may enter over 140ms with ease-out opacity and at most 4px translation. Never animate layout dimensions.
- Show static placeholders sized to the final rows and a visible “Loading runs” or “Connecting” message. Use a straight determinate bar only for a measured value. With reduced motion, remove transitions, entrance transforms and smooth scrolling. Busy and completion text must remain visible.

## Accessibility and verification

Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) criteria 1.4.1, 1.4.3, 1.4.10, 1.4.11, 2.4.7 and 2.4.11 as the baseline. Require 4.5:1 for text and 3:1 for control boundaries and meaningful marks. The 44px touch target is a project choice matching [Target Size Enhanced](https://www.w3.org/TR/WCAG22/#target-size-enhanced). Decorative rules convey no state alone.

- Give every interactive element including the split separator a 2px solid copper `:focus-visible` outline with 2px offset on dark surroundings. Use a dark inset outline on copper controls. Leave room at scroll edges and use system Highlight in forced colors. Remove conflicting `outline-none` utilities. Keep the row selection mark distinct from keyboard focus.
- Keep logical tab order, labeled inputs and buttons, visible field errors and text equivalents for icons. Trap focus in modal sheets, dismiss with Escape and restore focus to the opener. Announce run transitions politely, urgent errors once and avoid live announcements for individual tokens or repeated polls.
- Keep the current lazy pane imports in `src/App.tsx`. Use one font stylesheet, system fallbacks and no image textures, extra icon bundles, new polling or per-line animation. Preserve the existing stream subscription and copy behavior. Do not remount output on every update.

### Acceptance checks for implementation

1. At 320px and 412px widths, try a long model name, long command, wrapped stderr and the keyboard open. Reach Run, Stop, Logs and the queue with one hand. No page-wide horizontal scroll or hidden focused control.
2. Prefill Test Echo, run it, scroll back during output, then jump to latest. Confirm the selected time matches the queue, lines stay still during review and Copy returns content without UI labels.
3. Select a failed shell run. Load it for editing, verify nothing executes until submitted, then disconnect the daemon. Verify the saved failure, transport state and host warning remain distinct in grayscale.
4. At desktop width and 200% zoom, use only the keyboard to navigate, resize Split, find Plugins, visit Telemetry and open and dismiss Settings, Auth and command search. Repeat with reduced motion and blocked web fonts.
5. Compare a long stream on the Pixel 7 Pro before and after with the same input. Check for whole-pane repaints, idle animations and scroll jumps. Run the portal lint, typecheck, tests and build, updating shape-specific tests such as `src/components/ui/motion.test.tsx:195` alongside the implementation. Verify unchanged dependencies.
