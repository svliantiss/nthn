import PocketBase from "./vendor/pocketbase.es.mjs";
import { get, set } from "./vendor/idb-keyval.js";

/* ------------------------------------------------------------------ */
/* Constants and tiny helpers                                          */
/* ------------------------------------------------------------------ */

const pb = new PocketBase("");
pb.autoCancellation(false);

const TABS = ["personal", "work", "tasks"];
const TAB_LABELS = { personal: "Personal", work: "Work", tasks: "Tasks" };
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const PREFS_KEY = "notes.prefs.v1";
const DRAFT_DELAY = 90;

const $ = (id) => document.getElementById(id);

const dom = {
  authView: $("auth-view"),
  authCopy: document.querySelector(".auth-copy"),
  signinForm: $("signin-form"),
  signinEmail: $("signin-email"),
  signinPassword: $("signin-password"),
  signinError: $("signin-error"),
  signinSubmit: $("signin-submit"),
  signinOffline: $("signin-offline"),
  appShell: $("app-shell"),
  topbar: document.querySelector(".topbar"),
  searchToggle: $("search-toggle"),
  searchBar: $("search-bar"),
  searchInput: $("search-input"),
  searchClear: $("search-clear"),
  viewToggle: $("view-toggle"),
  viewToggleBtns: Array.from(document.querySelectorAll(".view-toggle-btn")),
  accountWrap: $("account-menu-wrap"),
  accountBtn: $("account-btn"),
  accountMenu: $("account-menu"),
  accountEmail: $("account-email"),
  tabs: Array.from(document.querySelectorAll(".tab")),
  view: $("view"),
  fab: $("fab"),
  settingsBtn: $("settings-btn"),
  exportBtn: $("export-btn"),
  signoutBtn: $("signout-btn"),
  editorRoot: $("editor-root"),
  formatToolbar: $("format-toolbar"),
  settingsRoot: $("settings-root"),
  settingsClose: $("settings-close"),
  settingsEmail: $("settings-email"),
  settingsLayoutBtns: Array.from(document.querySelectorAll("[data-settings-layout]")),
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="m6 12.5 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CHECK_SVG_SMALL =
  '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="m6 12.5 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CHECKLIST_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="6" cy="7" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="6" cy="17" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M11.5 7h7.5M11.5 17h7.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

const PLUS_SVG =
  '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

const X_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

const EYE_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M2.8 12s3.3-6 9.2-6 9.2 6 9.2 6-3.3 6-9.2 6-9.2-6-9.2-6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

const PENCIL_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m4 20 4.2-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Zm9.8-12.8 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/* ------------------------------------------------------------------ */
/* Markdown rendering                                                  */
/* ------------------------------------------------------------------ */

const MD_IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const MD_VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v|ogv)$/i;

function normalizeMdUrl(raw, allowMailto = false) {
  let value = String(raw ?? "").trim();
  if (value.startsWith("<") && value.endsWith(">")) value = value.slice(1, -1).trim();
  if (!value) return "";
  if (value.startsWith("//")) value = `https:${value}`;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") return url.href;
      if (allowMailto && url.protocol === "mailto:") return url.href;
    } catch {
      return "";
    }
    return "";
  }
  if (allowMailto && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  if (/^(?:www\.)?[^\s/]+(?:\.[^\s/]+)+(?::\d+)?(?:[/?#]\S*)?$/i.test(value)) {
    try {
      return new URL(`https://${value}`).href;
    } catch {
      return "";
    }
  }
  return "";
}

function youtubeVideoId(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = parsed.pathname.split("/")[1] || "";
      return /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : "";
    }
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtube-nocookie.com"
    ) {
      let id = "";
      if (parsed.pathname === "/watch") id = parsed.searchParams.get("v") || "";
      else {
        const match = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
        if (match) id = match[1];
      }
      return /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : "";
    }
  } catch {
    /* fall through */
  }
  return "";
}

function vimeoVideoId(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host !== "vimeo.com" && host !== "player.vimeo.com") return "";
    const match = parsed.pathname.match(/\/(\d{5,})(?:\/|$)/);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}

function mediaForUrl(raw) {
  const url = normalizeMdUrl(raw);
  if (!url) return null;
  const youtube = youtubeVideoId(url);
  if (youtube) return { type: "video-embed", provider: "youtube", id: youtube, url };
  const vimeo = vimeoVideoId(url);
  if (vimeo) return { type: "video-embed", provider: "vimeo", id: vimeo, url };
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  if (MD_VIDEO_EXT_RE.test(pathname)) return { type: "video", url };
  if (MD_IMAGE_EXT_RE.test(pathname)) return { type: "image", url, alt: "" };
  return null;
}

function mediaBlockHtml(media) {
  if (media.type === "image") {
    return `<figure class="md-figure"><img class="md-image" src="${escapeHtml(media.url)}" alt="${escapeHtml(media.alt || "")}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>`;
  }
  if (media.type === "video") {
    return `<div class="md-video"><video controls playsinline preload="metadata" src="${escapeHtml(media.url)}"></video></div>`;
  }
  if (media.type === "video-embed" && media.provider === "youtube") {
    const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(media.id)}`;
    return `<div class="md-embed"><iframe src="${escapeHtml(src)}" title="YouTube video" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }
  if (media.type === "video-embed" && media.provider === "vimeo") {
    const src = `https://player.vimeo.com/video/${encodeURIComponent(media.id)}`;
    return `<div class="md-embed"><iframe src="${escapeHtml(src)}" title="Vimeo video" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`;
  }
  return "";
}

function standaloneMedia(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const image = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)$/.exec(trimmed);
  if (image) {
    const url = normalizeMdUrl(image[2]);
    return url ? { type: "image", url, alt: image[1] } : { type: "text", text: image[1] || "Image" };
  }
  if (/\s/.test(trimmed)) return null;
  return mediaForUrl(trimmed);
}

function trimUrlPunctuation(url) {
  let end = url.length;
  while (end > 1) {
    const char = url[end - 1];
    if (/[.,;:!?'"”’]/.test(char)) {
      end -= 1;
      continue;
    }
    if (char === ")" || char === "]") {
      const opens = (url.slice(0, end).match(char === ")" ? /\(/g : /\[/g) || []).length;
      const closes = (url.slice(0, end).match(char === ")" ? /\)/g : /\]/g) || []).length;
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return url.slice(0, end);
}

function renderInlineMarkdown(source, { allowLinks = true, allowMedia = true } = {}) {
  const text = String(source ?? "");
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const rest = text.slice(i);

    if (char === "`") {
      const code = /^`([^`\n]+)`/.exec(rest);
      if (code) {
        out += `<code>${escapeHtml(code[1])}</code>`;
        i += code[0].length;
        continue;
      }
    }

    if (char === "!" && text[i + 1] === "[") {
      const image = /^!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+["'][^"'\n]*["'])?\)/.exec(rest);
      if (image) {
        const url = normalizeMdUrl(image[2]);
        if (allowMedia && url) {
          out += `<img class="md-image" src="${escapeHtml(url)}" alt="${escapeHtml(image[1])}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
        } else {
          out += escapeHtml(image[1] || "Image");
        }
        i += image[0].length;
        continue;
      }
    }

    if (char === "[") {
      const link = /^\[([^\]\n]+)\]\(([^)\s]+)(?:\s+["'][^"'\n]*["'])?\)/.exec(rest);
      if (link) {
        const label = renderInlineMarkdown(link[1], { allowLinks: false, allowMedia: false });
        const url = normalizeMdUrl(link[2], true);
        if (allowLinks && url) {
          out += `<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
        } else {
          out += label;
        }
        i += link[0].length;
        continue;
      }
    }

    if (char === "*" || char === "_") {
      const previousIsWord = i > 0 && /[A-Za-z0-9_]/.test(text[i - 1]);
      const boldMarker = rest.startsWith("**") ? "**" : rest.startsWith("__") ? "__" : "";
      if (boldMarker && (boldMarker === "**" || !previousIsWord)) {
        const pattern = boldMarker === "**" ? /^\*\*(?=\S)([\s\S]*?\S)\*\*/ : /^__(?=\S)([\s\S]*?\S)__(?![A-Za-z0-9_])/;
        const bold = pattern.exec(rest);
        if (bold) {
          out += `<strong>${renderInlineMarkdown(bold[1], { allowLinks, allowMedia })}</strong>`;
          i += bold[0].length;
          continue;
        }
      }
      if (char === "_" ? !previousIsWord : true) {
        const pattern = char === "*" ? /^\*(?=\S)([^*\n]*?\S)\*(?!\*)/ : /^_(?=\S)([^_\n]*?\S)_(?![A-Za-z0-9_])/;
        const italic = pattern.exec(rest);
        if (italic) {
          out += `<em>${renderInlineMarkdown(italic[1], { allowLinks, allowMedia })}</em>`;
          i += italic[0].length;
          continue;
        }
      }
    }

    if (char === "~" && rest.startsWith("~~")) {
      const strike = /^~~(?=\S)([\s\S]*?\S)~~/.exec(rest);
      if (strike) {
        out += `<del>${renderInlineMarkdown(strike[1], { allowLinks, allowMedia })}</del>`;
        i += strike[0].length;
        continue;
      }
    }

    if ((char === "h" || char === "H") && /^https?:\/\//i.test(rest) && (i === 0 || /[\s([{]/.test(text[i - 1]))) {
      const bare = /^https?:\/\/[^\s<>]+/i.exec(rest);
      if (bare) {
        const urlText = trimUrlPunctuation(bare[0]);
        const url = normalizeMdUrl(urlText);
        if (allowLinks && url) {
          out += `<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(urlText)}</a>`;
        } else {
          out += escapeHtml(urlText);
        }
        i += urlText.length;
        continue;
      }
    }

    out += escapeHtml(char);
    i += 1;
  }
  return out;
}

function isMarkdownBlockStart(line) {
  const trimmed = line.trimStart();
  if (!trimmed) return false;
  if (/^(```|~~~)/.test(trimmed)) return true;
  if (/^#{1,6}\s+/.test(trimmed)) return true;
  if (/^([-*_])(?:\s*\1){2,}\s*$/.test(trimmed.trim())) return true;
  if (/^[-*+]\s+/.test(trimmed)) return true;
  if (/^\d+[.)]\s+/.test(trimmed)) return true;
  if (/^>\s?/.test(trimmed)) return true;
  return !!standaloneMedia(line);
}

