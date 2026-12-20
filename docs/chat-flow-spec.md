# Chat flow for the portal Scratchpad

Design handoff for `vb-ab2e.1` · 2026-12-20 · audited at `228dc1d`

**Show one exchange per run.** A user can read what they sent, watch the answer arrive, scroll back without losing their place, and prepare the next prompt. Keep a short hint beside the composer, “Each run starts fresh.” Reload puts a previous prompt back into the editor for review. Sending it creates a new record. Runs remains the way to switch records.

[The daemon](../daemon/main.go) accepts `prompt`, `mode`, `provider` and `model` on `POST /api/runs`. It returns a queued run with its own ID. The run socket replays stored logs, reports status and then forwards live events if needed. [The runner](../daemon/runner.go) dispatches a single prompt. Joining recent jobs into a transcript would suggest context the provider never received and could mix shell commands with unrelated prompts.

**Non-goals.** No server threading, schema or protocol changes. No client-side history concatenation, automatic resubmission, branching, steering, queued follow-ups, new draft persistence or background sockets. No IDE review tools, rich editor or Terminal redesign. No new dependencies. This bead changes documentation only.

## What the reference products establish

These are public docs and source observations. Key bindings, size limits and scroll thresholds specified below are portal decisions. The sources do not establish a common autosize algorithm or identical behavior across devices.

