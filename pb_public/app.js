import PocketBase from "./vendor/pocketbase.es.mjs";
import { get, set } from "./vendor/idb-keyval.js";

/* ------------------------------------------------------------------ */
/* Constants and tiny helpers                                          */
/* ------------------------------------------------------------------ */

const pb = new PocketBase("");
pb.autoCancellation(false);

const TABS = ["notes", "tasks"];
const TAB_LABELS = { notes: "Notes", tasks: "Tasks" };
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
  tagFilters: $("tag-filters"),
  view: $("view"),
  fab: $("fab"),
  settingsBtn: $("settings-btn"),
  exportBtn: $("export-btn"),
  signoutBtn: $("signout-btn"),
  editorRoot: $("editor-root"),
  settingsRoot: $("settings-root"),
  settingsClose: $("settings-close"),
  settingsEmail: $("settings-email"),
  settingsLayoutBtns: Array.from(document.querySelectorAll("[data-settings-layout]")),
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

function normalizeTag(raw) {
  return String(raw ?? "")
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "")
    .toLowerCase()
    .slice(0, 32);
}

function normalizeTags(value) {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,]+/) : [];
  const seen = new Set();
  const tags = [];
  for (const raw of list) {
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

function tagsInputText(tags) {
  return (tags || []).join(" ");
}

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="m6 12.5 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CHECK_SVG_SMALL =
  '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="m6 12.5 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const CHECKLIST_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="6" cy="7" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="6" cy="17" r="2.1" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M11.5 7h7.5M11.5 17h7.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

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

const RICH_BLOCK_TAGS = new Set([
  "P",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "FIGURE",
  "HR",
]);

const RICH_ALLOWED_TAGS = new Set([
  ...RICH_BLOCK_TAGS,
  "BR",
  "STRONG",
  "EM",
  "DEL",
  "CODE",
  "A",
  "IMG",
  "VIDEO",
  "IFRAME",
]);

const RICH_DROP_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "OBJECT", "EMBED", "LINK", "META", "SVG", "MATH"]);

function safeIframeSrc(raw) {
  const url = normalizeMdUrl(raw);
  if (!url || !url.startsWith("https://")) return "";
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "www.youtube-nocookie.com" && parsed.pathname.startsWith("/embed/")) return parsed.href;
    if (parsed.hostname === "player.vimeo.com" && parsed.pathname.startsWith("/video/")) return parsed.href;
  } catch {
    /* fall through */
  }
  return "";
}

function appendSanitizedRich(node, parent, doc) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.nodeValue || "").replace(/\u200b/g, "").replace(/\u00a0/g, " ");
    if (text) parent.appendChild(doc.createTextNode(text));
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const tag = node.tagName;
  if (RICH_DROP_TAGS.has(tag)) return;

  if (tag === "SPAN") {
    const temp = doc.createElement("div");
    for (const child of node.childNodes) appendSanitizedRich(child, temp, doc);
    if (!temp.childNodes.length) return;
    const style = node.style;
    const decoration = `${style.textDecorationLine || ""} ${style.textDecoration || ""}`.toLowerCase();
    let result = temp;
    if (style.fontStyle === "italic") {
      const em = doc.createElement("em");
      while (result.firstChild) em.appendChild(result.firstChild);
      result = em;
    }
    if (style.fontWeight === "bold" || Number(style.fontWeight) >= 600) {
      const strong = doc.createElement("strong");
      while (result.firstChild) strong.appendChild(result.firstChild);
      result = strong;
    }
    if (decoration.includes("line-through")) {
      const del = doc.createElement("del");
      while (result.firstChild) del.appendChild(result.firstChild);
      result = del;
    }
    if (result === temp) {
      while (temp.firstChild) parent.appendChild(temp.firstChild);
    } else {
      parent.appendChild(result);
    }
    return;
  }

  let outTag = tag;
  if (tag === "B") outTag = "STRONG";
  else if (tag === "I") outTag = "EM";
  else if (tag === "S" || tag === "STRIKE") outTag = "DEL";

  if (outTag === "A") {
    const href = normalizeMdUrl(node.getAttribute("href"), true);
    if (!href) {
      for (const child of node.childNodes) appendSanitizedRich(child, parent, doc);
      return;
    }
    const link = doc.createElement("a");
    link.setAttribute("href", href);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
    for (const child of node.childNodes) appendSanitizedRich(child, link, doc);
    parent.appendChild(link);
    return;
  }

  if (outTag === "IMG") {
    const src = normalizeMdUrl(node.getAttribute("src"));
    if (!src) return;
    const img = doc.createElement("img");
    img.setAttribute("src", src);
    img.setAttribute("alt", node.getAttribute("alt") || "");
    img.setAttribute("loading", "lazy");
    img.setAttribute("decoding", "async");
    img.setAttribute("referrerpolicy", "no-referrer");
    parent.appendChild(img);
    return;
  }

  if (outTag === "VIDEO") {
    const src = normalizeMdUrl(node.getAttribute("src"));
    if (!src) return;
    const video = doc.createElement("video");
    video.setAttribute("src", src);
    video.setAttribute("controls", "");
    video.setAttribute("playsinline", "");
    video.setAttribute("preload", "metadata");
    parent.appendChild(video);
    return;
  }

  if (outTag === "IFRAME") {
    const src = safeIframeSrc(node.getAttribute("src"));
    if (!src) return;
    const iframe = doc.createElement("iframe");
    iframe.setAttribute("src", src);
    iframe.setAttribute("title", node.getAttribute("title") || "Embedded video");
    iframe.setAttribute("loading", "lazy");
    if (node.hasAttribute("allow")) iframe.setAttribute("allow", node.getAttribute("allow"));
    if (node.hasAttribute("referrerpolicy")) iframe.setAttribute("referrerpolicy", node.getAttribute("referrerpolicy"));
    iframe.setAttribute("allowfullscreen", "");
    parent.appendChild(iframe);
    return;
  }

  if (!RICH_ALLOWED_TAGS.has(outTag)) {
    for (const child of node.childNodes) appendSanitizedRich(child, parent, doc);
    return;
  }

  if (outTag === "BR" || outTag === "HR") {
    parent.appendChild(doc.createElement(outTag.toLowerCase()));
    return;
  }

  const element = doc.createElement(outTag.toLowerCase());
  if (outTag === "UL" && node.classList.contains("rich-checklist")) element.className = "rich-checklist";
  if (outTag === "LI") {
    const checked = node.getAttribute("data-checked");
    if (checked === "true" || checked === "false") element.setAttribute("data-checked", checked);
  }
  for (const child of node.childNodes) appendSanitizedRich(child, element, doc);
  parent.appendChild(element);
}

