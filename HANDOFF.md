# nthn — agent handoff

_Last updated: 2026-12-22. Production baseline commit: `55e7f73`. Live service-worker cache: `notes-shell-v11`._

This document is a self-contained handoff for an agent continuing **nthn** on the remote sandbox
(`svlbox`). It assumes no prior chat context. Read this file and then `README.md` before editing.

## 1. What nthn is

A single-user notes-and-tasks PWA on **PocketBase v0.40.6**, deployed as one Docker container and
served over HTTPS. No bundler, no framework, no build step: plain HTML/CSS/JS in `pb_public/`, plus
PocketBase JSVM migrations in `pb_migrations/`.

- **Live:** <https://nthn.host.abslm.nl>
- **Admin:** <https://nthn.host.abslm.nl/_/>
- **Repo:** `svliantiss/nthn`, branch `main`
- **Private handoff mirror:** `svliantiss/svlbox` → `nthn/` (snapshot of the app plus this file)
- **Data:** PocketBase's `notes` collection, one row per note/task, scoped to its `owner`
- **Deployment:** host-now site `nthn` (Dokploy container, port 8090, persistent volume
  `nthn-data` mounted at `/pb_data`). Pushing `main` triggers a redeploy.

The app is deliberately minimal: black canvas, #121212 surfaces, hairline borders, system fonts,
monochrome UI, no CDN or web-font requests. The user cares about clean/minimal visuals and expects
changes to go live.

## 2. Current feature set (baseline `55e7f73`)

- **Auth:** PocketBase user login; public sign-up is disabled by migration. Only superusers can
  create app users in the admin UI (or via the superuser API). Offline sign-in is blocked with a
  hint.
- **Home:** two views, **Notes** and **Tasks**. Notes can be a card grid or a compact list; the
  `view-toggle` sits in the header. A transient `#tag` filter row appears below the view tabs when
  the current view has tags.
- **Cards:** show title, description, and `#tags`; the note body is intentionally not shown on
  cards. Tasks show title, description, tags, then either a single checkbox or the checklist.
- **Description:** separate plain-text field in the editor, displayed on home cards.
- **Tags:** free-form, set in the editor's `#` tag field. Input is split on whitespace/commas,
  stripped of `#`, lowercased, limited to Unicode letters/numbers/`_`/`-`, max 32 chars; stored as
  an array (without `#`). Home renders them as `#tag` chips and filters by the selected tag.
  Selected filter is in-memory only (`ui.tag`), resets when switching Notes/Tasks, and is cleared if
  the tag disappears.
- **Tasks:** own view, separate from Notes. A task is a single checkbox row (`items` empty) or a
  checklist (`items` in JSON, progress ring, tap ring to collapse/expand). Completed items dim and
  strike through. Checklist labels are plain text.
- **Editor header:** close button, **Markdown** toggle (eye icon + “Markdown”; becomes “Editor” with
  a pencil in Markdown view), delete. The old NOTE/CHECKLIST label and the floating selection
  toolbar were removed.
- **Editor fields:** title, description, `#` tags, Notes/Tasks type pills, rich body, and (for
  Tasks) the checklist editor. There is no Markdown hint at the bottom and no in-page **Add item**
  button.
- **Rich editor:** default body editor is a `contenteditable` div, not a Markdown textarea.
  Typing space-triggered shortcuts works like Notion for this subset:
  - `#`, `##`, `###` → h1/h2/h3
  - `-` or `*` → bulleted list
  - `1.` → numbered list
  - `[]` or `[ ]` → rich checklist
  - `>` → blockquote
  - inline, converted on the following space: `**bold**`, `*italic*`, `~~strikethrough~~`,
    `` `code` ``, `[label](https://…)`
  - The bottom toolbar (B, I, S, code, link) formats the current selection or toggles formatting
    for the next typed text; `Cmd/Ctrl+B`, `I`, `K` also work.
  - **Markdown view** is read-only raw Markdown for the body (plus task checklist items for Tasks).
