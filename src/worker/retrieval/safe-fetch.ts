/**
 * Retrieval of public documents with SSRF protection (PLAN.md "Retrieval security"):
 * - only http/https on ports 80/443;
 * - every hostname is resolved and every address must be public unicast; the connection is
 *   pinned to the validated address, so DNS rebinding cannot redirect it;
 * - redirects are followed manually and each hop is validated again;
 * - size, content type and total time are limited; compressed bodies are limited after decoding.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import zlib from "node:zlib";
import ipaddr from "ipaddr.js";
import { LIMITS } from "@/lib/research-bounds";

export class FetchRefused extends Error {
  constructor(public readonly status: "blocked" | "too_large" | "unsupported" | "timeout" | "inaccessible" | "error", message: string, public readonly httpStatus?: number) {
    super(message);
  }
}

/** True only for globally routable unicast addresses. */
export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let ip = ipaddr.parse(address);
  if (ip.kind() === "ipv6" && (ip as ipaddr.IPv6).isIPv4MappedAddress()) ip = (ip as ipaddr.IPv6).toIPv4Address();
  return ip.range() === "unicast";
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

export function checkUrl(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, reason: "protocol" };
  if (url.username || url.password) return { ok: false, reason: "credentials_in_url" };
  if (url.port && url.port !== "80" && url.port !== "443") return { ok: false, reason: "port" };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, reason: "local_host" };
  }
  if (ipaddr.isValid(host) && !isPublicAddress(host)) return { ok: false, reason: "private_address" };
  return { ok: true, url };
}

export type AddressPolicy = (address: string) => boolean;

function pinnedLookup(policy: AddressPolicy): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = (addresses as unknown as LookupAddress[]) ?? [];
      const bad = list.find((a) => !policy(a.address));
      if (list.length === 0 || bad) {
        return callback(Object.assign(new Error(`blocked address for ${hostname}`), { code: "EBLOCKED" }), "", 0);
      }
      if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
      const first = list[0]!;
      callback(null, first.address, first.family);
    });
  };
}

export type Fetched = {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  contentType: string;
  charset: string | null;
  body: Buffer;
};

const ACCEPTED_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "application/pdf"];

export type FetchOptions = { policy?: AddressPolicy; timeoutMs?: number; userAgent?: string; allowedPorts?: string[] };

export async function safeFetch(rawUrl: string, opts: FetchOptions = {}): Promise<Fetched> {
  const policy = opts.policy ?? isPublicAddress;
  const deadline = Date.now() + (opts.timeoutMs ?? LIMITS.fetchTimeoutMs);
  let current = rawUrl;
  for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
    const check = checkUrl(current);
    if (!check.ok) {
      // Only tests pass a custom policy; it may allow a test port and decides on IP literals below.
      const bypassable =
        opts.policy !== undefined &&
        ((check.reason === "port" && Boolean(opts.allowedPorts?.includes(new URL(current).port))) || check.reason === "private_address");
      if (!bypassable) throw new FetchRefused("blocked", check.reason);
    }
    const url = new URL(current);
    // IP-literal hosts are never resolved through DNS, so the address policy is applied here.
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (ipaddr.isValid(literal) && !policy(literal)) throw new FetchRefused("blocked", "private_address");
    const res = await requestOnce(url, policy, deadline, opts.userAgent ?? "czytoprawda-research/1.0");
    if (res.status >= 300 && res.status < 400 && res.location) {
      current = new URL(res.location, url).toString();
      continue;
    }
    if (res.status >= 400) throw new FetchRefused("inaccessible", `http_${res.status}`, res.status);
    return { requestedUrl: rawUrl, finalUrl: url.toString(), status: res.status, contentType: res.contentType, charset: res.charset, body: res.body };
  }
  throw new FetchRefused("blocked", "too_many_redirects");
}

type RawResponse = { status: number; location?: string; contentType: string; charset: string | null; body: Buffer };

function requestOnce(url: URL, policy: AddressPolicy, deadline: number, userAgent: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new FetchRefused("timeout", "deadline"));
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        lookup: pinnedLookup(policy),
        headers: {
          "user-agent": userAgent,
          accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8",
          "accept-language": "pl,en;q=0.8",
          "accept-encoding": "gzip, deflate, br",
        },
        timeout: remaining,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location, contentType: "", charset: null, body: Buffer.alloc(0) });
        }
        const [type = "", ...params] = String(res.headers["content-type"] ?? "").split(";").map((s) => s.trim().toLowerCase());
        const charset = params.find((p) => p.startsWith("charset="))?.slice(8).replace(/"/g, "") ?? null;
        if (status < 400 && !ACCEPTED_TYPES.includes(type)) {
          res.destroy();
          return reject(new FetchRefused("unsupported", `content_type:${type || "unknown"}`, status));
        }
        const limit = type === "application/pdf" ? LIMITS.fetchBytesPdf : LIMITS.fetchBytesHtml;
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > limit * 4) {
          res.destroy();
          return reject(new FetchRefused("too_large", "content_length", status));
        }
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip" ? res.pipe(zlib.createGunzip()) :
          encoding === "deflate" ? res.pipe(zlib.createInflate()) :
          encoding === "br" ? res.pipe(zlib.createBrotliDecompress()) : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > limit) {
            res.destroy();
            stream.destroy();
            reject(new FetchRefused("too_large", "body", status));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ status, contentType: type, charset, body: Buffer.concat(chunks) }));
        stream.on("error", (e) => reject(new FetchRefused("error", `decode:${e.message}`, status)));
      },
    );
    req.on("timeout", () => req.destroy(new FetchRefused("timeout", "timeout")));
    req.on("error", (e: Error & { code?: string }) => {
      if (e instanceof FetchRefused) return reject(e);
      if (e.code === "EBLOCKED") return reject(new FetchRefused("blocked", "private_address"));
      reject(new FetchRefused("inaccessible", e.code ?? e.message));
    });
    req.end();
  });
}