function normalizeRichBlocks(root, doc) {
  const out = doc.createElement("div");
  let inline = [];
  const groupHasContent = (nodes) => {
    for (const node of nodes) {
      if (node.nodeType === Node.ELEMENT_NODE && /^(IMG|VIDEO|IFRAME|HR)$/.test(node.tagName)) return true;
      if ((node.textContent || "").replace(/\u200b/g, "").trim()) return true;
    }
    return false;
  };
  const flush = () => {
    if (!inline.length) return;
    if (groupHasContent(inline)) {
      const paragraph = doc.createElement("p");
      for (const node of inline) paragraph.appendChild(node);
      out.appendChild(paragraph);
    }
    inline = [];
  };
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE && RICH_BLOCK_TAGS.has(node.tagName)) {
      flush();
      out.appendChild(node);
    } else {
      inline.push(node);
    }
  }
  flush();
  return out;
}

function richTextIsEmpty(html) {
  const source = String(html ?? "");
  if (!source.trim()) return true;
  const template = document.createElement("template");
  template.innerHTML = source;
  if (template.content.querySelector("img, video, iframe, hr")) return false;
  const text = (template.content.textContent || "").replace(/\u200b/g, "").replace(/\u00a0/g, " ").trim();
  return !text;
}

function sanitizeRichHtml(html) {
  const source = String(html ?? "");
  if (!source.trim()) return "";
  const doc = new DOMParser().parseFromString(source, "text/html");
  const clean = doc.createElement("div");
  for (const child of doc.body.childNodes) appendSanitizedRich(child, clean, doc);
  const normalized = normalizeRichBlocks(clean, doc);
  const result = normalized.innerHTML;
  return richTextIsEmpty(result) ? "" : result;
}

function richHtmlForEditing(note) {
  const source = note.body_format === "html" ? note.body : renderMarkdown(note.body);
  return sanitizeRichHtml(source);
}

function richEditorInnerHtml(html) {
  const clean = sanitizeRichHtml(html);
  return clean || "<p><br></p>";
}