- **Bottom accessory bar:** fixed above the keyboard using `visualViewport` and `--keyboard-inset`.
  It is hidden when nothing is focused and in Markdown view. In Notes it shows formatting buttons
  only while the rich body is focused. In Tasks it shows the **Add item** button while any editor
  field is focused, and adds the formatting group only while the body/context is focused. There are
  no other Add item buttons in the page.
- **Search:** header search opens inline in the top bar (hides brand/layout/account while open),
  filters the current view by title, description, tags, plain-text body, and checklist items.
- **Account menu:** round profile icon at top right opens a dropdown with the signed-in email,
  Settings, Export JSON, and Sign out. Settings contains the email and the grid/list layout
  preference. The old footer is gone.
- **Offline:** service worker caches the shell; API/admin routes are never cached. IndexedDB caches
  notes and a coalesced pending-op queue. Reconnect flushes the queue and pulls. Realtime updates
  are merged with the same last-writer-wins rule keyed by `client_updated`.
- **PWA:** manifest + icons; icon set was recolored to a silver N on dark gray with `?v=2`
  cache-busting URLs. If you change icons, bump the query string in `index.html`,
  `manifest.webmanifest`, and `pb_public/sw.js`'s precache list.
- **Export JSON:** includes id, owner, tab, title, description, tags, body, body_format, items,
  done, client_updated. Available offline from the account menu.

## 3. Repository map

```
Dockerfile                 PocketBase image + pb_public + pb_migrations
compose.yaml               local Docker Compose (port 8090, .env admin bootstrap)
.env.example               local env example
README.md                  user-facing overview + setup + schema
HANDOFF.md                 this file
pb_public/
  index.html               app shell: auth, header (search inside topbar), account menu,
                           Notes/Tasks tabs, tag-filter row, main view, FAB, settings dialog,
                           editor root
  app.js                   all client logic (~3000 lines), described below
  styles.css               dark monochrome UI (~2000 lines), sections by screen/feature
  sw.js                    offline shell + asset caching; CACHE_VERSION = notes-shell-v11
  manifest.webmanifest     PWA metadata; icon srcs currently use ?v=2
  icons/                   favicon.svg, apple-touch-icon.png, icon-192.png, icon-512.png,
                           icon-maskable-512.png
  vendor/                  PocketBase JS SDK and idb-keyval (vendored, no CDN)
pb_migrations/
  1797859708_created_notes.js
  1797860755_updated_notes.js
  1797877653_updated_users.js
  1797949071_notes_rich_tags_description.js   latest schema change
```

No test files are tracked in the repo.

### `app.js` map

Top-to-bottom, the useful function groups are:

- **Markdown/render helpers (top):** `normalizeMdUrl`, media helpers, `renderMarkdown`,
  `renderInlineMarkdown` (legacy Markdown viewer/preview only).
- **Rich editor helpers:** `safeIframeSrc`, `appendSanitizedRich`, `normalizeRichBlocks`,
  `richTextIsEmpty`, `sanitizeRichHtml`, `richHtmlForEditing`, `richEditorInnerHtml`,
  `richInlineToMarkdown`, `richBlockToMarkdown`, `richHtmlToMarkdown`, `markdownForDraft`.
- **Preferences/state:** `loadPrefs`/`savePrefs` (localStorage `notes.prefs.v1`), `ui`, `session`,
  `editor`, `sessionSeq`.
- **Data shapes/sync shapes:** `cleanItems`, `normalizeRemote`, `normalizeStored`, `normalizeQueue`,
  `makeUpdatePayload`, `makeCreatePayload`, `serializeNote`, `serializeMutation`, `sameContent`.
- **Persistence:** `saveState`, `flushQueue`, `reconcileRemote`, `pullRemote`, `syncOnce`, `runSync`,
  `requestSync`, `ensureRealtime`, `onRealtimeEvent`. IndexedDB keys:
  `notes.v1.notes.<owner>` and `notes.v1.queue.<owner>` (via idb-keyval).
