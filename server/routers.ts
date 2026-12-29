import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { ENV } from "./_core/env";
import {
  getSessionCookieName,
  getSessionCookieOptions,
} from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";

const giphySearchInput = z.object({
  type: z.enum(["gif", "sticker"]).default("gif"),
  query: z.string().trim().max(50).default(""),
  limit: z.number().int().min(6).max(30).default(24),
  cursor: z.number().int().min(0).max(499).default(0),
});

const giphyImage = z.object({
  url: z.string().url().refine((url) => url.startsWith("https://")),
  width: z.union([z.string(), z.number()]).optional(),
  height: z.union([z.string(), z.number()]).optional(),
});
const giphyItem = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  images: z.object({
    original: giphyImage,
    fixed_width: giphyImage.optional(),
    preview_gif: giphyImage.optional(),
    fixed_width_small: giphyImage.optional(),
  }),
});
const giphyPayload = z.object({
  data: z.array(z.unknown()),
  pagination: z.object({ total_count: z.number().int().nonnegative().optional() }).optional(),
});

export const appRouter = router({
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(getSessionCookieName(ctx.req), {
        ...cookieOptions,
        maxAge: -1,
      });
      return {
        success: true,
      } as const;
    }),
  }),

  giphy: router({
    search: publicProcedure.input(giphySearchInput).query(async ({ input }) => {
      const apiKey = ENV.giphyApiKey.trim();
      if (!apiKey) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "GIF search is not configured yet.",
        });
      }

      const resource = input.type === "sticker" ? "stickers" : "gifs";
      const action = input.query ? "search" : "trending";
      const params = new URLSearchParams({
        api_key: apiKey,
        limit: String(input.limit),
        offset: String(input.cursor),
        rating: "pg-13",
        lang: "en",
      });
      if (input.query) params.set("q", input.query);

      let response: Response;
      try {
        response = await fetch(
          `https://api.giphy.com/v1/${resource}/${action}?${params.toString()}`,
          { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) },
        );
      } catch {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "GIPHY search is temporarily unavailable.",
        });
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "GIF search is not configured correctly.",
          });
        }
        if (response.status === 429) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "Too many GIF searches. Please wait a moment and try again.",
          });
        }
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "GIPHY search is temporarily unavailable.",
        });
      }

      let payload: z.infer<typeof giphyPayload>;
      try {
        payload = giphyPayload.parse(await response.json());
      } catch {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "GIPHY returned an unreadable response.",
        });
      }

      const items = payload.data.slice(0, input.limit).flatMap((value) => {
        const parsed = giphyItem.safeParse(value);
        if (!parsed.success) return [];
        const item = parsed.data;
        const original = item.images.original;
        const preview = item.images.fixed_width || item.images.preview_gif || item.images.fixed_width_small || original;

        const width = Number(original.width || preview.width || 240);
        const height = Number(original.height || preview.height || 180);
        return [{ id: item.id, type: input.type, title: item.title || `${input.type} from GIPHY`, url: original.url, previewUrl: preview.url, width: Number.isFinite(width) && width > 0 ? width : 240, height: Number.isFinite(height) && height > 0 ? height : 180 }];
      });

      const nextCursor = input.cursor + input.limit;
      const hasMore = nextCursor < 500 && (
        payload.pagination?.total_count !== undefined
          ? nextCursor < payload.pagination.total_count
          : payload.data.length >= input.limit
      );
      return { items, ...(hasMore ? { nextCursor } : {}) };
    }),
  }),

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;
