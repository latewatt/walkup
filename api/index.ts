import { createServerApp } from "../server/index.js";

export const maxDuration = 60;

let cachedApp: ReturnType<typeof createServerApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createServerApp();
  }
  return cachedApp;
}

function handle(request: Request): Response | Promise<Response> {
  return getApp().fetch(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
export const OPTIONS = handle;
