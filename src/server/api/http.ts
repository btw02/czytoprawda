/** Dispatches /api/v1 requests: origin check, body validation, errors, caching headers. */
import { ZodError } from "zod";
import { env } from "@/lib/env";
import { translator } from "@/i18n";
import { AppError, pgCode } from "../errors";
import { getViewer } from "../viewer";
import { openApiDocument } from "./openapi";
import { localeFor, matchRoute } from "./routes";

const MAX_BODY = 64 * 1024;

function json(status: number, data: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data ?? { ok: true }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  });
}

function trustedOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser clients; browsers always send Origin on cross-site writes
  const allowed = [env.appUrl, env.phoneOrigin, new URL(req.url).origin].filter(Boolean);
  return allowed.includes(origin);
}

export async function handleApi(req: Request, pathParts: string[]): Promise<Response> {
  const path = `/${pathParts.map(encodeURIComponent).join("/")}`;
  if (req.method === "GET" && path === "/openapi.json") return json(200, openApiDocument(env.appUrl));
  const match = matchRoute(req.method, path);
  let viewer = null;
  try {
    viewer = await getViewer(req.headers);
    const t = translator(localeFor(viewer, req));
    if (!match) return json(404, { error: { code: "not_found", message: t("errors.not_found") } });
    const { route, params } = match;
    if (route.method !== "GET" && !trustedOrigin(req)) throw new AppError("untrusted_origin", 403);
    if (route.access !== "public" && !viewer) throw new AppError("unauthorized", 401);
    let body: unknown = undefined;
    if (route.body) {
      const length = Number(req.headers.get("content-length") ?? 0);
      if (length > MAX_BODY) throw new AppError("payload_too_large", 413);
      const text = await req.text();
      if (text.length > MAX_BODY) throw new AppError("payload_too_large", 413);
      let raw: unknown;
      try {
        raw = text ? JSON.parse(text) : {};
      } catch {
        throw new AppError("invalid_json", 400);
      }
      body = route.body.parse(raw);
    }
    const result = await route.handler({ req, viewer, params, body, query: new URL(req.url).searchParams });
    const extra: Record<string, string> = {};
    if (result && typeof result === "object" && "setCookie" in result) extra["set-cookie"] = String((result as { setCookie: string }).setCookie);
    if (route.publicCache && !viewer) extra["cache-control"] = "public, max-age=30";
    return json(200, result ?? { ok: true }, extra);
  } catch (err) {
    const t = translator(localeFor(viewer, req));
    if (err instanceof AppError) {
      return json(err.status, { error: { code: err.code, message: t(`errors.${err.code}`), details: err.details } });
    }
    if (err instanceof ZodError) {
      return json(422, { error: { code: "validation_failed", message: t("errors.validation_failed"), details: { issues: err.issues.map((i) => ({ path: i.path.join("."), code: i.code })) } } });
    }
    const code = pgCode(err);
    if (code === "23514") return json(409, { error: { code: "invalid_transition", message: t("errors.invalid_transition") } });
    if (code === "23505") return json(409, { error: { code: "duplicate", message: t("errors.duplicate") } });
    if (code === "40P01" || code === "40001") return json(503, { error: { code: "retry_later", message: t("errors.retry_later") } });
    console.error(`[api] ${req.method} ${path} failed:`, err instanceof Error ? err.message : err);
    return json(500, { error: { code: "internal_error", message: t("errors.internal_error") } });
  }
}