function renderMarkdown(source) {
  const text = String(source ?? "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fence = /^\s{0,3}(```|~~~)/.exec(line);
    if (fence) {
      const marker = fence[1];
      const closing = new RegExp(`^\\s{0,3}${marker}\\s*$`);
      const code = [];
      i += 1;
      while (i < lines.length && !closing.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(`<pre class="md-code-block"><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.*\S)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }

    const media = standaloneMedia(line);
    if (media) {
      if (media.type === "text") out.push(`<p>${escapeHtml(media.text)}</p>`);
      else out.push(mediaBlockHtml(media));
      i += 1;
      continue;
    }

    if (/^\s{0,3}[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s{0,3}[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s{0,3}[-*+]\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\s{0,3}\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s{0,3}\d+[.)]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s{0,3}\d+[.)]\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const parts = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) {
        parts.push(renderInlineMarkdown(lines[i].replace(/^\s{0,3}>\s?/, "")));
        i += 1;
      }
      out.push(`<blockquote>${parts.join("<br>")}</blockquote>`);
      continue;
    }

    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !isMarkdownBlockStart(lines[i])) {
      paragraph.push(renderInlineMarkdown(lines[i]));
      i += 1;
    }
    if (paragraph.length) out.push(`<p>${paragraph.join("<br>")}</p>`);
    else {
      out.push(`<p>${renderInlineMarkdown(line)}</p>`);
      i += 1;
    }
  }

  return out.join("");
}

function renderCardPreview(source) {
  const lines = String(source ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let inFence = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (!trimmed) {
      out.push("");
      continue;
    }
    if (inFence) {
      out.push(escapeHtml(raw));
      continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(raw)) continue;
    const media = standaloneMedia(raw);
    if (media) {
      if (media.type === "image" || media.type === "text") out.push(escapeHtml(media.alt || media.text || "Image"));
      else if (media.type === "video" || media.type === "video-embed") out.push("Video");
      continue;
    }
    const cleaned = trimmed
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s?/, "")
      .replace(/^[-*+]\s+/, "• ")
      .replace(/^\d+[.)]\s+/, "");
    out.push(renderInlineMarkdown(cleaned, { allowLinks: false, allowMedia: false }));
  }
  while (out.length && out[0] === "") out.shift();
  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("<br>");
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let ui = loadPrefs();
let session = null; // { owner, gen, notes: Map, queue: [] }
let sessionSeq = 0;
let editor = null; // { id, isNew, draft, seenStamp }
let draftTimer = null;
let authTask = Promise.resolve();
let formatSelection = null; // { start, end } captured while the format toolbar is shown
let formatRaf = 0;
let formatSelecting = false;

let idbWriteChain = Promise.resolve();

function loadPrefs() {
  const fallback = { tab: "personal", layout: "grid", collapsed: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const tab = TABS.includes(raw.tab) ? raw.tab : fallback.tab;
    const layout = raw.layout === "list" ? "list" : "grid";
    const collapsed = Array.isArray(raw.collapsed) ? raw.collapsed.filter((id) => typeof id === "string") : [];
    return { tab, layout, collapsed: new Set(collapsed), searchOpen: false, query: "" };
  } catch {
    return { ...fallback, collapsed: new Set(), searchOpen: false, query: "" };
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ tab: ui.tab, layout: ui.layout, collapsed: [...ui.collapsed] }),
    );
  } catch {
    /* localStorage can be unavailable in private contexts; the UI still works. */
  }
}

function isCurrent(s) {
  return !!s && session === s;
}

/* ------------------------------------------------------------------ */
/* Data shapes                                                         */
/* ------------------------------------------------------------------ */

function makeId() {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  let id = "";
  for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length];
  return id;
}

function nextStamp(note) {
  return Math.max(Date.now(), (Number(note?.client_updated) || 0) + 1);
}

function cleanItems(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => ({
    text: typeof item?.text === "string" ? item.text : item?.text == null ? "" : String(item.text),
    done: !!item?.done,
  }));
}

function ownerIdOf(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return ownerIdOf(value[0]);
  if (value && typeof value === "object") return typeof value.id === "string" ? value.id : "";
  return "";
}

function normalizeRemote(raw, owner) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  const tab = TABS.includes(raw.tab) ? raw.tab : "personal";
  let items = cleanItems(raw.items);
  let done = !!raw.done;
  if (tab !== "tasks") {
    items = [];
    done = false;
  } else if (items.length) {
    done = false;
  }
  return {
    id: raw.id,
    owner: ownerIdOf(raw.owner) || owner,
    tab,
    title: typeof raw.title === "string" ? raw.title : raw.title == null ? "" : String(raw.title),
    body: typeof raw.body === "string" ? raw.body : raw.body == null ? "" : String(raw.body),
    items,
    done,
    client_updated: Number(raw.client_updated) || 0,
  };
}

function normalizeStored(raw, owner) {
  const note = normalizeRemote(raw, owner);
  if (!note) return null;
  if (note.owner !== owner) return null;
  note._order = Number(raw._order) || note.client_updated || Date.now();
  return note;
}

function normalizeQueue(raw, owner) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || item.owner !== owner) continue;
    if (typeof item.noteId !== "string" || !item.noteId) continue;
    if (item.op === "delete") {
      out.push({ op: "delete", noteId: item.noteId, owner, payload: null });
    } else if (item.op === "create" || item.op === "update") {
      if (!item.payload || typeof item.payload !== "object") continue;
      if (item.op === "create") {
        out.push({ op: "create", noteId: item.noteId, owner, payload: { ...item.payload, id: item.noteId, owner } });
      } else {
        const { id, owner: _ignored, ...payload } = item.payload;
        out.push({ op: "update", noteId: item.noteId, owner, payload });
      }
    }
  }
  return out;
}

function cloneItems(items) {
  return items.map((item) => ({ text: item.text, done: !!item.done }));
}

function makeUpdatePayload(note) {
  return {
    tab: note.tab,
    title: note.title,
    body: note.body,
    items: cloneItems(note.items),
    done: !!note.done,
    client_updated: note.client_updated,
  };
}

function makeCreatePayload(note) {
  return { id: note.id, owner: note.owner, ...makeUpdatePayload(note) };
}

function serializeNote(note) {
  return {
    id: note.id,
    owner: note.owner,
    tab: note.tab,
    title: note.title,
    body: note.body,
    items: cloneItems(note.items),
    done: !!note.done,
    client_updated: note.client_updated,
    _order: note._order,
  };
}

function serializeMutation(mutation) {
  return {
    op: mutation.op,
    noteId: mutation.noteId,
    owner: mutation.owner,
    payload: mutation.payload
      ? {
          ...mutation.payload,
          items: mutation.payload.items ? cloneItems(mutation.payload.items) : mutation.payload.items,
        }
      : null,
  };
}

function sameContent(a, b) {
  if (!a || !b) return false;
  if (a.tab !== b.tab || a.title !== b.title || a.body !== b.body) return false;
  if (a.tab === "tasks") {
    if (!!a.done !== !!b.done) return false;
    if (a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i += 1) {
      if (a.items[i].text !== b.items[i].text || !!a.items[i].done !== !!b.items[i].done) return false;
    }
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* IndexedDB persistence                                               */
/* ------------------------------------------------------------------ */

const notesKey = (owner) => `notes.v1.notes.${owner}`;
const queueKey = (owner) => `notes.v1.queue.${owner}`;

function saveState(s = session) {
  if (!s) return;
  // Work that finishes after sign-out (or after switching accounts) must not
  // overwrite the cache or queue of whoever is signed in now.
  if (session && session !== s) return;
  const owner = s.owner;
  const notes = [...s.notes.values()].map(serializeNote);
  const queue = s.queue.map(serializeMutation);
  idbWriteChain = idbWriteChain
    .catch(() => {})
    .then(() => Promise.all([set(notesKey(owner), notes), set(queueKey(owner), queue)]))
    .catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Rendering: header, tabs, notes, tasks                               */
/* ------------------------------------------------------------------ */

function renderChrome() {
  for (const button of dom.tabs) {
    const selected = button.dataset.tab === ui.tab;
    button.setAttribute("aria-selected", selected ? "true" : "false");
    button.tabIndex = selected ? 0 : -1;
  }
  dom.view.setAttribute("aria-labelledby", `tab-${ui.tab}`);
  dom.viewToggle.hidden = ui.tab === "tasks";
  for (const button of dom.viewToggleBtns) {
    button.setAttribute("aria-pressed", button.dataset.layout === ui.layout ? "true" : "false");
  }
  dom.fab.setAttribute("aria-label", ui.tab === "tasks" ? "Add task" : "Add note");
}

function renderTabs() {
  renderChrome();
  renderView();
}

function renderView() {
  if (!session) return;
  const query = ui.query.trim().toLowerCase();
  const notes = [...session.notes.values()];
  const inTab = notes.filter((note) => note.tab === ui.tab);
  const visible = inTab
    .filter((note) => {
      if (!query) return true;
      if (note.title.toLowerCase().includes(query)) return true;
      if (note.body.toLowerCase().includes(query)) return true;
      return note.items.some((item) => item.text.toLowerCase().includes(query));
    })
    .sort((a, b) => (b._order || 0) - (a._order || 0) || (b.client_updated || 0) - (a.client_updated || 0));

  if (ui.tab === "tasks") {
    dom.view.className = "view task-view";
    dom.view.innerHTML = visible.length ? visible.map(renderTaskCard).join("") : renderEmptyState(inTab.length, query);
    return;
  }

  dom.view.className = ui.layout === "list" ? "view list-view" : "view grid-view";
  dom.view.innerHTML = visible.length ? visible.map(renderNoteCard).join("") : renderEmptyState(inTab.length, query);
}

function renderNoteCard(note) {
  const untitled = note.title.trim() === "";
  const title = untitled ? "Untitled" : escapeHtml(note.title);
  const previewHtml = renderCardPreview(note.body);
  const preview = previewHtml ? `<span class="note-preview">${previewHtml}</span>` : "";
  return `<button class="note-card" type="button" data-action="open" data-id="${escapeHtml(note.id)}">
    <span class="note-title${untitled ? " is-untitled" : ""}">${title}</span>
    ${preview}
  </button>`;
}

function ringSvg(note) {
  const total = note.items.length;
  const done = note.items.reduce((count, item) => count + (item.done ? 1 : 0), 0);
  const circumference = 2 * Math.PI * 17;
  const offset = total ? circumference * (1 - done / total) : circumference;
  return `<svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">
    <circle class="ring-track" cx="22" cy="22" r="17"/>
    <circle class="ring-progress" cx="22" cy="22" r="17" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
    <path class="ring-chevron" d="M17.5 20.2 22 24.7l4.5-4.5"/>
  </svg>`;
}

function renderTaskCard(note) {
  const untitled = note.title.trim() === "";
  const titleClass = `task-open${untitled ? " is-untitled" : ""}`;
  const title = untitled ? "Untitled" : escapeHtml(note.title);
  const id = escapeHtml(note.id);

  if (note.items.length === 0) {
    const done = !!note.done;
    return `<article class="task-card task-single${done ? " is-done" : ""}">
      <button class="${titleClass}" type="button" data-action="open" data-id="${id}">${title}</button>
      <button class="task-check" type="button" role="checkbox" aria-checked="${done}" aria-label="${done ? "Mark task as not done" : "Mark task as done"}" data-action="toggle-done" data-id="${id}">
        <span class="task-check-ring">${CHECK_SVG}</span>
      </button>
    </article>`;
  }

  const collapsed = ui.collapsed.has(note.id);
  const doneCount = note.items.reduce((count, item) => count + (item.done ? 1 : 0), 0);
  const items = note.items
    .map((item, index) => {
      const text = item.text === "" ? "&nbsp;" : escapeHtml(item.text);
      const label = item.text.trim() ? item.text : "Blank checklist item";
      return `<button class="check-item" type="button" data-action="toggle-item" data-id="${id}" data-index="${index}" aria-pressed="${!!item.done}" aria-label="${escapeHtml(label)}">
        <span class="item-mark">${CHECK_SVG_SMALL}</span>
        <span class="item-text">${text}</span>
      </button>`;
    })
    .join("");

  return `<article class="task-card checklist-card${collapsed ? " is-collapsed" : ""}">
    <div class="checklist-head">
      <button class="${titleClass}" type="button" data-action="open" data-id="${id}">${title}</button>
      <button class="ring-btn" type="button" data-action="toggle-collapse" data-id="${id}" aria-expanded="${!collapsed}" aria-label="${collapsed ? "Expand checklist" : "Collapse checklist"}, ${doneCount} of ${note.items.length} complete">
        ${ringSvg(note)}
      </button>
    </div>
    <div class="checklist-items">${items}</div>
  </article>`;
}

function renderEmptyState(countInTab, query) {
  let title;
  let hint;
  if (query) {
    title = "No matches";
    hint = "Try another word or clear the filter.";
  } else if (ui.tab === "tasks") {
    title = "Nothing to do";
    hint = "Tap + to add a task.";
  } else {
    title = countInTab ? "Nothing here yet" : "No notes yet";
    hint = "Tap + to write your first one.";
  }
  return `<div class="empty"><p class="empty-title">${title}</p><p class="empty-hint">${hint}</p></div>`;
}

/* ------------------------------------------------------------------ */
/* Local edits                                                         */
/* ------------------------------------------------------------------ */

function findPendingEdit(s, noteId) {
  return s.queue.find((m) => m.noteId === noteId && (m.op === "create" || m.op === "update")) || null;
}

function hasPendingDelete(s, noteId) {
  return s.queue.some((m) => m.noteId === noteId && m.op === "delete");
}

function enqueueCreate(s, note) {
  s.queue.push({ op: "create", noteId: note.id, owner: s.owner, payload: makeCreatePayload(note) });
  saveState(s);
  requestSync({ s });
}

function enqueueUpdate(s, note, { sync = true } = {}) {
  const queue = s.queue;
  let index = -1;
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const mutation = queue[i];
    if (mutation.noteId !== note.id) continue;
    if (mutation.op === "delete") break;
    index = i;
    break;
  }
  const last = index >= 0 ? queue[index] : null;
  if (last && !last.inflight) {
    if (last.op === "create") {
      last.payload = { ...last.payload, ...makeUpdatePayload(note) };
    } else {
      last.payload = makeUpdatePayload(note);
    }
  } else {
    queue.push({ op: "update", noteId: note.id, owner: s.owner, payload: makeUpdatePayload(note) });
  }
  saveState(s);
  if (sync) requestSync({ s });
}

function enqueueDelete(s, note) {
  // A delete supersedes any still-queued updates. An in-flight mutation is left
  // alone so the server sees a consistent sequence (create, then delete).
  s.queue = s.queue.filter((m) => !(m.noteId === note.id && m.op === "update" && !m.inflight));
  if (!s.queue.some((m) => m.noteId === note.id && m.op === "delete")) {
    s.queue.push({ op: "delete", noteId: note.id, owner: s.owner, payload: null });
  }
  saveState(s);
  requestSync({ s });
}

function applyAndQueueUpdate(note, { sync = true } = {}) {
  note.client_updated = nextStamp(note);
  if (note.tab !== "tasks") {
    note.items = [];
    note.done = false;
  } else if (note.items.length) {
    note.done = false;
  }
  if (session) enqueueUpdate(session, note, { sync });
}

function createNote() {
  const s = session;
  if (!s) return;
  const now = Date.now();
  let id;
  do {
    id = makeId();
  } while (s.notes.has(id));
  const note = {
    id,
    owner: s.owner,
    tab: ui.tab,
    title: "",
    body: "",
    items: [],
    done: false,
    client_updated: now,
    _order: now,
  };
  s.notes.set(id, note);
  enqueueCreate(s, note);
  renderView();
  openEditor(id, { isNew: true });
}

function deleteNote(id) {
  const s = session;
  if (!s) return;
  const note = s.notes.get(id);
  if (!note) {
    if (editor?.id === id) closeEditorDom();
    return;
  }
  s.notes.delete(id);
  // Keep the delete queued even for a record that was only ever local: a
  // create that was already in flight may have reached the server, and a
  // queued create followed by a delete still ends in the right state.
  enqueueDelete(s, note);
  if (editor?.id === id) closeEditorDom();
  renderView();
}

function toggleDone(id) {
  const s = session;
  const note = s?.notes.get(id);
  if (!note || note.tab !== "tasks" || note.items.length) return;
  note.done = !note.done;
  applyAndQueueUpdate(note);
  renderView();
}

function toggleItem(id, index) {
  const s = session;
  const note = s?.notes.get(id);
  if (!note || note.tab !== "tasks" || !note.items[index]) return;
  note.items[index].done = !note.items[index].done;
  note.done = false;
  applyAndQueueUpdate(note);
  renderView();
}

function toggleCollapse(id) {
  if (ui.collapsed.has(id)) ui.collapsed.delete(id);
  else ui.collapsed.add(id);
  savePrefs();
  renderView();
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function draftFromNote(note) {
  return {
    tab: note.tab,
    title: note.title,
    body: note.body,
    items: cloneItems(note.items),
    done: !!note.done,
  };
}

function draftIsBlank(draft) {
  if (draft.title.trim() || draft.body.trim()) return false;
  if (draft.tab !== "tasks") return true;
  if (draft.items.some((item) => item.text.trim())) return false;
  // Empty checklist rows do not make a new task worth keeping.
  if (draft.items.length) return true;
  return !draft.done;
}

function editorKind(draft) {
  if (draft.tab !== "tasks") return "Note";
  return draft.items.length ? "Checklist" : "Task";
}

function editorTaskHtml(draft) {
  if (draft.tab !== "tasks") return "";
  if (draft.items.length === 0) {
    return `<div class="task-editor">
      <p class="task-editor-label">Single task</p>
      <div class="single-task-row">
        <span>Mark as done</span>
        <button class="item-toggle" type="button" role="checkbox" aria-checked="${!!draft.done}" aria-label="Mark task as done" data-action="editor-toggle-done">
          <span class="item-toggle-ring">${CHECK_SVG_SMALL}</span>
        </button>
      </div>
      <div class="editor-rule"></div>
      <button class="add-item-btn" type="button" data-action="editor-add-item">${PLUS_SVG}<span>Add checklist item</span></button>
    </div>`;
  }

  const rows = draft.items
    .map(
      (item, index) => `<div class="edit-item${item.done ? " is-done" : ""}">
        <button class="item-toggle" type="button" role="checkbox" aria-checked="${!!item.done}" aria-label="Toggle checklist item ${index + 1}" data-action="editor-toggle-item" data-index="${index}">
          <span class="item-toggle-ring">${CHECK_SVG_SMALL}</span>
        </button>
        <input class="edit-item-input" type="text" data-index="${index}" value="${escapeHtml(item.text)}" placeholder="Checklist item" aria-label="Checklist item ${index + 1}" autocomplete="off" enterkeyhint="done" />
        <button class="item-remove" type="button" data-action="editor-remove-item" data-index="${index}" aria-label="Remove checklist item ${index + 1}">${X_SVG}</button>
      </div>`,
    )
    .join("");

  return `<div class="task-editor">
    <p class="task-editor-label">Checklist</p>
    ${rows}
    <button class="add-item-btn" type="button" data-action="editor-add-item">${PLUS_SVG}<span>Add item</span></button>
  </div>`;
}

function editorAccessoryHtml(draft) {
  if (draft.tab === "tasks") {
    return `<div class="editor-accessory">
      <div class="editor-accessory-bar" role="toolbar" aria-label="Checklist">
        <button class="accessory-add" type="button" data-action="editor-add-item" aria-label="Add checklist item">
          ${CHECKLIST_ICON_SVG}<span>Add item</span>
        </button>
      </div>
    </div>`;
  }
  return `<div class="editor-accessory">
    <div class="editor-accessory-bar" role="toolbar" aria-label="Text formatting">
      <button class="format-btn" type="button" data-format="bold" aria-label="Bold" title="Bold">
        <span class="format-glyph" aria-hidden="true">B</span>
      </button>
      <button class="format-btn" type="button" data-format="italic" aria-label="Italic" title="Italic">
        <span class="format-glyph" aria-hidden="true">I</span>
      </button>
      <button class="format-btn" type="button" data-format="strike" aria-label="Strikethrough" title="Strikethrough">
        <span class="format-glyph" aria-hidden="true">S</span>
      </button>
      <button class="format-btn" type="button" data-format="code" aria-label="Inline code" title="Inline code">
        <span class="format-code" aria-hidden="true">&lt;/&gt;</span>
      </button>
      <button class="format-btn" type="button" data-format="link" aria-label="Add link" title="Add link">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M10.2 13.8a4 4 0 0 0 5.7 0l2.5-2.5a4 4 0 0 0-5.7-5.7l-1.2 1.2M13.8 10.2a4 4 0 0 0-5.7 0l-2.5 2.5a4 4 0 0 0 5.7 5.7l1.2-1.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
        </svg>
      </button>
    </div>
  </div>`;
}

function renderEditor({ focus = null } = {}) {
  if (!editor) return;
  hideFormatToolbar();
  const draft = editor.draft;
  const isPreview = editor.mode === "preview";
  const hasAccessory = !isPreview;
  const tabButtons = TABS.map(
    (tab) =>
      `<button class="editor-tab" type="button" data-editor-tab="${tab}" aria-pressed="${draft.tab === tab}">${TAB_LABELS[tab]}</button>`,
  ).join("");
  const bodyPlaceholder = draft.tab === "tasks" ? "Add context (optional)…" : "Start writing…";
  const bodyHtml = isPreview
    ? `<div class="editor-preview markdown-body" id="editor-preview">${
        draft.body.trim()
          ? renderMarkdown(draft.body)
          : '<p class="editor-preview-empty">Nothing to preview yet.</p>'
      }</div>`
    : `<textarea class="editor-body" id="editor-body" placeholder="${bodyPlaceholder}" aria-label="Body" spellcheck="true">${escapeHtml(draft.body)}</textarea>`;

  const isEntering = !dom.editorRoot.querySelector(".editor");
  dom.editorRoot.innerHTML = `<div class="editor${draft.tab === "tasks" ? " task-mode" : ""}${hasAccessory ? " has-accessory" : ""}${isEntering ? " is-entering" : ""}" role="dialog" aria-modal="true" aria-label="Edit ${editorKind(draft).toLowerCase()}">
    <div class="editor-inner">
      <div class="editor-top">
        <button class="icon-btn" type="button" id="editor-close" aria-label="Close editor">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
        <span class="editor-kind">${editorKind(draft)}</span>
        <div class="editor-actions">
          <button class="icon-btn editor-mode" type="button" id="editor-mode" aria-label="${isPreview ? "Edit" : "Preview"}" title="${isPreview ? "Edit" : "Preview"}">
            ${isPreview ? PENCIL_SVG : EYE_SVG}
          </button>
          <button class="icon-btn editor-delete" type="button" id="editor-delete" aria-label="Delete ${editorKind(draft).toLowerCase()}">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 7h14M10 7V5.5A1.5 1.5 0 0 1 11.5 4h1A1.5 1.5 0 0 1 14 5.5V7m-7 0 .8 11.1A1.5 1.5 0 0 0 9.3 19.5h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7M10 10.5v5M14 10.5v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>
      <input class="editor-title" id="editor-title" type="text" value="${escapeHtml(draft.title)}" placeholder="Title" aria-label="Title" autocomplete="off" enterkeyhint="done" />
      <div class="editor-tabs" role="group" aria-label="Note type">${tabButtons}</div>
      ${bodyHtml}
      ${editorTaskHtml(draft)}
      ${
        isPreview
          ? ""
          : '<p class="editor-hint">Markdown · <code>![alt](image-url)</code> for images · a YouTube, Vimeo or video URL on its own line embeds.</p>'
      }
    </div>
    ${hasAccessory ? editorAccessoryHtml(draft) : ""}
  </div>`;

  document.body.classList.add("editor-open");
  autoGrowBody();
  syncKeyboardInset();
  syncEditorAccessory();

  if (!focus) return;
  const target =
    focus === "title"
      ? $("editor-title")
      : focus === "body"
        ? $("editor-body")
        : focus === "add"
          ? dom.editorRoot.querySelector('[data-action="editor-add-item"]')
          : typeof focus === "string" && focus.startsWith("item:")
            ? dom.editorRoot.querySelector(`.edit-item-input[data-index="${Number(focus.slice(5))}"]`)
            : null;
  if (target) {
    target.focus({ preventScroll: true });
    if (
      typeof target.setSelectionRange === "function" &&
      (target.id === "editor-body" || (target.tagName === "INPUT" && target.type === "text"))
    ) {
      const end = target.value.length;
      try {
        target.setSelectionRange(end, end);
      } catch {
        /* some input types disallow selection ranges */
      }
    }
  }
  syncEditorAccessory();
}

function autoGrowBody() {
  const element = $("editor-body");
  if (!element) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight}px`;
}

function syncKeyboardInset() {
  const viewport = window.visualViewport;
  const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  document.documentElement.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
  document.documentElement.classList.toggle("keyboard-open", inset > 80);
}

function syncEditorAccessory() {
  const accessory = dom.editorRoot.querySelector(".editor-accessory");
  if (!accessory) return;
  if (!accessory.querySelector("[data-format]")) {
    accessory.hidden = false;
    return;
  }
  const active = document.activeElement;
  accessory.hidden = !(active && (active.id === "editor-body" || accessory.contains(active)));
}

function hideFormatToolbar() {
  if (dom.formatToolbar) {
    dom.formatToolbar.hidden = true;
    dom.formatToolbar.style.visibility = "";
  }
  formatSelection = null;
}

function scheduleFormatToolbar() {
  if (formatRaf) cancelAnimationFrame(formatRaf);
  formatRaf = requestAnimationFrame(() => {
    formatRaf = 0;
    updateFormatToolbar();
  });
}

function selectionClientRects(textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start == null || end == null || start === end) return null;
  const rect = textarea.getBoundingClientRect();
  if (!rect.width) return null;
  const style = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  const props = [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "fontVariant",
    "fontKerning",
    "letterSpacing",
    "lineHeight",
    "textAlign",
    "textIndent",
    "textTransform",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "boxSizing",
  ];
  for (const prop of props) mirror.style[prop] = style[prop];
  mirror.style.position = "fixed";
  mirror.style.left = `${rect.left}px`;
  mirror.style.top = `${rect.top - textarea.scrollTop}px`;
  mirror.style.width = `${rect.width}px`;
  mirror.style.height = "auto";
  mirror.style.margin = "0";
  mirror.style.borderStyle = "solid";
  mirror.style.borderColor = "transparent";
  mirror.style.background = "transparent";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = "break-word";
  mirror.appendChild(document.createTextNode(textarea.value.slice(0, start)));
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(start, end);
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  let rects;
  try {
    rects = Array.from(marker.getClientRects());
  } finally {
    mirror.remove();
  }
  if (!rects.length) return null;
  return { first: rects[0], last: rects[rects.length - 1] };
}

function updateFormatToolbar() {
  const toolbar = dom.formatToolbar;
  if (!toolbar) return;
  if (formatSelecting) {
    if (!toolbar.hidden) hideFormatToolbar();
    return;
  }
  const body = $("editor-body");
  if (!editor || editor.mode === "preview" || !body) {
    hideFormatToolbar();
    return;
  }
  if (document.activeElement && toolbar.contains(document.activeElement)) return;
  if (document.activeElement !== body) {
    hideFormatToolbar();
    return;
  }
  const start = body.selectionStart;
  const end = body.selectionEnd;
  if (start == null || end == null || start === end) {
    hideFormatToolbar();
    return;
  }
  const selection = selectionClientRects(body);
  if (!selection) {
    hideFormatToolbar();
    return;
  }
  formatSelection = { start, end };
  toolbar.hidden = false;
  toolbar.style.visibility = "hidden";
  const toolbarWidth = toolbar.offsetWidth;
  const toolbarHeight = toolbar.offsetHeight;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  let left = selection.first.left + selection.first.width / 2 - toolbarWidth / 2;
  left = Math.max(8, Math.min(viewportWidth - toolbarWidth - 8, left));
  let top = selection.first.top - toolbarHeight - 10;
  if (top < 8) top = selection.last.bottom + 10;
  top = Math.max(8, Math.min(viewportHeight - toolbarHeight - 8, top));
  toolbar.style.left = `${Math.round(left)}px`;
  toolbar.style.top = `${Math.round(top)}px`;
  toolbar.style.visibility = "visible";
}

function isWrappedByMarker(value, start, end, marker) {
  if (start < marker.length || end + marker.length > value.length) return false;
  if (value.slice(start - marker.length, start) !== marker) return false;
  if (value.slice(end, end + marker.length) !== marker) return false;
  const unit = marker[0];
  if (unit === "*" || unit === "_" || unit === "~" || unit === "`") {
    if (value[start - marker.length - 1] === unit) return false;
    if (value[end + marker.length] === unit) return false;
  }
  return true;
}

function applyFormat(kind, { insertAtCursor = false } = {}) {
  if (!editor) return;
  const body = $("editor-body");
  if (!body || editor.mode === "preview") return;
  const value = body.value;
  let start = body.selectionStart;
  let end = body.selectionEnd;
  if ((start == null || end == null || start === end) && formatSelection) {
    start = formatSelection.start;
    end = formatSelection.end;
  }
  if (start == null || end == null) return;
  start = Math.max(0, Math.min(start, value.length));
  end = Math.max(start, Math.min(end, value.length));
  const markers = { bold: "**", italic: "*", strike: "~~", code: "`" };

  if (start === end) {
    if (!insertAtCursor) return;
    if (kind === "link") {
      const insertion = "[text](https://)";
      body.value = value.slice(0, start) + insertion + value.slice(end);
      body.focus({ preventScroll: true });
      body.setSelectionRange(start + 1, start + 5);
      body.dispatchEvent(new Event("input", { bubbles: true }));
      scheduleFormatToolbar();
      return;
    }
    const marker = markers[kind];
    if (!marker) return;
    body.value = value.slice(0, start) + marker + marker + value.slice(end);
    body.focus({ preventScroll: true });
    body.setSelectionRange(start + marker.length, start + marker.length);
    body.dispatchEvent(new Event("input", { bubbles: true }));
    scheduleFormatToolbar();
    return;
  }

  const selected = value.slice(start, end);

  if (kind === "link") {
    const replacement = `[${selected}](https://)`;
    body.value = value.slice(0, start) + replacement + value.slice(end);
    const urlStart = start + selected.length + 3;
    const urlEnd = urlStart + "https://".length;
    body.focus({ preventScroll: true });
    body.setSelectionRange(urlStart, urlEnd);
    body.dispatchEvent(new Event("input", { bubbles: true }));
    scheduleFormatToolbar();
    return;
  }

  const marker = markers[kind];
  if (!marker) return;

  let lead = 0;
  while (lead < selected.length && /\s/.test(selected[lead])) lead += 1;
  let trail = 0;
  while (trail < selected.length - lead && /\s/.test(selected[selected.length - 1 - trail])) trail += 1;
  const core = selected.slice(lead, selected.length - trail);
  if (!core) return;
  const coreStart = start + lead;
  const coreEnd = end - trail;

  let nextValue;
  let nextStart;
  let nextEnd;
  if (core.length > marker.length * 2 && core.startsWith(marker) && core.endsWith(marker)) {
    const inner = core.slice(marker.length, -marker.length);
    nextValue = value.slice(0, coreStart) + inner + value.slice(coreEnd);
    nextStart = coreStart;
    nextEnd = coreStart + inner.length;
  } else if (isWrappedByMarker(value, coreStart, coreEnd, marker)) {
    nextValue = value.slice(0, coreStart - marker.length) + core + value.slice(coreEnd + marker.length);
    nextStart = coreStart - marker.length;
    nextEnd = coreEnd - marker.length;
  } else {
    nextValue = value.slice(0, coreStart) + marker + core + marker + value.slice(coreEnd);
    nextStart = coreStart + marker.length;
    nextEnd = coreEnd + marker.length;
  }
  body.value = nextValue;
  body.focus({ preventScroll: true });
  body.setSelectionRange(nextStart, nextEnd);
  body.dispatchEvent(new Event("input", { bubbles: true }));
  scheduleFormatToolbar();
}

function openEditor(id, { isNew = false } = {}) {
  const note = session?.notes.get(id);
  if (!note) return;
  clearTimeout(draftTimer);
  draftTimer = null;
  editor = { id, isNew, mode: "write", draft: draftFromNote(note), seenStamp: note.client_updated };
  renderEditor({ focus: isNew ? "title" : null });
}

function syncDraftFromInputs() {
  if (!editor) return;
  const title = $("editor-title");
  const body = $("editor-body");
  if (title) editor.draft.title = title.value;
  if (body) editor.draft.body = body.value;
  for (const input of dom.editorRoot.querySelectorAll(".edit-item-input")) {
    const index = Number(input.dataset.index);
    if (editor.draft.items[index]) editor.draft.items[index].text = input.value;
  }
}

function scheduleDraftSave() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    draftTimer = null;
    commitDraftNow();
  }, DRAFT_DELAY);
}

