# Notes

A minimal offline-first notes and tasks PWA served by PocketBase.

- **App:** https://nthn.host.abslm.nl
- **Admin:** https://nthn.host.abslm.nl/_/
- **Code:** no bundler and no build step. Plain HTML/CSS/JS in `pb_public/`.

It works as a website, an iOS Home Screen app, a macOS Safari "Add to Dock" app, or inside a
[Pake](https://github.com/tw93/Pake) wrapper.

## What it does

- **Personal** and **Work** notes, shown as a card grid or a compact list. The icon toggle in the
  header switches layouts; the selected icon sits on a white circle.
- **Tasks** live in their own tab, not a separate page. A task is either a single checkbox row or a
  checklist with a progress ring; tapping the ring collapses or expands the checklist. Checklist
  items are bare circles with open text fields; checked items dim and gain a strikethrough.
- Tap the **+** button to add a note or task. Edits save as you type. The trash button deletes.
- **Markdown formatting and links** in note bodies and task context. Select text in the editor to
  show a compact formatting toolbar (bold, italic, strikethrough, inline code, link).
- **Editor toolbar** floats above the keyboard while writing with the Markdown formatting buttons;
  in Tasks it becomes a one-tap **Add item** checklist button.
- **Images and video embeds** in the rendered note preview: Markdown images, YouTube and Vimeo
  links, and direct video URLs. The eye button toggles between Markdown source and the preview.
- **Search** opens in the header and filters titles, bodies and checklist items across the current tab.
- Dark, monochrome, system-font UI. No web fonts or third-party CDN requests.
- **Account menu** in the header: **Settings** (signed-in email and note layout), **Export JSON**
  (downloads all notes currently on the device; works offline), and **Sign out**.
- Local cache and offline queue in IndexedDB, sync to PocketBase when online, and realtime updates
  between open devices.

### Formatting

Note bodies and task context are stored as plain text and rendered as Markdown; existing plain notes
keep working unchanged. Titles and checklist item labels stay plain text.

- Inline: `**bold**`, `*italic*`, `~~strikethrough~~`, `` `inline code` ``,
  `[label](https://example.com)` and bare `https://…` links.
- Blocks: `#` headings, `-` or `1.` lists, `>` quotes, horizontal rules and fenced code blocks.
- Images: `![alt](https://example.com/image.png)` on its own line, or an image URL ending in a common
  image extension (`.png`, `.jpg`, `.gif`, `.webp`, `.avif`, `.svg`, `.bmp`) on its own line.
- Video: a YouTube or Vimeo URL on its own line, or a direct `.mp4`, `.webm`, `.mov`, `.m4v` or
  `.ogv` URL.
- Selecting text in the editor opens the mini toolbar; `Cmd/Ctrl+B`, `I` and `K` also work. The eye
  button in the editor switches to the rendered preview and back, and the source text is kept as-is.
- Raw HTML is never rendered. Links allow only `http(s):` and `mailto:` URLs; images and video
  embeds allow only `http(s):` URLs.
- Images and embedded players load from their external hosts while the device is online. The offline
  cache stores the app shell and note text, not third-party media.

### Offline and sync

The service worker caches the app shell; PocketBase API and admin routes are never cached. Notes are
rendered from IndexedDB immediately, with or without a connection. Edits while offline are kept in a
coalesced per-device queue and replayed in order when the connection returns.

Each note carries a `client_updated` timestamp. When the same note changes on two devices, the edit
with the larger timestamp wins. Realtime events and a full list pull are merged with the same rule.
That is deliberately simple: this is a personal notes app, not a collaborative document editor, and
there is no history or merge beyond whole-note last-writer-wins.

The service worker and Home Screen installation need **HTTPS** (or `localhost` on the desktop).
Opening a plain LAN address such as `http://192.168.x.x:8090` on an iPhone will load the UI but not
give the reliable offline install. The hosted URL above is HTTPS; for local device testing use a TLS
proxy such as Tailscale Serve or Caddy.

## Run locally

Requires Docker.

```bash
cp .env.example .env
# edit .env: set PB_ADMIN_EMAIL and a long, unique PB_ADMIN_PASSWORD
docker compose up -d
```

Then:

1. Open <http://127.0.0.1:8090/>.
2. Open <http://127.0.0.1:8090/_/> and sign in with the admin values from `.env`. (If both are left
   empty, PocketBase asks you to create the first superuser on that page.)
3. Create your app login under **Collections → users → New record**. Account sign-up is disabled by
   a migration, so only a superuser can add users.

Data is stored in `./pb_data` and survives `docker compose` restarts. The image pinned in
`compose.yaml` is `ghcr.io/muchobien/pocketbase:0.40.6`; it runs `pocketbase serve` with
`--dir=/pb_data`, `--publicDir=/pb_public` and the migration directory from `pb_migrations/`.
`PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD` only bootstrap/update the superuser.

Install as an app:

- **iPhone / iPad:** Safari → Share → **Add to Home Screen**, then open it once while online.
- **Mac:** Safari → **File → Add to Dock**, or `pake https://nthn.host.abslm.nl --name Notes`.
- **Android/Chrome:** install from the address-bar install icon.

## Collection and access rules

Migrations create the `notes` collection and lock `users` sign-up. A fresh PocketBase applies them
automatically on startup.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | text, primary key | 15 lowercase letters/digits; generated by the client |
| `owner` | relation → `users` | required, one owner, deleted with the user |
| `tab` | select | `personal`, `work` or `tasks` |
| `title` | text | optional |
| `body` | text | optional |
| `items` | json | optional checklist: `[{ "text": "...", "done": false }]` |
| `done` | bool | single-task completion; false when `items` is non-empty |
| `client_updated` | number (integer) | client timestamp in ms; largest value wins on conflict |

Every rule on `notes` (`list`, `view`, `create`, `update`, `delete`) is:

```text
@request.auth.id != "" && owner = @request.auth.id
```

Users can read and change only their own notes. The `users` collection keeps PocketBase's per-user
rules, and its `createRule` is set to `null` by migration so public API sign-up is off.

## Hosting

`Dockerfile` is self-contained (PocketBase image + `pb_public` + `pb_migrations`); this repository is
deployed on host-now as a container and redeploys on push to its branch.

```bash
host-now web nthn <owner>/nthn --port 8090 \
  --env PB_ADMIN_EMAIL=... --env PB_ADMIN_PASSWORD=...
```

`host-now` serves the container behind HTTPS on port 443 and forwards to `8090`. Set the admin
environment values at creation time so the superuser exists, then create app users via `/_/` (or the
superuser API). Never commit real values; `.env`, `.env.local`, `.deploy.env` and `.host-now/` are
ignored.

PocketBase stores everything in `/pb_data`. The hosted deployment attaches a persistent volume named
`nthn-data` at `/pb_data`, so users and notes survive redeploys. `host-now` does not create app
volumes itself; attach an equivalent volume if you recreate the site, or use the backups below.

**Backups:** use **Export JSON** in the app for a portable copy of your notes. For a complete
PocketBase backup (including users), copy `pb_data/` from the host or use **Settings → Backups** in
the admin UI. Run your own backup before relying on any storage you have not tested.

## Pinned components

- PocketBase server image: `ghcr.io/muchobien/pocketbase:0.40.6` (PocketBase v0.40.6)
- PocketBase JavaScript SDK: `0.29.0` (vendored at `pb_public/vendor/pocketbase.es.mjs`)
- `idb-keyval`: `6.3.0` (vendored at `pb_public/vendor/idb-keyval.js`)

The app uses only the system font stack. Doto is intentionally not used.
