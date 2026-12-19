import { Elysia, t } from "elysia";
import { getBio, updateBio } from "@/server/services/bio";
import { authPlugin } from "../context";
import { mapServiceError } from "../utils/service-error";

export const bioRouter = new Elysia({ prefix: "/bio" })
  .use(authPlugin)
  .get("/", async ({ db }) => getBio(db))
  .put(
    "/",
    async ({ db, body }) => {
      const result = await updateBio(body, db);
      if (!result.ok) {
        return mapServiceError(result.code, result.message);
      }

      return result.data;
    },
    {
      isAdmin: true,
      rateLimit: { key: "bio:update", limit: 20, windowMs: 60_000 },
      body: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
        role: t.Optional(t.String({ minLength: 1, maxLength: 150 })),
        avatar: t.Optional(t.String({ minLength: 1, maxLength: 500 })),
        greeting: t.Optional(t.String({ minLength: 1, maxLength: 150 })),
        content: t.Optional(t.String({ minLength: 1, maxLength: 20_000 })),
      }),
    },
  );