function commitDraftNow({ prune = false } = {}) {
  if (!editor || !session) return false;
  syncDraftFromInputs();
  const draft = editor.draft;
  const note = session.notes.get(editor.id);
  if (!note) return false;

  if (draft.tab === "tasks" && draft.items.length && draft.items.every((item) => item.text.trim() === "")) {
    if (prune) {
      draft.items = [];
      draft.done = false;
    }
  }

  const next = {
    tab: draft.tab,
    title: draft.title,
    body: draft.body,
    items: draft.tab === "tasks" ? cloneItems(draft.items) : [],
    done: draft.tab === "tasks" && draft.items.length === 0 ? !!draft.done : false,
  };
  if (sameContent(note, next)) return false;

  note.tab = next.tab;
  note.title = next.title;
  note.body = next.body;
  note.items = next.items;
  note.done = next.done;
  note.client_updated = nextStamp(note);
  editor.draft = { ...next, items: cloneItems(next.items) };
  editor.seenStamp = note.client_updated;
  // The DOM still holds the user's text; only the tracked draft is refreshed.
  enqueueUpdate(session, note);
  renderView();
  return true;
}

function closeEditorDom() {
  clearTimeout(draftTimer);
  draftTimer = null;
  editor = null;
  hideFormatToolbar();
  dom.editorRoot.innerHTML = "";
  document.body.classList.remove("editor-open");
}