| Surface | Evidence | What carries over |
| --- | --- | --- |
| ChatGPT web | The [home page](https://help.openai.com/en/articles/9125172-the-chatgpt-home-page) starts with a text box and gives signed-in users sidebar history. [Release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) describe a retry menu under the reply and the Nov 22, 2024 web change that kept a new conversation at the top during generation. [Troubleshooting](https://help.openai.com/en/articles/7996703-troubleshooting-chatgpt-error-messages) distinguishes stopping generation from regenerating. [Code blocks](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt) have scoped actions. | Keep the input usable from the first screen, separate prompt and response actions, and distinguish opening history from following live output. Require review before running again, especially for shell. |
| Antigravity IDE | Google's [Agent side panel](https://antigravity.google/docs/ide/agent-side-panel/) shows new conversation, history and search in the header, with model selection in the prompt. Each turn separates expandable work, the answer and file review. A setting lets Ctrl/Cmd+Enter send while Enter adds a line. | Keep provider and model at the input, put elapsed time and state near the answer, and leave detailed execution in Logs. Preserve the modified shortcut. The IDE guide does not specify token painting or scroll thresholds. |
| Hermes Agent, Nous Research Desktop | The [landing view](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/app/chat/landing.tsx) distinguishes intro and setup. [User turns](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/components/assistant-ui/thread/user-message.tsx#L835-L871) have Edit. [Assistant turns](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/components/assistant-ui/thread/assistant-message.tsx#L262-L403) separate streaming state and response actions. [Markdown rendering](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/components/assistant-ui/markdown-text.tsx#L666-L685) defers syntax highlighting during generation. | Label both turns. Keep the response shell stable and isolate expensive work from the live text. |
| Hermes input and scroll | The [composer](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/app/chat/composer/index.tsx#L1042-L1079) guards IME commits. Its [Enter handler](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/app/chat/composer/index.tsx#L1337-L1398) excludes Shift, distinguishes steering from queueing and keeps interruption explicit. The [editor](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/app/chat/composer/index.tsx#L1586) bounds height and scrolls internally. [Jump to bottom](https://github.com/NousResearch/hermes-agent/blob/f9a7fa48559b76f239242c4ec7c66d03a8612bd2/apps/desktop/src/app/chat/scroll-to-bottom-button.tsx#L44-L57) clears the composer and re-enables following. | Keep multiline drafting, deliberate Stop and an explicit way back to live output. The portal can retain a draft while busy without promising delivery. |

## Gap table

Costs estimate implementation plus focused tests. S means a local change of up to half a day, M roughly one day and L roughly two days across shared state and panes. Rows overlap within the same implementation bead.

| Pattern | Current portal | Target | Cost |
| --- | --- | --- | --- |
| Turn presentation | [ScratchpadPane](../portal/src/components/ScratchpadPane.tsx) repeats metadata in the header and under a prompt-sized heading. An unlabelled Markdown article follows. | Compact record header, plain multiline **You** prompt with Reload and Copy prompt, **Assistant** response with Copy. Retain the left-aligned 68ch reading column. | S · C |
| Streaming | [Store](../portal/src/store.tsx) appends every token to one string. Each changed value reparses the whole answer through [renderMarkdownSafe](../portal/src/markdown.ts), including highlight.js and DOMPurify. | Group paints, keep ordered raw text, flush immediately on completion and defer costly highlighting until settled. | M · D |
| Composer | Two rows, `resize-y`, 160px maximum. Only Ctrl/Meta+Enter sends from the keyboard. The draft clears before a POST whose failure is caught inside the store. | Autosize from one line. Enter sends LLM prompts, Shift+Enter adds a line. Protect shell, IME and failed drafts. | M · B |
| Send and Stop | Header Stop depends on `isSelectedActive`. Run unlocks as soon as launch resolves. A new launch can detach the first stream. | One composer action changes with the selected job. Keep drafting while active. No implicit cancel or queue. | M · A/B |
| Follow live output | Scratchpad has a scrollable div with no follow logic. [TerminalPane](../portal/src/components/TerminalPane.tsx) tracks a 24px bottom gap and offers Jump to latest. | Use the same threshold with an independent viewport, history reset and resize handling. | M · D |
| Message actions | Header copies raw Markdown, delegated code buttons copy block text, Reload restores fields. [Clipboard helper](../portal/src/api.ts) returns void even if unavailable. | Move Copy to the answer. Give each copy truthful, scoped feedback. Reload never executes. | S · C |
| Run state | Socket open means `streaming` even on replay. Saved errors or failed status trigger an alert. Cancellation can carry an error string. | Separate transport, job outcome and cancellation request. Retain partial output, distinguish cancellation from failure. | L · A |
| History | [JobSidebar](../portal/src/components/JobSidebar.tsx) searches remotely, filters locally, groups Active and History, includes cancelled in Failed and has separate Load/Delete. Selection comes from searching the current result array. | Keep these controls. Preserve selected metadata when search excludes the row. Switching selection changes the subscription only. | M · A |
| Empty and waiting | First nonempty list auto-opens its first run. Otherwise three starter rows prefill. Initial loading can resemble an empty Pad. Sidebar infers loading from health and prior results. | Explicit first load, empty, filtered, offline, waiting, shell and completed-without-text states. | S · A/C |

## Interaction contract

### A. Selection and run lifecycle

Use one selected record snapshot keyed by daemon and run ID alongside the list. Seed it from a clicked row or the accepted POST result. Track the latest list request so out-of-order searches cannot replace newer results. Refresh the snapshot only from matching, current records. [ListRuns](../daemon/store.go) returns a limited search result, so absence alone says nothing about deletion. Keep first-row auto-selection on initial load and after selected deletion. Never change a valid selection just because search or a status filter hides it.

Keep one socket. Retain the existing identity checks in `openRunStream`, including on close. Selecting B detaches A, clears A's output, terminal lines, duration and pending paint, then replays B. A continues on the phone. An explicit selection made during a POST wins over the late response. Refresh Runs so the accepted job is discoverable. Scope pending state to the originating ID and guard late delete/cancel callbacks too.

| Signal | Display and action |
| --- | --- |
| Initial list pending, no selection | Show loading text and skeletons. Leave input usable. On a successful empty list show “No run selected” with Test Echo, Phone Sysinfo and Storage & Memory. Each prefills provider and prompt, resets an incompatible model and focuses the editor. No request to create a run. |
| No matches or fetch failure | Keep any open exchange. Offer Reset filters in the sidebar for no matches. Expose list errors with Retry even when health succeeded. Never substitute a blank-success state for a failed fetch. |
| Opening a saved record | Show its known outcome and a replay cue. Socket open alone grants no Stop. A saved terminal run stays terminal throughout replay. Unknown state shows connecting until a job status arrives. |
| POST accepted or confirmed queued/running | Show Stop and a text state. Before first token show the existing busy placeholder and three text skeleton lines. For shell, direct the user to Termux Console immediately. Route stdout, stderr and system lines there throughout. |
| Token arrives | Replace the placeholder with the answer on first content. Keep a single streaming cue while live. Show duration when supplied. Never read out each token. |
| Stop requested | Capture the selected ID once. Deduplicate with Terminal's abort action. Disable Stop and show “Stopping…” while pending. [cancelRun](../portal/src/api.ts) checks HTTP success but discards the daemon's `cancelled` boolean. Treat the response as an acknowledgement only. Await terminal status, refresh on a race and restore control with an error on request failure. If still unresolved after 5 seconds, offer a same-ID reconnect and release the pending lock. |
| Done, failed or cancelled | Flush pending text first. Preserve the outcome through subsequent close/error events and stale list updates. Restore Run. Show “No Markdown output recorded for this run.” only for successful empty LLM output. Keep partial text on failure or cancellation. Gate the failure alert on failed status, since the runner saves “cancelled by user” as an error too. Use the status frame's error even if search hides the record. Keep Reload into Composer and Open Settings for key/auth/sign-in/401 errors. |
| Socket lost before outcome | Preserve partial text and last known state. Show “Stream disconnected” with Reconnect. Reopen the same ID, replacing the buffer from replay to avoid duplication. Permit cancellation of a last-known active job. Never infer success or re-POST the prompt. |

The shared [store](../portal/src/store.tsx) currently derives activity from connecting, streaming, queued or running. Derive cancel eligibility from confirmed active job state instead. Keep transport feedback separate. Preserve the synchronous terminal-status guard used by the close handler. A status frame missing a usable status must not manufacture a successful outcome.

### B. Composer and keyboard

Keep the final grid row outside the transcript. Retain the native grouped Provider selector, fetched and fallback model lists, Custom model input and disabled model for Echo/Shell. Keep the active choice visible when the toolbar wraps.

- Grow a non-resizable textarea from one row, minimum 44px, up to the smaller of 160px and 25dvh with a 44px floor. Measure natural height after resetting height to auto, include borders, then clamp. Remeasure on edits, paste, programmatic prefill, clearing, width changes and Split resize. Scroll inside the field above the cap. On short Split panes, collapse secondary hints and constrain growth before the input or action clips.
- In LLM mode, Enter or Ctrl/Cmd+Enter submits. Shift+Enter inserts a newline. Leave Alt combinations, composition events and IME commit key code 229 alone. Suppress repeated submit keydowns. Keep a visible multiline hint and an accessible description. On a soft keyboard that inserts line breaks without a submit keydown, preserve the native newline and use the visible Run button. Support multiline paste without dispatch.
- **Shell exception.** For provider `shell` or a trimmed prompt beginning `/sh `, plain Enter inserts a newline. Require Run shell or Ctrl/Cmd+Enter to execute. Change the hint with the mode. This keeps an ordinary Return from executing a phone command. Leave Terminal's own Enter behavior intact.
- Use one submit path for click and keyboard. Ignore whitespace-only drafts. Capture prompt, mode, provider and model once. Guard synchronously against duplicates, show disabled/busy Run while creating, and have `launchRun` report acceptance or failure to the caller. Clear only an unchanged draft after acceptance. On failure retain text, choices and focus, and surface the launch error. Avoid automatic retry after uncertain delivery.
- While the selected job is active, replace Run with a labelled, error-outlined Stop in the same slot. Allow drafting. Enter in the field adds a line while busy, and submit shortcuts cannot interrupt or enqueue. Only deliberate Stop activation cancels. When idle again, enable Run for a nonempty draft. If a keyboard-activated action disappears, return focus to the editor only if focus was still on that action. This limits Scratchpad dispatch for the selected job only. Independent terminal and plugin launches still work.

### C. Reading and acting on an exchange

Use the [portal visual rules](ui-redesign-spec.md) for graphite surfaces, a 3px copper selection rule, text plus symbol for status and a single solid copper primary action in the focused Split pane. Keep time, source, model and status together once. Wrap long prompts as literal text with preserved line breaks. Give the answer a stable article keyed by run ID. Keep wide tables and code horizontally scrollable within the column.

Place Copy prompt and Reload beside **You**. Place Copy Markdown output by **Assistant**, available once there is raw text, including partial text. A code button copies only its own `pre code` text. Await the clipboard write before showing “Copied” for 1.5s. On denial or missing support provide a visible failure. Reset feedback and timers on selection change or unmount. Keep actions keyboard and touch reachable without hover.

Load and Reload restore prompt, provider and model without changing the saved run or running it. On explicit prefill, bring the editor into view and focus it. On ordinary history selection, preserve the current draft and avoid opening the mobile keyboard. Keep selection and row actions as sibling buttons. Close the Runs overlay on selection or Load across the full overlay range in [App](../portal/src/App.tsx) below 50rem. Today selection closes only below 768px.

### D. Rendering and scroll discipline

1. Append raw `log/token` strings in order. For bursts, schedule at most one pending animation frame per selected stream. Publish the accumulated text once per frame and synchronously drain on terminal status or disconnect, even in a background tab. Cancel stale callbacks on switch, deletion or unmount. Never merge stored `Run.output` with replayed tokens.
2. Keep [Marked and DOMPurify](../portal/src/markdown.ts) on every HTML path. During live output escape fenced code as text and retain its copy markup. Run the existing curated highlighting on the settled answer. Reparse the accumulated Markdown so split fences and tables resolve. Do not concatenate untrusted HTML. Profile long answers before adding more complexity.
3. Follow on a newly launched or selected live run. Open completed history at the prompt, even if replay takes many frames. Track follow intent before an append. A user scroll leaving `scrollHeight - clientHeight - scrollTop > 24` pauses following. Returning within 24px or activating **Jump to latest** resumes it. Ignore programmatic layout changes as evidence of user intent.
4. After a paint or resize, align only the Scratchpad viewport to its bottom if following. While paused, preserve the reading position through composer growth, final highlighting and status changes. Show Jump to latest above the composer when content remains below. Keep it clear of the last line. Never scroll the page, move keyboard focus on tokens, or change Terminal's follow flag.
5. Apply [motion rules](ui-motion-spec.md) §§2–5 using [existing primitives](../portal/src/components/ui/motion.tsx) and [CSS tokens](../portal/src/index.css). Use zero motion on streamed text, log lines, filtered rows, textarea height and split drag. Remove the sidebar row's current `ui-enter-fade` on filter remount. No smooth forced scrolling, typewriter, layout transitions or delayed unmount. Keep focus-visible, hover, active, disabled and pending distinct. Pair disabled pending controls with `aria-busy`, text and a decorative spinner. Under reduced motion leave static legible status and skeletons.

## Compatibility checklist

Follow the [component audit](ui-component-audit.md) §§3.4–3.6 for contracts. Several historical gaps are already closed, including grouped providers, pending spinners, failure recovery and sibling sidebar actions. The list below includes both tested behavior and existing accessible names to retain.

- **Scratchpad** — one `LLM Scratchpad` region, `Provider`, `Model`, `Prompt input`, `Run prompt`, `Run shell`, `Stop active run`, `Reload prompt into composer`, `Copy Markdown output`, `Streaming response in progress`. Keep the actual Markdown heading `Live Stream`, table cell `pixel7` and one intact status string `${wsStatus} · ${dur}` when timed. [App tests](../portal/src/App.test.tsx) require `done · 42ms` and no `closed` after immediate close 1006. Keep failure `role="alert"`. Add one polite status region for discrete state changes outside the busy output. Keep the transcript itself out of live regions.
- **Markdown** — retain `.md-prose`, `.md-code-block`, `.md-code-lang`, `button.md-copy-btn[data-copy-code="1"]`, `type="button"`, `Copy code` and settled `pre > code.hljs.language-ts`. Keep [Markdown tests](../portal/src/markdown.test.ts) for tables, unknown languages and sanitization.
- **Runs** — `Job Queue Sidebar`, `Refresh runs`, `Close job queue sidebar`, `Search runs`, `Clear search`, `Filter runs by status`, exact `All`, `Active`, `Done`, `Failed` with `aria-pressed` and hidden counts. Preserve `Select run {providerLabel}: {prompt}`, selected `aria-current="true"`, `Load run into composer`, `Delete run`. Preserve immediate one-click DELETE, disabled/busy delete with `[data-slot="spinner"]`, and the full `Delete failed: HTTP 500: sqlite busy` toast. Keep `Loading runs` as a busy status with at least three `[data-slot="skeleton"]` elements.
- **Split** — keep separator `Resize scratchpad and terminal panes`, navigation `LLM Scratchpad Focus`, `Termux Console`, `Termux shell command`, `Send Ctrl+C abort signal`, `Jump to latest terminal output`, one stream filter group and isolated log text. Scope new keyboard handling to Prompt input. Preserve Ctrl/Cmd+K, Ctrl/Cmd+B and Escape for existing overlays. Give the new button the distinct name `Jump to latest response`.

## Implementation beads and acceptance

Suggested work units in dependency order. Each owns its tests. Merge shared store edits in order and integrate pane edits against the latest markup.

| Priority | Bead and scope | Acceptance checks |
| --- | --- | --- |
| P0 | **A · Selection and lifecycle** — store, API if needed, sidebar, shared Terminal cancellation | Mock search exclusion and late list results, replay of done, active A → B with late A frames, duplicate Stop, cancel failure and cancellation carrying error text. Verify close 1006 after done and reconnect without a second POST. |
| P0 | **B · Composer** — after A, store launch result and Scratchpad footer | Assert single POST for click or Enter, modified shortcut parity, newline, IME, repeat, paste, whitespace, shell prefix and shell provider. Test delayed success after more typing, failed launch, active drafting, clear and shrink. |
| P1 | **C · Exchange and recovery** — after B, Scratchpad header/body, scoped copy and empty states | Verify all three starters prefill only, history Load preserves routing, copy payloads and rejection, cancelled partial text, missing-key recovery, empty shell and empty successful LLM. |
| P1 | **D · Streaming and follow** — after C, store buffering, Markdown renderer and viewport | Burst tokens across split fences and tables, then finish in the same tick. Check exact final raw text, sanitization and no stale frame after switch. Mock viewport metrics at 24/25px. Verify history starts at top, scroll-away holds and jump resumes. |

**Release checks.** From `portal/` run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. In a real browser check 390×844, 1440×900 and the 768–799px overlay range. Exercise Pad and Split with the software keyboard, long pasted text, a long code stream, manual scroll-back, resize and reduced motion. Verify reachable 44px touch controls, visible focus and no clipped send/stop or page jumps. Profile streaming with 4× CPU slowdown against the motion spec's 16.67ms P95 frame target. Mock DOM geometry alone cannot verify these behaviors.

### Bundle gate

Measured from a clean `npm ci` and `npm run build` at the audited revision with Vite 6.4.6. Use Vite's decimal gzip kB. The **170 kB initial JS ceiling** supersedes the historical 448 kB baseline in the earlier audits. [package.json](../portal/package.json) has six runtime dependencies. Keep the same six and retain lazy pane imports. The table uses gzip byte counts from Node zlib, with rounding after summation.

| Measurement | gzip kB |
| --- | ---: |
| Initial JavaScript, one entry referenced by built HTML | 153.74 |
| Remaining initial JS allowance | 16.26 |
| Initial local CSS | 8.85 |
| HTML | 0.73 |
| Initial local JS + CSS + HTML | 163.31 |

For each bead inspect `dist/index.html` and the entry's static imports. Sum the gzip sizes of the entry and every distinct eagerly loaded JS chunk, including module preloads. Exclude dynamic-only chunks. Report local CSS and HTML separately. A second tiny `index-*.js` in the build report is not the entry. Track the combined local payload against 170 kB as well (6.69 kB remaining). External font transfers are outside these build figures. Recheck the aggregate after integration.
