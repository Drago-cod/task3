# GitHub Command Palette (`Ctrl+K` / `Cmd+K`) — Standalone Rebuild

A standalone, zero-dependency, production-grade frontend rebuild of **one focused feature** from GitHub: the **Command Palette (`Ctrl+K` / `Cmd+K` Quick Navigation & Action Menu)**.

Built with vanilla HTML, CSS custom properties (GitHub Primer Dark & Light tokens), and native ES Modules—no bundler, no framework boilerplate, and zero runtime dependencies—so every accessibility contract, focus-management invariant, fuzzy-matching score, and async state transition is directly inspectable.

---

## Live Demo & Local Setup (Under 60 Seconds)

- **Live Demo (GitHub Pages / Vercel):** `https://<your-username>.github.io/<repo-name>/` *(replace with your deployed URL after pushing)*

### Run Locally (Zero Build Step, Zero `npm install`)

```bash
git clone <your-repo-url>
cd <repo-dir>

# Option A: Python 3 built-in static server
python3 -m http.server 8080

# Option B: Node / npx static server
npx serve .
```

Open `http://localhost:8080` (or the port printed by `npx serve .`) in any modern browser.

> **Note:** Native ES Modules (`<script type="module">`) require HTTP(S) rather than `file://` due to browser CORS policy, which is why one of the single-command static servers above is used.

### Run Automated Tests (Zero Dependencies)