function closeEditor({ discardNew = true } = {}) {
  if (!editor) return;
  clearTimeout(draftTimer);
  draftTimer = null;
  syncDraftFromInputs();

  if (discardNew && editor.isNew && draftIsBlank(editor.draft)) {
    const id = editor.id;
    closeEditorDom();
    deleteNote(id);
    return;
  }

  commitDraftNow({ prune: true });
  closeEditorDom();
  renderView();
}

function deleteFromEditor() {
  if (!editor || !session) return;
  const kind = editorKind(editor.draft).toLowerCase();
  if (!window.confirm(`Delete this ${kind}? This can't be undone.`)) return;
  deleteNote(editor.id);
}

function toggleEditorMode() {
  if (!editor) return;
  syncDraftFromInputs();
  editor.mode = editor.mode === "preview" ? "write" : "preview";
  hideFormatToolbar();
  renderEditor({ focus: editor.mode === "write" ? "body" : null });
}

function switchEditorTab(tab) {
  if (!editor || !TABS.includes(tab) || editor.draft.tab === tab) return;
  syncDraftFromInputs();
  // Persist the previous type before changing shape.
  commitDraftNow();
  editor.draft.tab = tab;
  if (tab !== "tasks") {
    editor.draft.items = [];
    editor.draft.done = false;
  } else {
    editor.draft.items = [];
    editor.draft.done = false;
  }
  commitDraftNow();
  renderEditor();
  renderChromeAndView();
}

