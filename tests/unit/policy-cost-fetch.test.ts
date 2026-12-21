import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { challengeThresholdMet, gradeBand } from "@/lib/policy";
import { maxCost, PRICING, usageCost } from "@/lib/pricing";
import { STAGE_BOUNDS } from "@/lib/research-bounds";
import { wilson } from "@/server/community";
import { checkUrl, isPublicAddress, safeFetch } from "@/worker/retrieval/safe-fetch";
import { extractHtml } from "@/worker/retrieval/extract";
import { classifyError, usageOf } from "@/worker/provider/openai";
import { APIConnectionTimeoutError, APIError } from "openai";

describe("trial policy", () => {
  it("challenge threshold needs 10 eligible supporters and 75% of eligible voters", () => {
    expect(challengeThresholdMet(9, 0)).toBe(false);
    expect(challengeThresholdMet(10, 0)).toBe(true);
    expect(challengeThresholdMet(10, 4)).toBe(false); // 71%
    expect(challengeThresholdMet(12, 4)).toBe(true); // 75%
  });
  it("grade bands follow the proposed v1 calculation", () => {
    expect(gradeBand(19, 19)).toBe("insufficient_history");
    expect(gradeBand(20, 18)).toBe("mostly_supported");
    expect(gradeBand(20, 17)).toBe("mixed");
    expect(gradeBand(20, 12)).toBe("mixed");
    expect(gradeBand(20, 11)).toBe("frequent_inaccuracies");
  });
  it("Wilson intervals are wide for few participants and narrow for many", () => {
    const few = wilson(1, 2);
    const many = wilson(500, 1000);
    expect(few.high - few.low).toBeGreaterThan(0.6);
    expect(many.high - many.low).toBeLessThan(0.07);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe("costs", () => {
  const p = PRICING["gpt-6.1-sol"]!;
  it("computes measured cost from reported usage", () => {
    // 20k uncached input, 3k output, 3 searches ≈ the plan's illustrative US$0.10
    expect(usageCost(p, { inputTokens: 20000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 3000, reasoningTokens: 0, webSearchCalls: 3 })).toBeCloseTo(0.1, 6);
    expect(usageCost(p, { inputTokens: 10000, cachedTokens: 10000, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0, webSearchCalls: 0 })).toBeCloseTo(0.001, 6);
  });
  it("reserves at least the worst case of each stage", () => {
    for (const b of Object.values(STAGE_BOUNDS)) {
      expect(maxCost(p, b)).toBeGreaterThanOrEqual(usageCost(p, { inputTokens: b.maxInputTokens, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: b.maxOutputTokens, reasoningTokens: 0, webSearchCalls: b.maxToolCalls }));
    }
  });
  it("reads usage and web-search calls from a Responses API result", () => {
    const u = usageOf({ id: "r", output_text: "{}", output: [{ type: "web_search_call" }, { type: "web_search_call" }, { type: "message" }], usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 40, cache_write_tokens: 10 }, output_tokens_details: { reasoning_tokens: 5 } } });
    expect(u).toEqual({ inputTokens: 100, cachedTokens: 40, cacheWriteTokens: 10, outputTokens: 20, reasoningTokens: 5, webSearchCalls: 2 });
  });
  it("treats lost connections as uncertain and HTTP errors as definite", () => {
    expect(classifyError(new APIConnectionTimeoutError()).certainty).toBe("uncertain");
    const e429 = APIError.generate(429, { error: { message: "slow down" } }, "rate", new Headers());
    expect(classifyError(e429)).toMatchObject({ certainty: "definite", code: "provider_rate_limited" });
    const e500 = APIError.generate(500, { error: { message: "x" } }, "x", new Headers());
    expect(classifyError(e500)).toMatchObject({ certainty: "definite", code: "provider_error" });
    expect(classifyError(new Error("?"))).toMatchObject({ certainty: "uncertain" });
  });
});

describe("retrieval security", () => {
  it("accepts only public unicast addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["8.8.8.8", "2001:4860:4860::8888", "151.101.1.69"]) expect(isPublicAddress(ip), ip).toBe(true);
  });
  it("rejects unsafe URLs before any connection", () => {
    for (const u of ["file:///etc/passwd", "ftp://example.org", "http://localhost/", "http://127.0.0.1/", "http://[::1]/", "http://user:pw@example.org/", "http://example.org:8080/", "http://intranet.local/", "http://169.254.169.254/latest/meta-data"]) {
      expect(checkUrl(u).ok, u).toBe(false);
    }
    expect(checkUrl("https://www.gov.pl/").ok).toBe(true);
  });

  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/redirect-private") {
        res.writeHead(302, { location: "http://169.254.169.254/latest" });
        return res.end();
      }
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "text/html" });
        const chunk = "x".repeat(1024 * 1024);
        for (let i = 0; i < 5; i++) res.write(chunk);
        return res.end();
      }
      if (req.url === "/binary") {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        return res.end("bin");
      }
      if (req.url === "/slow") return setTimeout(() => res.end("late"), 3000);
      res.writeHead(200, { "content-type": "text/html; charset=iso-8859-2" });
      res.end(Buffer.from("<html lang=pl><head><title>Test</title></head><body><p>Zawartość strony</p></body></html>", "latin1"));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const testOpts = () => ({ policy: (a: string) => a === "127.0.0.1", allowedPorts: [String(port)] });

  it("refuses local servers under the default policy", async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({ status: "blocked" });
  });
  it("re-validates every redirect hop", async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/redirect-private`, testOpts())).rejects.toMatchObject({ status: "blocked" });
  });
  it("enforces size, type and time limits", async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/big`, testOpts())).rejects.toMatchObject({ status: "too_large" });
    await expect(safeFetch(`http://127.0.0.1:${port}/binary`, testOpts())).rejects.toMatchObject({ status: "unsupported" });
    await expect(safeFetch(`http://127.0.0.1:${port}/slow`, { ...testOpts(), timeoutMs: 500 })).rejects.toMatchObject({ status: "timeout" });
  });
  it("fetches allowed pages and records the charset", async () => {
    const f = await safeFetch(`http://127.0.0.1:${port}/`, testOpts());
    expect(f.charset).toBe("iso-8859-2");
  });
});

describe("extraction", () => {
  it("extracts readable text and metadata without executing anything", () => {
    const html = `<html lang="pl"><head><title>Tytuł</title><meta property="og:site_name" content="Gazeta"><meta property="article:published_time" content="2025-03-01T10:00:00Z"><script>alert(1)</script></head><body><nav>menu</nav><article><h1>Nagłówek</h1>${"<p>Długi akapit treści artykułu o ważnych sprawach publicznych. </p>".repeat(10)}</article></body></html>`;
    const e = extractHtml(html);
    expect(e.siteName).toBe("Gazeta");
    expect(e.language).toBe("pl");
    expect(e.publishedAt?.toISOString()).toBe("2025-03-01T10:00:00.000Z");
    expect(e.text).toContain("Długi akapit");
    expect(e.text).not.toContain("alert(1)");
  });
});
