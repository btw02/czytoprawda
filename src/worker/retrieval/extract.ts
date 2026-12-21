/** Turns fetched HTML, plain text or text-based PDF into readable text plus metadata. */
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { LIMITS } from "@/lib/research-bounds";
import { sanitizeDisplayText } from "@/lib/text";
import { FetchRefused, type Fetched } from "./safe-fetch";

export type Extracted = {
  title: string | null;
  siteName: string | null;
  publishedAt: Date | null;
  language: string | null;
  text: string;
};

function decode(body: Buffer, charset: string | null): string {
  const sniff = body.subarray(0, 2048).toString("latin1");
  const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(sniff)?.[1] ?? null;
  const label = (charset ?? meta ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

export function cleanText(text: string): string {
  return sanitizeDisplayText(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, LIMITS.storedTextChars);
}

function parseDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1900 ? null : d;
}

export function extractHtml(html: string): Extracted {
  const { document } = parseHTML(html);
  const meta = (sel: string) => document.querySelector(sel)?.getAttribute("content") ?? null;
  const language = document.documentElement?.getAttribute("lang")?.slice(0, 2).toLowerCase() || null;
  const metaTitle = meta('meta[property="og:title"]') ?? document.querySelector("title")?.textContent ?? null;
  const siteName = meta('meta[property="og:site_name"]');
  const published =
    parseDate(meta('meta[property="article:published_time"]')) ??
    parseDate(meta('meta[name="date"]')) ??
    parseDate(meta('meta[itemprop="datePublished"]')) ??
    parseDate(document.querySelector("time[datetime]")?.getAttribute("datetime"));
  let text = "";
  let title = metaTitle;
  try {
    const article = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
    if (article?.textContent && article.textContent.trim().length > 200) {
      text = article.textContent;
      title = article.title || title;
    }
  } catch {
    // Fall back to the body text below.
  }
  if (!text) {
    for (const el of document.querySelectorAll("script, style, noscript, nav, footer, header, form, svg")) el.remove();
    text = document.body?.textContent ?? "";
  }
  return { title: title ? cleanText(title).slice(0, 500) : null, siteName: siteName ? cleanText(siteName).slice(0, 200) : null, publishedAt: published, language, text: cleanText(text) };
}

export async function extractPdf(body: Buffer): Promise<Extracted> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(body));
  const pages = Math.min(pdf.numPages, LIMITS.pdfPages);
  const parts: string[] = [];
  for (let i = 1; i <= pages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  const info = (await pdf.getMetadata().catch(() => null))?.info as { Title?: string; CreationDate?: string } | undefined;
  const text = cleanText(parts.join("\n\n"));
  if (text.length < 100) throw new FetchRefused("unsupported", "pdf_without_text");
  return { title: info?.Title ? cleanText(info.Title) : null, siteName: null, publishedAt: null, language: null, text };
}

export async function extract(f: Fetched): Promise<Extracted> {
  if (f.contentType === "application/pdf") return extractPdf(f.body);
  const decoded = decode(f.body, f.charset);
  if (f.contentType === "text/plain") return { title: null, siteName: null, publishedAt: null, language: null, text: cleanText(decoded) };
  return extractHtml(decoded);
}