function richInlineToMarkdown(node) {
  if (node.nodeType === Node.TEXT_NODE) return (node.nodeValue || "").replace(/\u200b/g, "").replace(/\u00a0/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const tag = node.tagName;
  const inner = Array.from(node.childNodes).map(richInlineToMarkdown).join("");
  if (tag === "BR") return "\n";
  if (tag === "STRONG" || tag === "B") return inner.trim() ? `**${inner}**` : inner;
  if (tag === "EM" || tag === "I") return inner.trim() ? `*${inner}*` : inner;
  if (tag === "DEL" || tag === "S" || tag === "STRIKE") return inner.trim() ? `~~${inner}~~` : inner;
  if (tag === "CODE") return inner ? `\`${inner}\`` : "";
  if (tag === "A") {
    const href = node.getAttribute("href") || "";
    if (!href) return inner;
    return `[${inner.trim() ? inner : href}](${href})`;
  }
  if (tag === "IMG") {
    const src = node.getAttribute("src") || "";
    return src ? `![${node.getAttribute("alt") || ""}](${src})` : "";
  }
  if (tag === "VIDEO" || tag === "IFRAME") {
    const src = node.getAttribute("src") || "";
    return src ? `\n${src}\n` : "";
  }
  return inner;
}

function richBlockToMarkdown(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.nodeValue || "").replace(/\u200b/g, "");
    return text.trim() ? text : "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const tag = node.tagName;
  const inline = () => Array.from(node.childNodes).map(richInlineToMarkdown).join("");
  if (/^H[1-6]$/.test(tag)) {
    const text = inline().trim();
    return text ? `${"#".repeat(Number(tag[1]))} ${text}` : "";
  }
  if (tag === "P") return inline().trim();
  if (tag === "DIV") {
    if (Array.from(node.children).some((child) => RICH_BLOCK_TAGS.has(child.tagName))) {
      return Array.from(node.childNodes).map(richBlockToMarkdown).filter(Boolean).join("\n\n");
    }
    return inline().trim();
  }
  if (tag === "UL" || tag === "OL") {
    const checklist = node.classList.contains("rich-checklist");
    return Array.from(node.children)
      .filter((child) => child.tagName === "LI")
      .map((li, index) => {
        const text = Array.from(li.childNodes).map(richInlineToMarkdown).join("").trim();
        if (tag === "OL") return `${index + 1}. ${text}`;
        if (checklist) return `- [${li.getAttribute("data-checked") === "true" ? "x" : " "}] ${text}`;
        return `- ${text}`;
      })
      .join("\n");
  }
  if (tag === "BLOCKQUOTE") {
    const inner = Array.from(node.childNodes).map(richBlockToMarkdown).filter(Boolean).join("\n\n");
    return inner
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
  }
  if (tag === "PRE") {
    const code = (node.textContent || "").replace(/\u200b/g, "");
    return `\`\`\`\n${code}\n\`\`\``;
  }
  if (tag === "HR") return "---";
  if (tag === "FIGURE") {
    const img = node.querySelector("img");
    if (img) return richInlineToMarkdown(img);
    return Array.from(node.childNodes).map(richBlockToMarkdown).filter(Boolean).join("\n\n");
  }
  if (tag === "IMG" || tag === "VIDEO" || tag === "IFRAME") return richInlineToMarkdown(node).trim();
  if (tag === "BR") return "";
  return inline().trim();
}