function renderChromeAndView() {
  renderChrome();
  renderView();
}

function refreshEditorIfStale() {
  if (!editor || !session) return;
  const note = session.notes.get(editor.id);
  if (!note) {
    closeEditorDom();
    return;
  }
  if (note.client_updated === editor.seenStamp) return;
  editor.draft = draftFromNote(note);
  editor.seenStamp = note.client_updated;
  renderEditor();
}

/* ------------------------------------------------------------------ */
/* Sync: flush the queue, pull, reconcile, realtime                    */
/* ------------------------------------------------------------------ */

function errStatus(error) {
  return Number(error?.status) || 0;
}

function isRetriable(error) {
  const status = errStatus(error);
  return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
}

function removeMutation(s, mutation) {
  const index = s.queue.indexOf(mutation);
  if (index >= 0) s.queue.splice(index, 1);
}

function dropPendingEdits(s, noteId) {
  s.queue = s.queue.filter((m) => !(m.noteId === noteId && (m.op === "create" || m.op === "update")));
}

function dropAllPending(s, noteId) {
  s.queue = s.queue.filter((m) => m.noteId !== noteId);
}

function setNoteFromRemote(s, noteId, remote) {
  if (hasPendingDelete(s, noteId) && !s.notes.has(noteId)) return;
  const existing = s.notes.get(noteId);
  s.notes.set(noteId, { ...remote, _order: existing?._order ?? remote.client_updated ?? Date.now() });
}

function afterRemoteApplied(s) {
  saveState(s);
  if (!isCurrent(s)) return;
  renderView();
  refreshEditorIfStale();
}