Requires Node.js 18+ (uses Node's built-in `node:test` runner):

```bash
node --test
```

Covers fuzzy matching & tiered scoring, persistent recent-items management, `AbortController`-backed async repository lookup & HTTP 503 retry recovery, modal focus trapping, focus restoration, ARIA combobox/listbox navigation, and scoped drill-down chips (`16` tests total).

---

## Keyboard Shortcuts

| Key / Binding | Context | Action |
| :--- | :--- | :--- |
| `Ctrl+K` / `Cmd+K` | Global (anywhere) | Opens or toggles the Command Palette and focuses the search input |
| `/` | Global (outside inputs/textareas/selects) | Opens the Command Palette without inserting `/` into the query |
| `>` | Empty search bar (Global Scope) | Activates the removable **Commands (`>`)** scope chip |
| `↓` / `↑` | Palette open | Moves active option down/up with **wrap-around**, updating `aria-activedescendant` and scrolling via `scrollIntoView({ block: 'nearest' })` |
| `Home` / `End` | Palette open | Jumps directly to the first or last option in the listbox |
| `Enter` | Palette open | Executes the active command/route, or drills into a repository scope |
| `Tab` | Input focused on a drillable repository | Drills into the repository scope chip (*Code*, *Issues*, *Pull Requests*, *Actions*, *Settings*) |
| `Tab` / `Shift+Tab` | Palette open (all other positions) | Cycles focus strictly inside the modal dialog (focus trap prevents escaping behind the backdrop) |
| `Backspace` | Empty input with an active scope chip | Pops the active scope chip and returns to Global Scope |
| `Esc` | Palette open | Closes the dialog cleanly and restores focus to the **exact triggering element** |

---

## Demonstrating Loading, Empty, and Failure States (No Code Edits)

All asynchronous and zero-match states are first-class, visually distinct, and immediately verifiable either through the on-page **Reviewer State Simulation** controls or by appending URL query parameters:

| State | UI Trigger Button | Direct URL Query Flag | What to Verify |
| :--- | :--- | :--- | :--- |
| **Normal (Healthy)** | `Normal (Healthy)` | `/` | Fast remote sync (`~180ms`), shows Recent items, Repositories (`drago-cod/smis-portal`, `drago-cod/bu-alumni-portal`, `drago-cod/esp32-greenhouse`, etc.), Pull Requests, Issues, and Quick Actions |
| **Loading State** | `Loading / Slow (2.4s)` | `/?state=slow` | Displays `role="status"` loading banner (`Syncing remote repositories…`) with shimmer skeletons and `aria-busy="true"` on `#palette-listbox` before resolving cleanly |
| **Empty State** | `Zero-Match Empty` *(or type any unmatched string)* | `/?state=empty` | Renders a calm, neutral zero-match result: *"No matching commands or repositories for '{query}'. Try a broader term or clear the scope filter."* with a working **Clear Filter** button that resets the filter and restores input focus |
| **Failure State (503)** | `Remote Sync Error (503)` | `/?state=error` | Renders a `role="alert"` diagnostic explaining **what failed** (*"Failed to sync remote repositories (HTTP 503 Service Unavailable)"*) and **what to do** (*"Local navigation commands remain available, or select 'Retry Sync' to reconnect."*). Local Quick Actions, PRs, and Issues remain fully searchable/executable while offline; clicking **Retry Sync** transitions through Loading and recovers all remote repositories |

### Verifying Exact Focus Restoration
1. Press `Tab` on the main page until any specific control is focused (e.g., **Open Command Palette**, **Theme Toggle**, or **Remote Sync Error (503)**).
2. Press `Ctrl+K` (or click the button) to open the modal—confirm focus moves inside `#palette-input`.
3. Press `Esc`, click the backdrop scrim, or execute any command (such as `> Switch Theme`).
4. Confirm the high-contrast `:focus-visible` outline returns to the **exact element** that triggered the modal.

---

## Comparison Against GitHub's Native Command Palette

### What I Did Not Implement & Why

| Omitted Capability | Engineering Reason / Trade-Off |
| :--- | :--- |
| **Live authenticated GraphQL search across GitHub's 400M+ repositories** | Querying GitHub's live search API requires OAuth tokens or a server-side token broker, which breaks zero-setup static deployment and risks leaking credentials in a client-only demo. Instead, `src/services/repositoryService.js` models the exact async network lifecycle (latency, `AbortController` race cancellation, HTTP 503 failure, and retry recovery) cleanly on the frontend. |
| **GitHub Copilot chat & natural-language prompt routing** | Kept out of scope to preserve a strict focus on deterministic, low-latency command navigation, keyboard ergonomics, and accessibility invariants rather than adding non-deterministic LLM latency or API keys. |
| **Cross-organization RBAC, SSO enforcement, and private permission scoping** | Authorization boundaries belong on the backend identity/search tier and cannot be meaningfully enforced in a client-only feature showcase. |
| **Multi-keystroke global chords (`g i`, `g p`) & full GitHub page chrome** | Deliberately excluded so the project stays focused exclusively on the Command Palette feature. To let reviewers verify every command without navigating away, executions render a confirmation toast and update an on-page **Resolved Command Output** preview panel (while local commands like *Switch Theme* and *Copy Current URL* execute for real). |
| **Server-side personalization & telemetry ranking** | Replaced with a transparent, deterministic client-side recency store (`localStorage` with safe fallback) and tiered fuzzy scoring (title > subtitle > keyword). |

### One Respect in Which This Version Is Better

**Transparent, non-blocking HTTP 503 failure recovery with deterministic offline fallback—paired with guaranteed exact-element focus restoration.**

- **Failure Resilience & Diagnostics:** In GitHub's native `Ctrl+K` palette, when the remote search/index backend times out or returns a transient `5xx` error, the UI frequently hangs on a loading indicator or silently omits repository results without explaining what failed or giving the user a direct recovery action. In this rebuild:
  - Remote repository indexing is decoupled from local commands.
  - A simulated `HTTP 503 Service Unavailable` outage surfaces an accessible `role="alert"` diagnostic explaining both **what broke** and **what to do next**, paired with a keyboard-focusable **Retry Sync** button.
  - Meanwhile, local commands (*Switch Theme*, *Copy Current URL*, *View Keyboard Shortcuts*), Pull Requests, and Issues remain immediately searchable and executable, and clicking **Retry Sync** cleanly recovers remote repositories while returning keyboard focus straight to the search input instead of dropping focus to `document.body` when the alert unmounts.
- **Deterministic Focus Restoration:** Triggering GitHub's native palette from arbitrary controls and dismissing with `Esc` can lose the user's keyboard position in the page. Here, `src/utils/focusTrap.js` captures both explicit click triggers (`event.currentTarget`—avoiding the Safari/Firefox `<button>` click-focus quirk) and keyboard triggers (`document.activeElement`), sets `inert` + `aria-hidden="true"` on the background document while open, and restores focus back to the exact triggering element on `Esc`, backdrop click, or command execution.

---

## Architecture & Key Engineering Details

```text
.
├── index.html                               # Semantic landmark layout + modal dialog markup
├── package.json                             # Zero-dependency ESM config (`npm test` -> `node --test`)
├── styles/
│   ├── tokens.css                           # Primer-inspired Dark & Light design tokens & contrast rings
│   ├── base.css                             # Workbench shell, focus-visible styling, 320px responsive layout
│   └── palette.css                          # Modal dialog, scope chips, listbox options, state banners
├── src/
│   ├── main.js                              # App wiring, theme persistence, toast & preview panel, URL flags
│   ├── data/commands.js                     # Repositories, PRs, issues, quick actions, repo sub-nav builder
│   ├── services/repositoryService.js        # Abortable async remote index simulation & URL flag parser
│   ├── components/
│   │   ├── ModalShell.js                    # Dialog lifecycle, Ctrl+K/Cmd+K/`/` triggers, Esc & backdrop close
│   │   ├── CommandPalette.js                # Scope chips, fuzzy filtering, ARIA combobox/listbox, state UI
│   │   └── Icons.js                         # Self-contained SVG Octicons constructed safely via DOM APIs
│   └── utils/
│       ├── focusTrap.js                     # Synchronous focus capture, Tab wrap trap, `inert` manager
│       ├── fuzzyMatch.js                    # Contiguous + DP subsequence scorer & TextNode `<mark>` renderer
│       └── recents.js                       # Safe `localStorage`-backed recent items store
└── tests/
    ├── fuzzyMatch.test.js                   # Fuzzy scoring & highlight index tests
    ├── recents.test.js                      # Recents persistence & deduplication tests
    ├── repositoryService.test.js            # Query flag parsing, 503 retry recovery, AbortSignal tests
    └── commandPalette.integration.test.js   # End-to-end DOM lifecycle, focus trap, ARIA & state tests
```

### Notable Engineering Decisions
- **WAI-ARIA 1.2 Combobox + Listbox Pattern:** The search input carries `role="combobox"`, `aria-expanded`, `aria-controls="palette-listbox"`, `aria-autocomplete="list"`, and dynamically updated `aria-activedescendant`; each result is a `role="option"` with `aria-selected` grouped under `role="group"`.
- **XSS-Safe Character Highlighting:** Matched character spans are built strictly via `document.createTextNode` and `<mark class="cmd-match">` elements—zero `innerHTML` anywhere in the codebase.
- **Pointer vs. Keyboard Modality Guard:** `pointermove` checks whether pointer coordinates actually changed before shifting active selection, preventing a stationary mouse cursor from yanking the highlight back while scrolling results with `ArrowDown`/`ArrowUp`.
- **Race-Safe Async Lookups:** `AbortController` cancels in-flight repository syncs whenever a new simulation state or manual retry is triggered, eliminating stale out-of-order overwrites.
- **320px Zero-Overflow Responsive Layout & Reduced Motion:** Every flex/grid container enforces `min-width: 0`, long slugs/URLs truncate or wrap safely down to `320px`, and `@media (prefers-reduced-motion: reduce)` disables animations and shimmer transitions.