- **Home rendering:** `renderChrome`, `renderView`, `renderNoteCard`, `renderTaskCard`,
  `renderEmptyState`, `tagChipsHtml`, `noteMatchesQuery`, `noteBodyText`.
- **Local edits:** `createNote`, `deleteNote`, `toggleDone`, `toggleItem`, `toggleCollapse`,
  `enqueueCreate`, `enqueueUpdate`, `enqueueDelete`, `applyAndQueueUpdate`.
- **Editor:** `draftFromNote`, `draftIsBlank`, `editorKind`, `editorTaskHtml`,
  `richFormatButtonsHtml`, `editorAccessoryHtml`, `renderEditor`, `syncKeyboardInset`,
  `syncEditorAccessory`, `richBodyEl`, `normalizeRichChecklistItems`, `richAfterEdit`,
  `applyRichCode`, `applyFormat`, `applyRichInlineSpace`, `applyRichBlockSpace`,
  `handleRichKeydown`, `openEditor`, `syncDraftFromInputs`, `scheduleDraftSave`, `commitDraftNow`,
  `closeEditorDom`, `closeEditor`, `toggleEditorMode`, `switchEditorTab`,
  `refreshEditorIfStale`.
- **Auth/session:** `authUser`, `teardownSession`, `startSession`, `handleAuthChange`, `showAuth`,
  `handleSignin`, `signOut`, `exportJson`.
- **Header/account/settings/search:** `setAccountMenuOpen`, `syncSettingsControls`,
  `setSettingsOpen`, `setSearchOpen`, `setActiveTab`, `setLayout`, `bindEvents`.
- **Boot:** `registerServiceWorker`, `boot`.

## 4. Data model

PocketBase collection **`notes`** (`pbc_3395098727`), owned by `_pb_users_auth_`.

| Field | Type | Semantics |
| --- | --- | --- |
| `id` | text PK | 15-char lowercase id generated client-side |
| `owner` | relation → users | required; delete cascades with user |
| `tab` | select | `notes` or `tasks` (legacy `personal`/`work` records are migrated to `notes`) |
| `title` | text | plain text |
| `description` | text | plain text, shown on home cards |
| `tags` | json | array of normalized tag strings without `#` |
| `body` | text | rich HTML when `body_format = "html"`; Markdown for legacy rows |
| `body_format` | text | `"html"` after save from the rich editor; empty/`"markdown"` = legacy Markdown |
| `items` | json | task checklist `[{ text, done }]`; non-empty only for `tab = tasks` |
| `done` | bool | single-task completion; false whenever `items` is non-empty |
| `client_updated` | number (integer) | client timestamp ms; conflict LWW key |
| `created` / `updated` | PocketBase system fields | not used by the client for sync |

All `notes` rules are `@request.auth.id != "" && owner = @request.auth.id`. Users collection
`createRule` is `null` (signup off) per migration. Never store secrets in notes.

**Legacy Markdown:** old notes (empty `body_format`) have Markdown `body`. On opening, the client
converts via `renderMarkdown` → sanitizer to HTML; the first save stores `body_format: "html"`.
The Markdown view is generated from rich HTML with `richHtmlToMarkdown` and is read-only. Legacy
Markdown images/video embeds are preserved inline through sanitization. New media insertion from
the rich editor is not implemented.

**Rich HTML sanitizer:** allow tags P/DIV/H1–H6/UL/OL/LI/BLOCKQUOTE/PRE/FIGURE/HR/BR/STRONG/EM/DEL/
CODE/A/IMG/VIDEO/IFRAME; `b/i/s/strike` map to `strong/em/del`; inline style on spans is mapped to
strong/em/del; scripts/styles/other tags are dropped or flattened. Links accept http(s)/mailto only;
images/videos accept http(s); iframes only YouTube-nocookie or Vimeo player URLs. Pasted text is
inserted as plain text. **If you add new rich features, keep this sanitizer and the Markdown
serializer in sync.**

