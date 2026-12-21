/**
 * Text utilities shared by the web app and the worker. Pure functions only.
 */
import { createHash } from "node:crypto";

/** Removes control and bidirectional-override characters that can disguise displayed text. */
export function sanitizeDisplayText(input: string): string {
  return input
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g, "");
}

/** Normalises user input for duplicate detection: case, whitespace and diacritics insensitive. */
export function normalizeInput(input: string): string {
  return foldDiacritics(sanitizeDisplayText(input).toLowerCase())
    .replace(/[“”„«»"'’‘`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const EXTRA_FOLDS: Record<string, string> = { ł: "l", Ł: "L", ø: "o", Ø: "O", ß: "ss", đ: "d", Đ: "D" };

export function foldDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[łŁøØßđĐ]/g, (c) => EXTRA_FOLDS[c] ?? c);
}

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_|igshid$|ref$|ref_src$|_ga$|yclid$)/i;

/** Canonical form of a URL for duplicate detection. Returns null for unusable URLs. */
export function normalizeUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "fixture:") return null;
  url.hash = "";
  url.username = "";
  url.password = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
  const kept = [...url.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.test(k)).sort(([a], [b]) => a.localeCompare(b));
  url.search = "";
  for (const [k, v] of kept) url.searchParams.append(k, v);
  let path = url.pathname.replace(/\/+$/, "");
  if (path === "") path = "/";
  url.pathname = path;
  // Treat http and https as the same resource for duplicate detection.
  return `${url.host}${url.pathname}${url.search}`;
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Normalisation used for quote matching: whitespace, quote marks, dashes and case are ignored. */
function quoteChar(c: string): string {
  if (/[“”„«»"″]/.test(c)) return '"';
  if (/[’‘`´′]/.test(c)) return "'";
  if (/[‐‑‒–—―−]/.test(c)) return "-";
  if (c === "\u00A0") return " ";
  return c.toLowerCase();
}

type Normalized = { text: string; map: number[] };

/** Normalises text and keeps a map from each normalised character to its original offset. */
export function normalizeForMatch(input: string): Normalized {
  const out: string[] = [];
  const map: number[] = [];
  let lastWasSpace = true;
  const nfc = input.normalize("NFC");
  for (let i = 0; i < nfc.length; i++) {
    const ch = nfc[i]!;
    if (/\s/.test(ch) || ch === "\u00A0") {
      if (!lastWasSpace) {
        out.push(" ");
        map.push(i);
        lastWasSpace = true;
      }
      continue;
    }
    if (ch === "\u00AD") continue; // soft hyphen
    out.push(quoteChar(ch));
    map.push(i);
    lastWasSpace = false;
  }
  while (out.length && out[out.length - 1] === " ") {
    out.pop();
    map.pop();
  }
  return { text: out.join(""), map };
}

export type QuoteMatch = { start: number; end: number; exact: string };

/**
 * Finds a quotation in a document. Matching tolerates differences in whitespace, quote marks,
 * dashes and letter case only; any other difference means the quote is not in the document.
 */
export function findQuote(document: string, quote: string): QuoteMatch | null {
  const q = normalizeForMatch(quote).text.replace(/^["']+|["']+$/g, "").trim();
  if (q.length < 12) return null;
  const doc = normalizeForMatch(document);
  const at = doc.text.indexOf(q);
  if (at < 0) return null;
  const start = doc.map[at]!;
  const end = doc.map[at + q.length - 1]! + 1;
  return { start, end, exact: document.normalize("NFC").slice(start, end) };
}

/** 64-bit SimHash over word 4-shingles, as 16 hex chars. Near-identical texts differ in few bits. */
export function simhash(text: string): string {
  const words = normalizeInput(text).split(" ").filter(Boolean);
  const weights = new Array<number>(64).fill(0);
  const shingles = words.length < 4 ? [words.join(" ")] : words.slice(0, -3).map((_, i) => words.slice(i, i + 4).join(" "));
  for (const shingle of shingles) {
    const h = createHash("sha256").update(shingle).digest();
    for (let bit = 0; bit < 64; bit++) {
      const byte = h[bit >> 3]!;
      weights[bit]! += (byte >> (bit & 7)) & 1 ? 1 : -1;
    }
  }
  let hex = "";
  for (let nibble = 0; nibble < 16; nibble++) {
    let v = 0;
    for (let b = 0; b < 4; b++) if (weights[nibble * 4 + b]! > 0) v |= 1 << b;
    hex += v.toString(16);
  }
  return hex;
}

export function hammingDistance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i]!, 16) ^ parseInt(b[i]!, 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d + Math.abs(a.length - b.length) * 4;
}

export type GroupableDocument = { id: string; normalizedUrl: string; contentHash: string | null; simhash: string | null };

/**
 * Groups documents that are copies of each other (same URL, same content, or near-identical
 * text such as syndicated agency copy). Each group counts as one independent source.
 */
export function independenceGroups(docs: GroupableDocument[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let p = parent.get(x) ?? x;
    while (p !== (parent.get(p) ?? p)) p = parent.get(p) ?? p;
    parent.set(x, p);
    return p;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb < ra ? ra : rb, rb < ra ? rb : ra);
  };
  for (const d of docs) parent.set(d.id, d.id);
  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i]!;
      const b = docs[j]!;
      const sameUrl = a.normalizedUrl === b.normalizedUrl;
      const sameContent = a.contentHash !== null && a.contentHash === b.contentHash;
      const nearCopy = a.simhash !== null && b.simhash !== null && hammingDistance(a.simhash, b.simhash) <= 6;
      if (sameUrl || sameContent || nearCopy) union(a.id, b.id);
    }
  }
  const groups = new Map<string, string>();
  for (const d of docs) groups.set(d.id, `g-${find(d.id).slice(0, 8)}`);
  return groups;
}

/** Short public identifier for claim URLs. */
export function randomSlug(length = 10): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function slugify(input: string): string {
  return (
    foldDiacritics(input.toLowerCase())
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "x"
  );
}

/** Splits free text into URLs it contains (for sourced comments). */
export function extractUrls(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [];
  return [...new Set(found.map((u) => u.replace(/[.,;:!?]+$/, "")))].slice(0, 10);
}
