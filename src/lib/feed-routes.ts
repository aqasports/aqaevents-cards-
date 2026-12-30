/** Turns feed and YELL functions into coach app and members app routes: sign-in, limits, error answers. */
import { NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { requireCoachSession } from "@/lib/coach-auth";
import { memberError, memberJson, readJsonBody, requireMemberAuth } from "@/lib/member-auth";
import { checkAndIncrement } from "@/lib/rate-limit";
import { FeedError } from "@/lib/feed";
import type { ZodTypeAny, z } from "zod";

/** Next type checks every route against its own address: the ones without [id] receive no id. */
type Params = { params: Promise<Record<string, string | string[] | undefined>> };
interface Limit {
  name: string;
  max: number;
  windowMs: number;
}
interface Options<S extends ZodTypeAny> {
  body?: S;
  limit?: Limit;
  status?: number;
}
type Coach = NonNullable<Awaited<ReturnType<typeof requireCoachSession>>["coach"]>;

export const LIMITS = {
  like: { name: "feed_like", max: 120, windowMs: 10 * 60_000 },
  comment: { name: "feed_comment", max: 20, windowMs: 10 * 60_000 },
  report: { name: "feed_report", max: 20, windowMs: 24 * 60 * 60_000 },
  post: { name: "coach_post", max: 10, windowMs: 60 * 60_000 },
  upload: { name: "media_sign", max: 60, windowMs: 60 * 60_000 },
} satisfies Record<string, Limit>;

const NO_STORE = { "Cache-Control": "no-store" } as const;
const coachError = (code: string, status: number) => NextResponse.json({ error: code, code }, { status, headers: NO_STORE });

async function idOf(ctx?: Params): Promise<string> {
  const id = (await ctx?.params)?.id;
  return typeof id === "string" && id.length <= 64 ? id : "";
}

export function coachRoute<S extends ZodTypeAny = ZodTypeAny>(
  name: string,
  options: Options<S>,
  handler: (ctx: {
    req: NextRequest;
    id: string;
    coach: Coach;
    isAssistant: boolean;
    viewer: { kind: "coach"; coachId: string };
    body: z.output<S>;
  }) => Promise<unknown>
) {
  return async (req: NextRequest, ctx: Params): Promise<NextResponse> => {
    const { error, coach, role } = await requireCoachSession(req);
    if (error || !coach) return error as NextResponse;
    try {
      const parsed = options.body?.safeParse(await readJsonBody(req));
      if (parsed && !parsed.success) return coachError("INVALID_REQUEST", 400);
      if (options.limit) {
        const { limited } = await checkAndIncrement(`${options.limit.name}:coach:${coach.id}`, options.limit);
        if (limited) return coachError("RATE_LIMITED", 429);
      }
      const result = await handler({
        req,
        id: await idOf(ctx),
        coach,
        isAssistant: role === "assistant",
        viewer: { kind: "coach", coachId: coach.id },
        body: parsed?.data,
      });
      if (result instanceof NextResponse) return result;
      return NextResponse.json(result ?? { ok: true }, { status: options.status ?? 200, headers: NO_STORE });
    } catch (err) {
      if (err instanceof FeedError) return coachError(err.code, err.status);
      logger.error(`[coach/${name}] failed:`, err);
      return coachError("SERVER_ERROR", 500);
    }
  };
}

export function familyRoute<S extends ZodTypeAny = ZodTypeAny>(
  name: string,
  options: Options<S>,
  handler: (ctx: {
    req: NextRequest;
    id: string;
    viewer: { kind: "family"; accountId: string };
    body: z.output<S>;
  }) => Promise<unknown>
) {
  return async (req: NextRequest, ctx: Params): Promise<NextResponse> => {
    const auth = requireMemberAuth(req);
    if (!auth.ok) return auth.response;
    try {
      const parsed = options.body?.safeParse(await readJsonBody(req));
      if (parsed && !parsed.success) return memberError("INVALID_REQUEST", 400);
      if (options.limit) {
        const { limited } = await checkAndIncrement(`${options.limit.name}:family:${auth.accountId}`, options.limit);
        if (limited) return memberError("RATE_LIMITED", 429);
      }
      const result = await handler({
        req,
        id: await idOf(ctx),
        viewer: { kind: "family", accountId: auth.accountId },
        body: parsed?.data,
      });
      return memberJson(result ?? { ok: true }, options.status ?? 200);
    } catch (err) {
      if (err instanceof FeedError) return memberError(err.code === "NOT_FOUND" ? "NOT_FOUND" : "INVALID_REQUEST", err.status);
      logger.error(`[members/${name}] failed:`, err);
      return memberError("SERVER_ERROR", 500);
    }
  };
}

export { coachError };
