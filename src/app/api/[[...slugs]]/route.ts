import { app } from "@/server/elysia";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const GET = app.handle;
export const POST = app.handle;
export const PUT = app.handle;
export const PATCH = app.handle;
export const DELETE = app.handle;
export const OPTIONS = app.handle;
export const HEAD = app.handle;