function richHtmlToMarkdown(html) {
  const clean = sanitizeRichHtml(html);
  if (!clean) return "";
  const template = document.createElement("template");
  template.innerHTML = clean;
  return Array.from(template.content.childNodes)
    .map(richBlockToMarkdown)
    .filter(Boolean)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function markdownForDraft(draft) {
  let markdown = richHtmlToMarkdown(draft.body);
  if (draft.tab === "tasks" && draft.items.length) {
    const items = draft.items.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`).join("\n");
    markdown = markdown ? `${markdown}\n\n${items}` : items;
  }
  return markdown;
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

let idbWriteChain = Promise.resolve();

function loadPrefs() {
  const fallback = { tab: "notes", layout: "grid", collapsed: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const tab = raw.tab === "tasks" ? "tasks" : fallback.tab;
    const layout = raw.layout === "list" ? "list" : "grid";
    const collapsed = Array.isArray(raw.collapsed) ? raw.collapsed.filter((id) => typeof id === "string") : [];
    return { tab, layout, collapsed: new Set(collapsed), searchOpen: false, query: "", tag: null };
  } catch {
    return { ...fallback, collapsed: new Set(), searchOpen: false, query: "", tag: null };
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
  const tab = raw.tab === "tasks" ? "tasks" : "notes";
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
    description:
      typeof raw.description === "string"
        ? raw.description
        : raw.description == null
          ? ""
          : String(raw.description),
    tags: normalizeTags(raw.tags),
    body: typeof raw.body === "string" ? raw.body : raw.body == null ? "" : String(raw.body),
    body_format: raw.body_format === "html" ? "html" : "markdown",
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
        const payload = { ...item.payload, id: item.noteId, owner };
        payload.tab = payload.tab === "tasks" ? "tasks" : "notes";
        payload.description = typeof payload.description === "string" ? payload.description : "";
        payload.tags = normalizeTags(payload.tags);
        payload.body_format = payload.body_format === "html" ? "html" : "markdown";
        out.push({ op: "create", noteId: item.noteId, owner, payload });
      } else {
        const { id, owner: _ignored, ...payload } = item.payload;
        payload.tab = payload.tab === "tasks" ? "tasks" : "notes";
        payload.description = typeof payload.description === "string" ? payload.description : "";
        payload.tags = normalizeTags(payload.tags);
        payload.body_format = payload.body_format === "html" ? "html" : "markdown";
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
    description: note.description,
    tags: normalizeTags(note.tags),
    body: note.body,
    body_format: note.body_format === "html" ? "html" : "markdown",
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
    description: note.description,
    tags: normalizeTags(note.tags),
    body: note.body,
    body_format: note.body_format === "html" ? "html" : "markdown",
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
  if (
    a.tab !== b.tab ||
    a.title !== b.title ||
    (a.description || "") !== (b.description || "") ||
    (a.body_format || "markdown") !== (b.body_format || "markdown") ||
    a.body !== b.body ||
    normalizeTags(a.tags).join(" ") !== normalizeTags(b.tags).join(" ")
  ) {
    return false;
  }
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

function tagChipsHtml(tags) {
  const list = normalizeTags(tags);
  if (!list.length) return "";
  return `<span class="card-tags">${list.map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join("")}</span>`;
}

function htmlToPlainText(html) {
  const template = document.createElement("template");
  template.innerHTML = String(html ?? "");
  return template.content.textContent || "";
}

function noteBodyText(note) {
  return note.body_format === "html" ? htmlToPlainText(note.body) : note.body;
}

function noteMatchesQuery(note, query) {
  if (!query) return true;
  if (note.title.toLowerCase().includes(query)) return true;
  if ((note.description || "").toLowerCase().includes(query)) return true;
  if (note.tags.some((tag) => tag.includes(query) || `#${tag}`.includes(query))) return true;
  if (noteBodyText(note).toLowerCase().includes(query)) return true;
  return note.items.some((item) => item.text.toLowerCase().includes(query));
}

function renderView() {
  if (!session) return;
  const query = ui.query.trim().toLowerCase();
  const notes = [...session.notes.values()];
  const inView = notes.filter((note) => (ui.tab === "tasks" ? note.tab === "tasks" : note.tab !== "tasks"));
  const viewTags = [...new Set(inView.flatMap((note) => note.tags))].sort((a, b) => a.localeCompare(b));
  if (ui.tag && !viewTags.includes(ui.tag)) ui.tag = null;
  dom.tagFilters.hidden = viewTags.length === 0;
  dom.tagFilters.innerHTML = viewTags.length
    ? `<button class="tag-filter" type="button" data-filter-tag="" aria-pressed="${ui.tag === null}">All</button>${viewTags
        .map(
          (tag) =>
            `<button class="tag-filter" type="button" data-filter-tag="${escapeHtml(tag)}" aria-pressed="${ui.tag === tag}">#${escapeHtml(tag)}</button>`,
        )
        .join("")}`
    : "";

  const tagged = ui.tag ? inView.filter((note) => note.tags.includes(ui.tag)) : inView;
  const visible = tagged
    .filter((note) => noteMatchesQuery(note, query))
    .sort((a, b) => (b._order || 0) - (a._order || 0) || (b.client_updated || 0) - (a.client_updated || 0));

  if (ui.tab === "tasks") {
    dom.view.className = "view task-view";
    dom.view.innerHTML = visible.length ? visible.map(renderTaskCard).join("") : renderEmptyState(inView.length, query, ui.tag);
    return;
  }

  dom.view.className = ui.layout === "list" ? "view list-view" : "view grid-view";
  dom.view.innerHTML = visible.length ? visible.map(renderNoteCard).join("") : renderEmptyState(inView.length, query, ui.tag);
}

function renderNoteCard(note) {
  const untitled = note.title.trim() === "";
  const title = untitled ? "Untitled" : escapeHtml(note.title);
  const description = note.description.trim() ? `<span class="note-description">${escapeHtml(note.description.trim())}</span>` : "";
  return `<button class="note-card" type="button" data-action="open" data-id="${escapeHtml(note.id)}">
    <span class="note-title${untitled ? " is-untitled" : ""}">${title}</span>
    ${description}
    ${tagChipsHtml(note.tags)}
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
  const description = note.description.trim() ? `<span class="task-description">${escapeHtml(note.description.trim())}</span>` : "";
  const copy = (titleHtml) =>
    `<div class="task-copy">
      ${titleHtml}
      ${description}
      ${tagChipsHtml(note.tags)}
    </div>`;

  if (note.items.length === 0) {
    const done = !!note.done;
    return `<article class="task-card task-single${done ? " is-done" : ""}">
      ${copy(`<button class="${titleClass}" type="button" data-action="open" data-id="${id}">${title}</button>`)}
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
      ${copy(`<button class="${titleClass}" type="button" data-action="open" data-id="${id}">${title}</button>`)}
      <button class="ring-btn" type="button" data-action="toggle-collapse" data-id="${id}" aria-expanded="${!collapsed}" aria-label="${collapsed ? "Expand checklist" : "Collapse checklist"}, ${doneCount} of ${note.items.length} complete">
        ${ringSvg(note)}
      </button>
    </div>
    <div class="checklist-items">${items}</div>
  </article>`;
}

function renderEmptyState(countInView, query, tag) {
  let title;
  let hint;
  if (query) {
    title = "No matches";
    hint = "Try another word or clear the filter.";
  } else if (tag) {
    title = `Nothing tagged #${escapeHtml(tag)}`;
    hint = "Try another tag or choose All.";
  } else if (ui.tab === "tasks") {
    title = "Nothing to do";
    hint = "Tap + to add a task.";
  } else {
    title = countInView ? "Nothing here yet" : "No notes yet";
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
    description: "",
    tags: [],
    body: "",
    body_format: "html",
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
    description: note.description || "",
    tags: normalizeTags(note.tags),
    body: richHtmlForEditing(note),
    items: cloneItems(note.items),
    done: !!note.done,
  };
}

function draftIsBlank(draft) {
  if (draft.title.trim() || draft.description.trim() || !richTextIsEmpty(draft.body)) return false;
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
  </div>`;
}

function richFormatButtonsHtml() {
  return `<button class="format-btn" type="button" data-format="bold" aria-label="Bold" title="Bold">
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
    </button>`;
}

function editorAccessoryHtml(draft) {
  const isTask = draft.tab === "tasks";
  return `<div class="editor-accessory" hidden>
    <div class="editor-accessory-bar" role="toolbar" aria-label="${isTask ? "Editor tools" : "Text formatting"}">
      <div class="accessory-formats" hidden>
        ${richFormatButtonsHtml()}
        ${isTask ? '<span class="accessory-sep" aria-hidden="true"></span>' : ""}
      </div>
      ${
        isTask
          ? `<button class="accessory-add" type="button" data-action="editor-add-item" aria-label="Add checklist item">
              ${CHECKLIST_ICON_SVG}<span>Add item</span>
            </button>`
          : ""
      }
    </div>
  </div>`;
}

function renderEditor({ focus = null } = {}) {
  if (!editor) return;
  const draft = editor.draft;
  const isMarkdownView = editor.mode === "markdown";
  const hasAccessory = !isMarkdownView;
  const tabButtons = TABS.map(
    (tab) =>
      `<button class="editor-tab" type="button" data-editor-tab="${tab}" aria-pressed="${draft.tab === tab}">${TAB_LABELS[tab]}</button>`,
  ).join("");
  const bodyPlaceholder = draft.tab === "tasks" ? "Add context (optional)…" : "Start writing…";
  const richEmpty = richTextIsEmpty(draft.body);
  const bodyHtml = isMarkdownView
    ? `<pre class="editor-markdown" id="editor-markdown">${escapeHtml(markdownForDraft(draft))}</pre>`
    : `<div class="editor-body rich-editor markdown-body${richEmpty ? " is-empty" : ""}" id="editor-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Body" spellcheck="true" data-placeholder="${escapeHtml(bodyPlaceholder)}">${richEditorInnerHtml(draft.body)}</div>`;

  const isEntering = !dom.editorRoot.querySelector(".editor");
  dom.editorRoot.innerHTML = `<div class="editor${draft.tab === "tasks" ? " task-mode" : ""}${hasAccessory ? " has-accessory" : ""}${isEntering ? " is-entering" : ""}" role="dialog" aria-modal="true" aria-label="Edit ${editorKind(draft).toLowerCase()}">
    <div class="editor-inner">
      <div class="editor-top">
        <button class="icon-btn" type="button" id="editor-close" aria-label="Close editor">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
        <div class="editor-actions">
          <button class="editor-mode-btn" type="button" id="editor-mode" aria-label="${isMarkdownView ? "Back to editor" : "Markdown view"}" title="${isMarkdownView ? "Back to editor" : "Markdown view"}">
            ${isMarkdownView ? PENCIL_SVG : EYE_SVG}<span>${isMarkdownView ? "Editor" : "Markdown"}</span>
          </button>
          <button class="icon-btn editor-delete" type="button" id="editor-delete" aria-label="Delete ${editorKind(draft).toLowerCase()}">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 7h14M10 7V5.5A1.5 1.5 0 0 1 11.5 4h1A1.5 1.5 0 0 1 14 5.5V7m-7 0 .8 11.1A1.5 1.5 0 0 0 9.3 19.5h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7M10 10.5v5M14 10.5v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>
      <input class="editor-title" id="editor-title" type="text" value="${escapeHtml(draft.title)}" placeholder="Title" aria-label="Title" autocomplete="off" enterkeyhint="done" />
      <input class="editor-description" id="editor-description" type="text" value="${escapeHtml(draft.description)}" placeholder="Description" aria-label="Description" autocomplete="off" enterkeyhint="done" />
      <div class="editor-tags-row">
        <span class="editor-tags-hash" aria-hidden="true">#</span>
        <input class="editor-tags" id="editor-tags" type="text" value="${escapeHtml(tagsInputText(draft.tags))}" placeholder="Add tags" aria-label="Tags" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" />
      </div>
      <div class="editor-tabs" role="group" aria-label="Note type">${tabButtons}</div>
      ${bodyHtml}
      ${isMarkdownView ? "" : editorTaskHtml(draft)}
    </div>
    ${hasAccessory ? editorAccessoryHtml(draft) : ""}
  </div>`;

  document.body.classList.add("editor-open");
  const richBody = $("editor-body");
  if (richBody) {
    normalizeRichChecklistItems(richBody);
    refreshRichPlaceholder(richBody);
  }
  syncKeyboardInset();
  syncEditorAccessory();

  if (!focus) {
    syncEditorAccessory();
    return;
  }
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
    if (target.id === "editor-body" && target.isContentEditable) {
      focusRichEnd(target);
    } else if (target.tagName === "INPUT" && target.type === "text") {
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

function syncKeyboardInset() {
  const viewport = window.visualViewport;
  const inset = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  document.documentElement.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
  document.documentElement.classList.toggle("keyboard-open", inset > 80);
}

function syncEditorAccessory() {
  const accessory = dom.editorRoot.querySelector(".editor-accessory");
  if (!accessory || !editor || editor.mode === "markdown") return;
  const active = document.activeElement;
  if (active && accessory.contains(active)) return;
  const typing =
    active &&
    dom.editorRoot.contains(active) &&
    (active.id === "editor-title" ||
      active.id === "editor-description" ||
      active.id === "editor-tags" ||
      active.id === "editor-body" ||
      active.classList?.contains("edit-item-input"));
  if (!typing) {
    accessory.hidden = true;
    return;
  }
  const formats = accessory.querySelector(".accessory-formats");
  const hasAdd = !!accessory.querySelector(".accessory-add");
  if (formats) formats.hidden = active.id !== "editor-body";
  if (hasAdd) {
    accessory.hidden = false;
  } else {
    accessory.hidden = active.id !== "editor-body";
  }
}

function richBodyEl() {
  return dom.editorRoot.querySelector("#editor-body.rich-editor");
}

function normalizeRichChecklistItems(body) {
  if (!body) return;
  for (const list of body.querySelectorAll("ul.rich-checklist")) {
    for (const item of list.children) {
      if (item.tagName !== "LI") continue;
      const empty = !(item.textContent || "").replace(/\u200b/g, "").trim();
      if (item.getAttribute("data-checked") !== "true" || empty) item.setAttribute("data-checked", "false");
    }
  }
}

function refreshRichPlaceholder(body) {
  if (!body) return;
  body.classList.toggle("is-empty", richTextIsEmpty(body.innerHTML));
}

function focusRichEnd(body) {
  if (!body) return;
  body.focus({ preventScroll: true });
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(body);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function closestRichBlock(node, root) {
  let element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  while (element && element !== root) {
    if (RICH_BLOCK_TAGS.has(element.tagName)) return element;
    element = element.parentElement;
  }
  return null;
}

function richSelectionIn(body) {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!body.contains(range.commonAncestorContainer)) return null;
  return { selection, range };
}

function richTextBeforeCaret(block, range) {
  const before = document.createRange();
  before.selectNodeContents(block);
  try {
    before.setEnd(range.startContainer, range.startOffset);
  } catch {
    return "";
  }
  return before.toString();
}

function richSetCaret(node, offset = 0) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function richAfterEdit() {
  const body = richBodyEl();
  if (!body) return;
  normalizeRichChecklistItems(body);
  refreshRichPlaceholder(body);
  syncDraftFromInputs();
  scheduleDraftSave();
}

function applyRichCode() {
  const body = richBodyEl();
  if (!body) return;
  const selectionData = richSelectionIn(body);
  if (!selectionData) return;
  const { selection, range } = selectionData;
  if (!range.collapsed) {
    const text = range.toString();
    if (!text) return;
    const code = document.createElement("code");
    code.textContent = text;
    range.deleteContents();
    range.insertNode(code);
    const after = document.createRange();
    after.setStartAfter(code);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    return;
  }
  const code = document.createElement("code");
  code.textContent = "\u200b";
  range.insertNode(code);
  const inner = document.createRange();
  inner.setStart(code.firstChild, 1);
  inner.collapse(true);
  selection.removeAllRanges();
  selection.addRange(inner);
}

function applyFormat(kind) {
  if (!editor || editor.mode !== "rich") return;
  const body = richBodyEl();
  if (!body) return;
  const selectionData = richSelectionIn(body);
  if (!selectionData) return;
  if (kind === "code") {
    applyRichCode();
    richAfterEdit();
    return;
  }
  if (kind === "link") {
    const raw = window.prompt("Link URL", "https://");
    if (!raw) return;
    const href = normalizeMdUrl(raw, true);
    if (!href) return;
    const current = richSelectionIn(body);
    if (!current) return;
    const { selection, range } = current;
    const link = document.createElement("a");
    link.setAttribute("href", href);
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
    const text = range.toString();
    link.textContent = text || href;
    range.deleteContents();
    range.insertNode(link);
    const after = document.createRange();
    after.setStartAfter(link);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    richAfterEdit();
    return;
  }
  const command = kind === "bold" ? "bold" : kind === "italic" ? "italic" : kind === "strike" ? "strikeThrough" : "";
  if (!command) return;
  document.execCommand("styleWithCSS", false, false);
  document.execCommand(command, false, null);
  richAfterEdit();
}

const RICH_INLINE_PATTERNS = [
  { re: /\*\*([^*\n]+)\*\*$/, tag: "strong" },
  { re: /\*([^*\n]+)\*$/, tag: "em" },
  { re: /~~([^~\n]+)~~$/, tag: "del" },
  { re: /`([^`\n]+)`$/, tag: "code" },
  { re: /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)$/, link: true },
];

function applyRichInlineSpace(body, range) {
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return false;
  const before = node.nodeValue.slice(0, range.startOffset);
  for (const pattern of RICH_INLINE_PATTERNS) {
    const match = pattern.re.exec(before);
    if (!match) continue;
    const replacement = pattern.link ? document.createElement("a") : document.createElement(pattern.tag);
    if (pattern.link) {
      const href = normalizeMdUrl(match[2], true);
      if (!href) continue;
      replacement.setAttribute("href", href);
      replacement.setAttribute("target", "_blank");
      replacement.setAttribute("rel", "noopener noreferrer");
      replacement.textContent = match[1];
    } else {
      replacement.textContent = match[1];
    }
    const start = range.startOffset - match[0].length;
    const span = document.createRange();
    span.setStart(node, start);
    span.setEnd(node, range.startOffset);
    span.deleteContents();
    span.insertNode(replacement);
    const space = document.createTextNode(" ");
    replacement.parentNode.insertBefore(space, replacement.nextSibling);
    const after = document.createRange();
    after.setStartAfter(space);
    after.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(after);
    return true;
  }
  return false;
}

function applyRichBlockSpace(body, range) {
  const block = closestRichBlock(range.startContainer, body);
  if (!block || (block.tagName !== "P" && block.tagName !== "DIV")) return false;
  const before = richTextBeforeCaret(block, range);
  let command = "";
  if (before === "###") command = "h3";
  else if (before === "##") command = "h2";
  else if (before === "#") command = "h1";
  else if (before === "1.") command = "ol";
  else if (before === "-" || before === "*") command = "ul";
  else if (before === "[]" || before === "[ ]") command = "todo";
  else if (before === ">") command = "blockquote";
  if (!command) return false;

  const after = document.createRange();
  after.setStart(range.startContainer, range.startOffset);
  after.setEnd(block, block.childNodes.length);
  const content = after.extractContents();
  block.replaceChildren();
  const hasContent =
    !!content.querySelector?.("img, video, iframe, hr") || (content.textContent || "").replace(/\u200b/g, "").trim() !== "";

  if (command === "h1" || command === "h2" || command === "h3" || command === "blockquote") {
    const replacement = document.createElement(command);
    replacement.appendChild(content);
    if (!hasContent) replacement.appendChild(document.createElement("br"));
    block.replaceWith(replacement);
    richSetCaret(replacement, 0);
  } else {
    const list = document.createElement(command === "ol" ? "ol" : "ul");
    if (command === "todo") list.classList.add("rich-checklist");
    const item = document.createElement("li");
    item.appendChild(content);
    if (!hasContent) item.appendChild(document.createElement("br"));
    if (command === "todo") item.setAttribute("data-checked", "false");
    list.appendChild(item);
    block.replaceWith(list);
    richSetCaret(item, 0);
  }
  return true;
}

function handleRichKeydown(event) {
  if (!editor || editor.mode !== "rich") return;
  const body = event.target.closest?.("#editor-body");
  if (!body) return;
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const selectionData = richSelectionIn(body);
    if (!selectionData || !selectionData.range.collapsed) return;
    if (applyRichBlockSpace(body, selectionData.range) || applyRichInlineSpace(body, selectionData.range)) {
      event.preventDefault();
      richAfterEdit();
    }
    return;
  }
  if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const selectionData = richSelectionIn(body);
    if (!selectionData || !selectionData.range.collapsed) return;
    const item = selectionData.range.startContainer.parentElement?.closest("ul.rich-checklist > li");
    if (item && !(item.textContent || "").replace(/\u200b/g, "").trim()) {
      event.preventDefault();
      const list = item.parentElement;
      const paragraph = document.createElement("p");
      paragraph.innerHTML = "<br>";
      list.after(paragraph);
      item.remove();
      if (!list.querySelector("li")) list.remove();
      richSetCaret(paragraph, 0);
      richAfterEdit();
    }
  }
}

