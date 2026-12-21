/** Errors with a stable code (used by API clients) and an HTTP status. Messages are translated by code. */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
    this.name = "AppError";
  }
}

export const notFound = (what = "not_found") => new AppError(what, 404);
export const forbidden = (code = "forbidden", details?: Record<string, unknown>) => new AppError(code, 403, details);
export const conflict = (code: string, details?: Record<string, unknown>) => new AppError(code, 409, details);
export const invalid = (code: string, details?: Record<string, unknown>) => new AppError(code, 422, details);
export const unauthorized = () => new AppError("unauthorized", 401);

/** PostgreSQL error code of a driver error, if any (23505 unique violation, 23514 check violation, ...). */
export function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 5 && e; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}