async function flushQueue(s) {
  let guard = 0;
  while (isCurrent(s) && s.queue.length) {
    guard += 1;
    if (guard > 5000) return false;
    const mutation = s.queue[0];
    mutation.inflight = true;
    let repeat = false;
    try {
      if (mutation.op === "create") {
        try {
          await pb.collection("notes").create(mutation.payload);
          removeMutation(s, mutation);
          saveState(s);
        } catch (error) {
          const status = errStatus(error);
          if (status !== 400 && status !== 409) throw error;
          let existing = null;
          try {
            existing = await pb.collection("notes").getOne(mutation.noteId);
          } catch (lookupError) {
            if (errStatus(lookupError) !== 404) throw lookupError;
          }
          if (!existing) return false;
          const remote = normalizeRemote(existing, s.owner);
          const local = s.notes.get(mutation.noteId);
          const localStamp = local?.client_updated ?? 0;

          if (remote && remote.owner === s.owner) {
            if (remote.client_updated > localStamp) {
              dropPendingEdits(s, mutation.noteId);
              setNoteFromRemote(s, mutation.noteId, remote);
              afterRemoteApplied(s);
            } else if (local && remote.client_updated === local.client_updated && sameContent(local, remote)) {
              removeMutation(s, mutation);
              saveState(s);
            } else {
              removeMutation(s, mutation);
              const payloadBase = local
                ? makeUpdatePayload(local)
                : {
                    tab: mutation.payload.tab,
                    title: mutation.payload.title,
                    body: mutation.payload.body,
                    items: cleanItems(mutation.payload.items),
                    done: !!mutation.payload.done,
                    client_updated: mutation.payload.client_updated,
                  };
              s.queue.unshift({ op: "update", noteId: mutation.noteId, owner: s.owner, payload: payloadBase });
              saveState(s);
            }
          } else {
            return false;
          }
        }
      } else if (mutation.op === "update") {
        let current = null;
        try {
          current = await pb.collection("notes").getOne(mutation.noteId);
        } catch (error) {
          if (errStatus(error) !== 404) throw error;
        }

        if (!current) {
          // The record vanished remotely while an offline edit was newer.
          // Keep the edit by turning it into a create with the same id.
          mutation.op = "create";
          mutation.payload = { id: mutation.noteId, owner: s.owner, ...mutation.payload };
          repeat = true;
        } else {
          const remote = normalizeRemote(current, s.owner);
          const local = s.notes.get(mutation.noteId);
          if (remote && remote.owner === s.owner) {
            if (remote.client_updated > mutation.payload.client_updated) {
              const localStamp = local?.client_updated ?? 0;
              if (remote.client_updated > localStamp) {
                dropPendingEdits(s, mutation.noteId);
                setNoteFromRemote(s, mutation.noteId, remote);
                afterRemoteApplied(s);
              } else {
                removeMutation(s, mutation);
                saveState(s);
              }
            } else if (
              remote.client_updated === mutation.payload.client_updated &&
              local &&
              sameContent(local, remote)
            ) {
              // A previous request landed but its response was lost.
              removeMutation(s, mutation);
              saveState(s);
            } else {
              await pb.collection("notes").update(mutation.noteId, mutation.payload);
              removeMutation(s, mutation);
              saveState(s);
            }
          } else {
            await pb.collection("notes").update(mutation.noteId, mutation.payload);
            removeMutation(s, mutation);
            saveState(s);
          }
        }
      } else if (mutation.op === "delete") {
        try {
          await pb.collection("notes").delete(mutation.noteId);
        } catch (error) {
          if (errStatus(error) !== 404) throw error;
        }
        removeMutation(s, mutation);
        saveState(s);
      } else {
        removeMutation(s, mutation);
        saveState(s);
      }
    } catch (error) {
      mutation.inflight = false;
      return false;
    } finally {
      mutation.inflight = false;
    }
    if (repeat) {
      saveState(s);
      continue;
    }
  }
  return true;
}

function reconcileRemote(s, rawRecords) {
  const remoteById = new Map();
  for (const raw of rawRecords) {
    const remote = normalizeRemote(raw, s.owner);
    if (remote && remote.owner === s.owner) remoteById.set(remote.id, remote);
  }

  let changed = false;
  let needsAnotherSync = false;

  for (const [id, remote] of remoteById) {
    if (hasPendingDelete(s, id)) continue;
    const local = s.notes.get(id);
    const pending = findPendingEdit(s, id);

    if (pending) {
      if (!local) {
        dropPendingEdits(s, id);
        setNoteFromRemote(s, id, remote);
        changed = true;
      } else if (remote.client_updated > local.client_updated) {
        dropPendingEdits(s, id);
        setNoteFromRemote(s, id, remote);
        changed = true;
      } else if (remote.client_updated === local.client_updated && sameContent(local, remote)) {
        // The server already has exactly this version; the queue entry is stale.
        s.queue = s.queue.filter((m) => m !== pending);
        changed = true;
      }
      // remote older, or equal with different content: keep the local edit queued.
      continue;
    }

    if (!local) {
      setNoteFromRemote(s, id, remote);
      changed = true;
    } else if (remote.client_updated > local.client_updated) {
      setNoteFromRemote(s, id, remote);
      changed = true;
    } else if (remote.client_updated < local.client_updated) {
      // Local cache is ahead with no queued mutation (for example after an
      // older backup restore). Re-queue it so the server catches up.
      enqueueUpdate(s, local, { sync: false });
      needsAnotherSync = true;
    }
  }

  for (const [id] of [...s.notes]) {
    if (remoteById.has(id)) continue;
    if (findPendingEdit(s, id) || hasPendingDelete(s, id)) continue;
    s.notes.delete(id);
    changed = true;
    if (editor?.id === id) closeEditorDom();
  }

  if (changed) afterRemoteApplied(s);
  if (needsAnotherSync) requestSync({ s });
}

async function pullRemote(s) {
  commitDraftNow();
  const records = await pb.collection("notes").getFullList({ sort: "client_updated" });
  if (!isCurrent(s)) return false;
  reconcileRemote(s, records);
  if (s.queue.length) s.queued = true;
  return true;
}

async function syncOnce(s) {
  commitDraftNow();
  const flushed = await flushQueue(s);
  if (!isCurrent(s) || !flushed) return false;
  return pullRemote(s);
}

async function runSync(s) {
  if (s.syncing || !isCurrent(s)) return;
  if (!navigator.onLine) {
    s.queued = true;
    return;
  }
  s.syncing = true;
  s.queued = false;
  let ok = false;
  try {
    ok = await syncOnce(s);
  } catch {
    ok = false;
  } finally {
    s.syncing = false;
  }

  if (!isCurrent(s)) return;

  if (ok) {
    s.retryDelay = 1000;
    if (s.retryTimer) clearTimeout(s.retryTimer);
    s.retryTimer = null;
    if (s.queued) {
      s.queued = false;
      requestSync({ s });
    }
    return;
  }

  if (navigator.onLine) {
    s.queued = false;
    if (!s.retryTimer) {
      s.retryTimer = setTimeout(() => {
        s.retryTimer = null;
        if (!isCurrent(s)) return;
        if (navigator.onLine) void runSync(s);
        else s.queued = true;
      }, s.retryDelay);
      s.retryDelay = Math.min(s.retryDelay * 2, 30000);
    }
  } else {
    s.queued = true;
  }
}

function requestSync({ s = session, now = false } = {}) {
  if (!isCurrent(s)) return;
  if (!navigator.onLine) {
    s.queued = true;
    return;
  }
  if (s.syncing) {
    s.queued = true;
    return;
  }
  if (s.retryTimer && !now) return;
  if (now) {
    clearTimeout(s.retryTimer);
    s.retryTimer = null;
    s.retryDelay = 1000;
  }
  void runSync(s);
}

function clearRealtime(s) {
  if (!s) return;
  if (s.realtimeRetry) clearTimeout(s.realtimeRetry);
  s.realtimeRetry = null;
  if (typeof s.realtimeUnsub === "function") {
    try {
      s.realtimeUnsub();
    } catch {
      /* the connection may already be closed */
    }
  }
  s.realtimeUnsub = null;
}

async function ensureRealtime(s = session) {
  if (!isCurrent(s) || s.realtimeUnsub || s.realtimeStarting || !navigator.onLine) return;
  s.realtimeStarting = true;
  try {
    const unsubscribe = await pb.collection("notes").subscribe("*", onRealtimeEvent);
    if (!isCurrent(s)) {
      try {
        if (typeof unsubscribe === "function") unsubscribe();
      } catch {
        /* ignore */
      }
      return;
    }
    s.realtimeUnsub = typeof unsubscribe === "function" ? unsubscribe : null;
  } catch {
    if (isCurrent(s) && navigator.onLine) {
      if (s.realtimeRetry) clearTimeout(s.realtimeRetry);
      s.realtimeRetry = setTimeout(() => {
        s.realtimeRetry = null;
        if (isCurrent(s)) void ensureRealtime(s);
      }, 3000);
    }
  } finally {
    s.realtimeStarting = false;
  }
}

function onRealtimeEvent(event) {
  const s = session;
  if (!s || !event?.record) return;
  // A sync in progress will pull the same truth at the end; do not race it.
  if (s.syncing) {
    s.queued = true;
    return;
  }

  const id = event.record.id;
  if (typeof id !== "string") return;

  if (event.action === "delete") {
    if (!s.notes.has(id) && !s.queue.some((m) => m.noteId === id)) return;
    s.notes.delete(id);
    dropAllPending(s, id);
    saveState(s);
    if (editor?.id === id) closeEditorDom();
    renderView();
    requestSync({ s });
    return;
  }

  const remote = normalizeRemote(event.record, s.owner);
  if (!remote || remote.owner !== s.owner) return;
  if (hasPendingDelete(s, id)) return;

  const local = s.notes.get(id);
  const pending = findPendingEdit(s, id);
  let changed = false;

  if (pending) {
    if (local && remote.client_updated > local.client_updated) {
      dropPendingEdits(s, id);
      setNoteFromRemote(s, id, remote);
      changed = true;
    } else if (!local) {
      dropPendingEdits(s, id);
      setNoteFromRemote(s, id, remote);
      changed = true;
    }
  } else if (local) {
    if (remote.client_updated > local.client_updated) {
      setNoteFromRemote(s, id, remote);
      changed = true;
    } else if (remote.client_updated < local.client_updated) {
      enqueueUpdate(s, local, { sync: false });
    }
  } else {
    setNoteFromRemote(s, id, remote);
    changed = true;
  }

  if (changed) afterRemoteApplied(s);
  requestSync({ s, now: true });
}