function openEditor(id, { isNew = false } = {}) {
  const note = session?.notes.get(id);
  if (!note) return;
  clearTimeout(draftTimer);
  draftTimer = null;
  editor = { id, isNew, mode: "rich", draft: draftFromNote(note), seenStamp: note.client_updated };
  renderEditor({ focus: isNew ? "title" : null });
}

function syncDraftFromInputs() {
  if (!editor) return;
  const title = $("editor-title");
  const description = $("editor-description");
  const tags = $("editor-tags");
  const body = $("editor-body");
  if (title) editor.draft.title = title.value;
  if (description) editor.draft.description = description.value;
  if (tags) editor.draft.tags = normalizeTags(tags.value);
  if (body) {
    editor.draft.body = sanitizeRichHtml(body.innerHTML);
    refreshRichPlaceholder(body);
  }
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
    description: draft.description,
    tags: normalizeTags(draft.tags),
    body: draft.body,
    body_format: "html",
    items: draft.tab === "tasks" ? cloneItems(draft.items) : [],
    done: draft.tab === "tasks" && draft.items.length === 0 ? !!draft.done : false,
  };
  if (sameContent(note, next)) return false;

  note.tab = next.tab;
  note.title = next.title;
  note.description = next.description;
  note.tags = next.tags;
  note.body = next.body;
  note.body_format = next.body_format;
  note.items = next.items;
  note.done = next.done;
  note.client_updated = nextStamp(note);
  editor.draft = { ...next, tags: [...next.tags], items: cloneItems(next.items) };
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
  editor.mode = editor.mode === "markdown" ? "rich" : "markdown";
  renderEditor({ focus: editor.mode === "rich" ? "body" : null });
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
                    description: mutation.payload.description || "",
                    tags: normalizeTags(mutation.payload.tags),
                    body: mutation.payload.body,
                    body_format: mutation.payload.body_format === "html" ? "html" : "markdown",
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
      description: note.description,
      tags: normalizeTags(note.tags),
      body: note.body,
      body_format: note.body_format === "html" ? "html" : "markdown",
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
  ui.tag = null;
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

  dom.tagFilters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter-tag]");
    if (!button) return;
    ui.tag = button.dataset.filterTag || null;
    renderView();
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
      applyFormat(formatButton.dataset.format);
      return;
    }
    if (editor.mode === "rich") {
      const checklistItem = event.target.closest?.("ul.rich-checklist > li");
      if (checklistItem && !event.target.closest("a, img, video, iframe")) {
        const rect = checklistItem.getBoundingClientRect();
        const selection = window.getSelection();
        if (event.clientX - rect.left <= 30 && (!selection || selection.isCollapsed)) {
          event.preventDefault();
          checklistItem.setAttribute(
            "data-checked",
            checklistItem.getAttribute("data-checked") === "true" ? "false" : "true",
          );
          richAfterEdit();
          return;
        }
      }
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
    } else if (target.id === "editor-description") {
      editor.draft.description = target.value;
      scheduleDraftSave();
    } else if (target.id === "editor-tags") {
      editor.draft.tags = normalizeTags(target.value);
      scheduleDraftSave();
    } else if (target.id === "editor-body") {
      normalizeRichChecklistItems(target);
      refreshRichPlaceholder(target);
      scheduleDraftSave();
    } else if (target.classList.contains("edit-item-input")) {
      const index = Number(target.dataset.index);
      if (editor.draft.items[index]) editor.draft.items[index].text = target.value;
      scheduleDraftSave();
    }
  });

  dom.editorRoot.addEventListener("paste", (event) => {
    if (!editor || editor.mode !== "rich" || event.target.id !== "editor-body") return;
    const text = event.clipboardData?.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    document.execCommand("insertText", false, text);
    richAfterEdit();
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
    if (event.target.id === "editor-body") {
      handleRichKeydown(event);
      return;
    }
    if (
      event.key === "Enter" &&
      (event.target.id === "editor-title" || event.target.id === "editor-description" || event.target.id === "editor-tags")
    ) {
      event.preventDefault();
      event.target.blur();
    }
  });

  syncKeyboardInset();
  window.addEventListener("resize", syncKeyboardInset);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncKeyboardInset);
    window.visualViewport.addEventListener("scroll", syncKeyboardInset);
  }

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