**Rich checklists in body:** `ul.rich-checklist > li[data-checked="true|false"]`; toggled by
clicking the first 30 px of the row and persisted in the HTML. This is separate from task checklist
`items` JSON. Markdown view writes `- [ ]` / `- [x]`.

**Tags helpers:** `normalizeTag` and `normalizeTags` at the top of `app.js`; keep using them for
both server data and entered input.

**Migration:** `pb_migrations/1797949071_notes_rich_tags_description.js` adds `description`, `tags`,
`body_format`; widens the tab values temporarily, rewrites personal/work rows to notes, then removes
the old values. Applied automatically at PocketBase startup. A fresh local DB gets all migrations;
a production deploy runs it on existing data. There is no offline data backfill for body HTML;
legacy conversion is lazy.

## 5. Local run and verification

Requirements: Docker (or a PocketBase v0.40.6 binary) and Node only for optional browser checks.

```bash
cp .env.example .env
# edit .env: set PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD
docker compose up -d
# http://127.0.0.1:8090
# http://127.0.0.1:8090/_/  -> create app login in Collections -> users
```

The public signup is intentionally disabled; create app users in the admin UI or with the
superuser API. Data lives in `./pb_data` for Compose. The Docker image serves `pb_public` via
`--publicDir=/pb_public` and applies `pb_migrations` automatically.

The previous agent used scratch Playwright scripts under `/tmp/nthn-pw` on the Mac; those are
**not part of the repo** and should not be assumed to exist on svlbox. No automated test suite is
committed. A useful acceptance pass is:

1. Sign in, confirm Notes/Tasks tabs and no Personal/Work tabs.
2. Create a note with title, description, tags, and rich body (headings/lists/inline bold).
3. Confirm the home card shows title/description/tags but not body; check tag filters and search.
4. Toggle **Markdown** view (eye), confirm read-only Markdown, toggle back.
5. Confirm the bottom bar appears only while a text field is focused (and hides in Markdown view) — in
   Notes it formats the body; in Tasks it also offers **Add item**.
6. Open a legacy Markdown record (`body_format` empty, `body` Markdown) and confirm headings/bold
   render in rich mode.
7. Create a task, add checklist items through the bottom bar, verify the card and server row.
8. Test offline create/edit/delete and reconnect if touching sync code.
9. After any static change, **bump `CACHE_VERSION` in `pb_public/sw.js`** and verify the live
   `/sw.js` has the new value. Icon changes also require bumping the `?v=2` icon URLs.
10. For live tests, create a temporary user via the superuser API, run checks, then delete the
    temp user. Never delete existing user notes/data.

Environment variables for production/test admin are in `.deploy.env` on the Mac (gitignored, mode
600). Use the safe-env helper so secrets never print:

```bash
"$HOME/.agents/skills/safe-env/scripts/env-safe.sh" run .deploy.env -- <command>
```

Do not put secrets in docs, commits, chat output, or test files.

## 6. Deployment

- host-now site name: `nthn`; repo `svliantiss/nthn`, branch `main`, container port `8090`.
- `Dockerfile` is self-contained (PocketBase image + static files + migrations). The persistent
  volume `nthn-data` is mounted at `/pb_data`; never delete it.
- Pushing `main` normally redeploys automatically (about a minute end-to-end), but the shared
  Dokploy host can queue builds behind unrelated apps. If the live cache version has not changed
  after a few minutes, trigger a host-now rebuild (`host-now deploy nthn`) and poll again. Don't
  touch other projects or run `host-now down`.
- **Verify the actual container version**, not just host-now/status:
  ```bash
  curl -fsS "https://nthn.host.abslm.nl/sw.js?cb=$(date +%s)" | grep -o 'notes-shell-v[0-9]*'
  curl -fsS "https://nthn.host.abslm.nl/?cb=$(date +%s)" | grep 'data-tab="notes"'
  ```
  The baseline is `notes-shell-v11`.