/* ------------------------------------------------------------------ */
/* Auth and session lifecycle                                          */
/* ------------------------------------------------------------------ */

function authUser() {
  const record = pb.authStore.record;
  if (!record || typeof record.id !== "string" || !record.id || !pb.authStore.token) return null;
  if (record.collectionName && record.collectionName !== "users") return null;
  return record;
}

function teardownSession() {
  const old = session;
  if (editor) {
    // Capture the last few keystrokes before the session disappears.
    if (old) commitDraftNow();
    closeEditorDom();
  }
  setAccountMenuOpen(false);
  setSettingsOpen(false);
  sessionSeq += 1;
  if (old) {
    clearRealtime(old);
    if (old.retryTimer) clearTimeout(old.retryTimer);
    old.retryTimer = null;
  }
  session = null;
}

async function startSession(owner) {
  teardownSession();
  const generation = ++sessionSeq;
  let storedNotes = [];
  let storedQueue = [];
  try {
    const loaded = await Promise.all([get(notesKey(owner)), get(queueKey(owner))]);
    storedNotes = Array.isArray(loaded[0]) ? loaded[0] : [];
    storedQueue = Array.isArray(loaded[1]) ? loaded[1] : [];
  } catch {
    storedNotes = [];
    storedQueue = [];
  }
  if (generation !== sessionSeq || authUser()?.id !== owner) return;

  const notes = new Map();
  for (const raw of storedNotes) {
    const note = normalizeStored(raw, owner);
    if (note) notes.set(note.id, note);
  }
  const queue = normalizeQueue(storedQueue, owner);

  session = {
    owner,
    gen: generation,
    notes,
    queue,
    syncing: false,
    queued: false,
    retryTimer: null,
    retryDelay: 1000,
    realtimeUnsub: null,
    realtimeRetry: null,
    realtimeStarting: false,
  };
  dom.authView.hidden = true;
  dom.appShell.hidden = false;
  renderChrome();
  renderView();
  if (!editor) window.scrollTo(0, 0);
  void ensureRealtime(session);
  requestSync({ s: session, now: true });
}

async function handleAuthChange() {
  const user = authUser();
  if (!user) {
    teardownSession();
    showAuth();
    return;
  }
  if (session && session.owner === user.id) return;
  await startSession(user.id);
}

function queueAuthChange() {
  authTask = authTask.then(handleAuthChange).catch(() => {});
}

function showAuth() {
  dom.appShell.hidden = true;
  dom.authView.hidden = false;
  dom.signinSubmit.disabled = false;
  dom.signinSubmit.textContent = "Sign in";
  dom.signinError.hidden = true;
  dom.signinOffline.hidden = navigator.onLine !== false;
}

function showSigninError(message) {
  dom.signinError.textContent = message;
  dom.signinError.hidden = !message;
}

function friendlySigninError(error) {
  const status = errStatus(error);
  if (!navigator.onLine || status === 0) return "Can't reach the server. Check your connection and try again.";
  if (status === 400 || status === 401 || status === 403) return "That email and password didn't work.";
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  if (status >= 500) return "The server had a problem. Try again in a moment.";
  return "Sign in failed. Please try again.";
}

async function handleSignin(event) {
  event.preventDefault();
  const email = dom.signinEmail.value.trim();
  const password = dom.signinPassword.value;
  if (!email || !password) {
    showSigninError("Enter your email and password.");
    return;
  }
  showSigninError("");
  dom.signinSubmit.disabled = true;
  dom.signinSubmit.textContent = "Signing in…";
  try {
    await pb.collection("users").authWithPassword(email, password);
    // Ask the browser to keep this origin's storage around on iOS.
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist();
      }
    } catch {
      /* persistence is a hint, not a requirement */
    }
    dom.signinForm.reset();
  } catch (error) {
    showSigninError(friendlySigninError(error));
    dom.signinSubmit.disabled = false;
    dom.signinSubmit.textContent = "Sign in";
  }
}

function signOut() {
  if (!session) return;
  commitDraftNow();
  const pending = session.queue.length;
  if (
    pending > 0 &&
    !window.confirm(
      `Sign out? ${pending} change${pending === 1 ? "" : "s"} will stay on this device until you sign back in.`,
    )
  ) {
    return;
  }
  pb.authStore.clear();
}

