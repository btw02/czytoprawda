import { z } from "zod";
import { ROUTES } from "./routes";

export function openApiDocument(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of ROUTES) {
    const parameters = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    if (r.idempotencyKey) parameters.push({ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } } as never);
    const op: Record<string, unknown> = {
      summary: r.summary,
      tags: [r.tag],
      "x-access": r.access,
      parameters,
      responses: {
        "200": { description: "OK", content: { "application/json": { schema: { type: "object" } } } },
        "4XX": { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
      ...(r.access !== "public" ? { security: [{ session: [] }] } : {}),
    };
    if (r.body) op.requestBody = { required: true, content: { "application/json": { schema: z.toJSONSchema(r.body, { io: "input", unrepresentable: "any" }) } } };
    (paths[`/api/v1${r.path}`] ??= {})[r.method.toLowerCase()] = op;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "czytoprawda API",
      version: "1",
      description: "Versioned HTTP API used by the web interface and future native clients. Mutating requests from browsers must come from a trusted origin. Authentication endpoints are served by Better Auth under /api/auth.",
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: { session: { type: "apiKey", in: "cookie", name: "better-auth.session_token" } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, details: { type: "object" } }, required: ["code", "message"] } } },
      },
    },
    paths,
  };
}