- `host-now` API key/token files live outside the repo (`~/.host-now/keys.json`, etc.); do not print
  them. App admin credentials live in `.deploy.env` on the Mac; ask the user for access if you need
  them in svlbox.
- Operations docs: `README.md` and the private `svlbox` repo README (remote sandbox setup). The
  app repo is separate from `svlbox`; don't commit app changes into the sandbox repo.

## 7. Current limitations / sharp edges

- **Repo layout:** `svliantiss/nthn` remains the canonical source and the host-now deploy source. A
  snapshot of the app plus this handoff is mirrored in the private `svliantiss/svlbox` repo under
  `nthn/`. Push code changes to `svliantiss/nthn` for deployment; refresh the `svlbox/nthn/` mirror
  if you need the private copy to match. The mirror contains no secrets.
- **No automated tests committed.** Browser/API checks were scratch scripts only.
- **Rich media insertion not exposed.** Legacy Markdown images/YouTube/Vimeo/direct video embeds are
  preserved and render inline; there is no current UI button to add new media from the rich
  editor. The Markdown view is read-only.
- **Phone “space space”** was not implemented as a separate gesture. The implemented behavior is
  Markdown markers followed by a single space; `**bold**` etc. trigger on the following space.
- **Rich body checklists** are pseudo-element circles; toggle is by clicking the left 30 px of the
  row. They are not keyboard-focusable and not the same model as Tasks' `items`.
- **Task checklist labels and titles/descriptions are plain text**; formatting applies to the
  body/context.
- **Tags** have no global rename/delete UI, no persistence of the selected filter, and filters
  apply per view. Search is scoped to the current view (and tag filter).
- **Installed PWA caches:** an already-installed Dock/Home Screen icon may keep its old image until
  removed and re-added; stack cache is versioned but favicon/OS caches are controlled by the OS.
- **Legacy conversion is lazy:** old Markdown rows remain `body_format` empty until opened/saved.
- **Local scratch files:** an untracked `harnessrouter-lessons.md` exists in the Mac working tree;
  it is not app code and must not be committed.
- **No home-level type switcher**: home has Notes/Tasks views only; in the editor you can still switch a
  record's type with the Notes/Tasks pills.

## 8. Conventions for the next agent

- No build step, no new runtime deps, no CDNs, no web fonts; vendor any library under
  `pb_public/vendor/` if truly needed. Keep the system font stack and monochrome dark styling.
- Keep changes minimal and clean; user iterates in short UI requests and expects live changes.
  Avoid long screenshot/verification loops unless a visual check is genuinely required.
- Use sentence-case, imperative commit messages. Keep `README.md` and this handoff current when
  behavior/schema changes.
- Schema changes go in a new `pb_migrations/<timestamp>_*.js`; never edit applied migrations on
  production. Static changes require a `sw.js` cache bump.
- Always run `node --check pb_public/app.js` and a local flow before pushing. Verify live `/sw.js`
  cache version after deploying. Do not delete production users, notes, or the `/pb_data` volume.
- If something fails on a shared host, read the build/deploy status first; don't retry destructive
  actions or touch unrelated apps.

## 9. Handoff checklist (agent in svlbox)

1. Clone `svliantiss/nthn` and check out `main`; read this file and `README.md`. If you are working
   only from the private sandbox repo, the same snapshot + handoff is at `svlbox/nthn/`.
2. Confirm the app baseline: live `/sw.js` = `notes-shell-v11`, git `main` includes `55e7f73`.
3. Run the acceptance pass in §5 locally if Docker/Node are available; otherwise use the live site
   with a temporary admin-created account and delete it afterward.
4. Ask the user before: changing repository visibility, managing production users/data, changing
   the deploy target, or adding dependencies/build steps.
5. When editing, follow the local acceptance test and live-version verification above.