function exportJson() {
  if (!session) return;
  const notes = [...session.notes.values()]
    .sort((a, b) => (a._order || 0) - (b._order || 0) || a.id.localeCompare(b.id))
    .map((note) => ({
      id: note.id,
      owner: note.owner,
      tab: note.tab,
      title: note.title,
      body: note.body,
      items: cloneItems(note.items),
      done: !!note.done,
      client_updated: note.client_updated,
    }));
  const payload = { app: "Notes", exportedAt: new Date().toISOString(), notes };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `notes-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* UI events                                                           */
/* ------------------------------------------------------------------ */

function accountMenuItems() {
  return Array.from(dom.accountMenu.querySelectorAll('[role="menuitem"]'));
}

function setAccountMenuOpen(open, { focus = null, restoreFocus = false } = {}) {
  if (!open) {
    dom.accountMenu.hidden = true;
    dom.accountBtn.setAttribute("aria-expanded", "false");
    if (restoreFocus) dom.accountBtn.focus({ preventScroll: true });
    return;
  }
  dom.accountEmail.textContent = authUser()?.email || "Signed in";
  dom.accountMenu.hidden = false;
  dom.accountBtn.setAttribute("aria-expanded", "true");
  const items = accountMenuItems();
  if (focus === "first") items[0]?.focus({ preventScroll: true });
  else if (focus === "last") items[items.length - 1]?.focus({ preventScroll: true });
}

function syncSettingsControls() {
  dom.settingsEmail.textContent = authUser()?.email || "Signed in";
  for (const button of dom.settingsLayoutBtns) {
    button.setAttribute("aria-pressed", button.dataset.settingsLayout === ui.layout ? "true" : "false");
  }
}

function setSettingsOpen(open, { restoreFocus = false } = {}) {
  if (open) {
    setAccountMenuOpen(false);
    syncSettingsControls();
  }
  dom.settingsRoot.hidden = !open;
  document.body.classList.toggle("settings-open", open);
  if (open) {
    dom.settingsClose.focus({ preventScroll: true });
  } else if (restoreFocus) {
    dom.accountBtn.focus({ preventScroll: true });
  }
}

function setSearchOpen(open) {
  ui.searchOpen = open;
  dom.searchBar.hidden = !open;
  dom.searchToggle.setAttribute("aria-pressed", open ? "true" : "false");
  dom.topbar.classList.toggle("is-searching", open);
  dom.searchToggle.setAttribute("aria-label", open ? "Close search" : "Search notes and tasks");
  if (open) {
    setAccountMenuOpen(false);
    dom.searchInput.focus();
    return;
  }
  dom.searchInput.value = "";
  ui.query = "";
  dom.searchClear.hidden = true;
  renderView();
}

function setActiveTab(tab) {
  if (!TABS.includes(tab) || ui.tab === tab) return;
  ui.tab = tab;
  savePrefs();
  renderChrome();
  renderView();
  window.scrollTo(0, 0);
}

function setLayout(layout) {
  if (layout !== "grid" && layout !== "list") return;
  if (ui.layout === layout) return;
  ui.layout = layout;
  savePrefs();
  renderChrome();
  renderView();
}

function bindEvents() {
  dom.signinForm.addEventListener("submit", handleSignin);
  dom.searchToggle.addEventListener("click", () => setSearchOpen(!ui.searchOpen));
  dom.searchInput.addEventListener("input", () => {
    ui.query = dom.searchInput.value;
    dom.searchClear.hidden = ui.query === "";
    renderView();
  });
  dom.searchInput.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (dom.searchInput.value) {
      dom.searchInput.value = "";
      ui.query = "";
      dom.searchClear.hidden = true;
      renderView();
    } else {
      setSearchOpen(false);
    }
  });
  dom.searchClear.addEventListener("click", () => {
    dom.searchInput.value = "";
    ui.query = "";
    dom.searchClear.hidden = true;
    renderView();
    dom.searchInput.focus();
  });

  dom.viewToggle.addEventListener("click", (event) => {
    const button = event.target.closest(".view-toggle-btn");
    if (button) setLayout(button.dataset.layout);
  });

  dom.accountBtn.addEventListener("click", () => {
    const willOpen = dom.accountMenu.hidden;
    setAccountMenuOpen(willOpen, { focus: willOpen ? "first" : null, restoreFocus: !willOpen });
  });
  dom.accountBtn.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    setAccountMenuOpen(true, { focus: event.key === "ArrowDown" ? "first" : "last" });
  });
  dom.accountMenu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setAccountMenuOpen(false, { restoreFocus: true });
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = accountMenuItems();
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
    else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    items[next].focus();
  });
  dom.accountWrap.addEventListener("focusout", () => {
    setTimeout(() => {
      if (dom.accountMenu.hidden || dom.accountWrap.contains(document.activeElement)) return;
      setAccountMenuOpen(false);
    }, 0);
  });
  document.addEventListener("pointerdown", (event) => {
    if (dom.accountMenu.hidden || dom.accountWrap.contains(event.target)) return;
    setAccountMenuOpen(false);
  });
  dom.settingsBtn.addEventListener("click", () => {
    setAccountMenuOpen(false);
    setSettingsOpen(true);
  });
  dom.settingsRoot.addEventListener("click", (event) => {
    if (event.target.closest("#settings-close, .settings-scrim")) {
      setSettingsOpen(false, { restoreFocus: true });
      return;
    }
    const layoutButton = event.target.closest("[data-settings-layout]");
    if (!layoutButton) return;
    setLayout(layoutButton.dataset.settingsLayout);
    syncSettingsControls();
  });
  dom.settingsRoot.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusables = Array.from(dom.settingsRoot.querySelectorAll("button:not(:disabled)"));
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  dom.tabs.forEach((button, index) => {
    button.addEventListener("click", () => setActiveTab(button.dataset.tab));
    button.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" ? 1 : -1;
      const next = dom.tabs[(index + direction + dom.tabs.length) % dom.tabs.length];
      next.focus();
      setActiveTab(next.dataset.tab);
    });
  });

  dom.view.addEventListener("click", (event) => {
    const target = event.target.closest("[data-action]");
    if (!target || !session) return;
    const id = target.dataset.id;
    if (!id) return;
    switch (target.dataset.action) {
      case "open":
        openEditor(id);
        break;
      case "toggle-done":
        toggleDone(id);
        break;
      case "toggle-item":
        toggleItem(id, Number(target.dataset.index));
        break;
      case "toggle-collapse":
        toggleCollapse(id);
        break;
      default:
        break;
    }
  });

  dom.fab.addEventListener("click", createNote);
  dom.exportBtn.addEventListener("click", () => {
    setAccountMenuOpen(false, { restoreFocus: true });
    exportJson();
  });
  dom.signoutBtn.addEventListener("click", () => {
    setAccountMenuOpen(false, { restoreFocus: true });
    signOut();
  });

  dom.editorRoot.addEventListener("click", (event) => {
    if (!editor) return;
    if (event.target.closest("#editor-close")) {
      closeEditor();
      return;
    }
    if (event.target.closest("#editor-mode")) {
      toggleEditorMode();
      return;
    }
    if (event.target.closest("#editor-delete")) {
      deleteFromEditor();
      return;
    }
    const tabButton = event.target.closest("[data-editor-tab]");
    if (tabButton) {
      switchEditorTab(tabButton.dataset.editorTab);
      return;
    }
    const formatButton = event.target.closest("[data-format]");
    if (formatButton) {
      applyFormat(formatButton.dataset.format, { insertAtCursor: true });
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    const index = Number(actionButton.dataset.index);

    if (action === "editor-toggle-done") {
      syncDraftFromInputs();
      editor.draft.done = !editor.draft.done;
      commitDraftNow();
      renderEditor({ focus: null });
    } else if (action === "editor-toggle-item") {
      syncDraftFromInputs();
      if (!editor.draft.items[index]) return;
      editor.draft.items[index].done = !editor.draft.items[index].done;
      commitDraftNow();
      renderEditor({ focus: `item:${index}` });
    } else if (action === "editor-remove-item") {
      syncDraftFromInputs();
      if (!editor.draft.items[index]) return;
      editor.draft.items.splice(index, 1);
      if (!editor.draft.items.length) editor.draft.done = false;
      commitDraftNow();
      renderEditor();
    } else if (action === "editor-add-item") {
      syncDraftFromInputs();
      editor.draft.items.push({ text: "", done: false });
      editor.draft.done = false;
      commitDraftNow();
      renderEditor({ focus: `item:${editor.draft.items.length - 1}` });
    }
  });

  const keepAccessorySelection = (event) => {
    if (event.target.closest?.(".editor-accessory [data-format]")) event.preventDefault();
  };
  dom.editorRoot.addEventListener("pointerdown", keepAccessorySelection);
  dom.editorRoot.addEventListener("mousedown", keepAccessorySelection);
  const queueAccessorySync = () => setTimeout(syncEditorAccessory, 0);
  dom.editorRoot.addEventListener("focusin", queueAccessorySync);
  dom.editorRoot.addEventListener("focusout", queueAccessorySync);

  dom.editorRoot.addEventListener("input", (event) => {
    if (!editor) return;
    const target = event.target;
    if (target.id === "editor-title") {
      editor.draft.title = target.value;
      scheduleDraftSave();
    } else if (target.id === "editor-body") {
      editor.draft.body = target.value;
      autoGrowBody();
      scheduleFormatToolbar();
      scheduleDraftSave();
    } else if (target.classList.contains("edit-item-input")) {
      const index = Number(target.dataset.index);
      if (editor.draft.items[index]) editor.draft.items[index].text = target.value;
      scheduleDraftSave();
    }
  });

  dom.editorRoot.addEventListener("keydown", (event) => {
    if (!editor) return;
    if (
      event.target.id === "editor-body" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey
    ) {
      const key = event.key.toLowerCase();
      if (key === "b" || key === "i" || key === "k") {
        event.preventDefault();
        applyFormat(key === "b" ? "bold" : key === "i" ? "italic" : "link");
        return;
      }
    }
    if (event.key === "Enter" && event.target.id === "editor-title") {
      event.preventDefault();
      event.target.blur();
    }
  });

  for (const eventName of ["select", "mouseup", "touchend", "keyup", "focusin"]) {
    dom.editorRoot.addEventListener(eventName, scheduleFormatToolbar, true);
  }

  dom.editorRoot.addEventListener("focusout", (event) => {
    if (event.target?.id !== "editor-body") return;
    setTimeout(() => {
      if (dom.formatToolbar?.contains(document.activeElement)) return;
      hideFormatToolbar();
    }, 0);
  });

  if (dom.formatToolbar) {
    dom.formatToolbar.addEventListener("pointerdown", (event) => {
      if (event.target.closest("[data-format]")) event.preventDefault();
    });
    dom.formatToolbar.addEventListener("mousedown", (event) => {
      if (event.target.closest("[data-format]")) event.preventDefault();
    });
    dom.formatToolbar.addEventListener("click", (event) => {
      const button = event.target.closest("[data-format]");
      if (!button) return;
      applyFormat(button.dataset.format);
    });
    dom.formatToolbar.addEventListener("focusout", () => {
      setTimeout(() => {
        if (dom.formatToolbar.contains(document.activeElement)) return;
        hideFormatToolbar();
      }, 0);
    });
  }

  document.addEventListener("selectionchange", scheduleFormatToolbar);

  const beginPointerSelection = (event) => {
    if (!event.target?.closest?.("#editor-body")) return;
    formatSelecting = true;
    hideFormatToolbar();
  };
  const endPointerSelection = () => {
    if (!formatSelecting) return;
    formatSelecting = false;
    scheduleFormatToolbar();
  };
  window.addEventListener("pointerdown", beginPointerSelection, true);
  window.addEventListener("pointerup", endPointerSelection, true);
  window.addEventListener("pointercancel", endPointerSelection, true);
  window.addEventListener("mousedown", beginPointerSelection, true);
  window.addEventListener("mouseup", endPointerSelection, true);
  window.addEventListener("touchstart", beginPointerSelection, { capture: true, passive: true });
  window.addEventListener("touchend", endPointerSelection, { capture: true, passive: true });
  window.addEventListener("touchcancel", endPointerSelection, { capture: true, passive: true });

  window.addEventListener("resize", () => {
    if (dom.formatToolbar && !dom.formatToolbar.hidden) scheduleFormatToolbar();
  });
  syncKeyboardInset();
  window.addEventListener("resize", syncKeyboardInset);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncKeyboardInset);
    window.visualViewport.addEventListener("scroll", syncKeyboardInset);
  }
  window.addEventListener(
    "scroll",
    () => {
      if (dom.formatToolbar && !dom.formatToolbar.hidden) hideFormatToolbar();
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!dom.settingsRoot.hidden) {
      event.preventDefault();
      setSettingsOpen(false, { restoreFocus: true });
    } else if (!dom.accountMenu.hidden) {
      event.preventDefault();
      setAccountMenuOpen(false, { restoreFocus: true });
    } else if (editor) {
      event.preventDefault();
      closeEditor();
    } else if (ui.searchOpen) {
      event.preventDefault();
      setSearchOpen(false);
    }
  });

  window.addEventListener("online", () => {
    dom.signinOffline.hidden = true;
    const s = session;
    if (!s) return;
    s.retryDelay = 1000;
    if (s.retryTimer) clearTimeout(s.retryTimer);
    s.retryTimer = null;
    void ensureRealtime(s);
    requestSync({ s, now: true });
  });

  window.addEventListener("offline", () => {
    dom.signinOffline.hidden = false;
    const s = session;
    if (!s) return;
    s.queued = true;
    if (s.retryTimer) clearTimeout(s.retryTimer);
    s.retryTimer = null;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      if (editor) commitDraftNow();
      return;
    }
    if (session) {
      if (editor) commitDraftNow();
      void ensureRealtime(session);
      requestSync({ now: true });
    }
  });

  window.addEventListener("pagehide", () => {
    if (editor) commitDraftNow();
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted && session) requestSync({ now: true });
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      /* The app still works without a service worker (for example on plain HTTP). */
    });
  });
}

function boot() {
  bindEvents();
  registerServiceWorker();
  pb.authStore.onChange(queueAuthChange);
  queueAuthChange();
  if (authUser()) {
    dom.authView.hidden = true;
  } else {
    showAuth();
  }
}

boot();
