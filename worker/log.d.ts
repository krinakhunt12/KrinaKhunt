// Types for log.js, for the TypeScript files that import it.
export function log(request: Request, env: object, ctx: { waitUntil(promise: Promise<unknown>): void }, event: string, status: number, level?: string): void;
