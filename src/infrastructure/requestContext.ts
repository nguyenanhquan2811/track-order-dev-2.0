import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { nanoid } from "nanoid";

interface RequestContext {
  requestId: string;
  actorId?: number;
  startTime: number;
}

const asyncLocalStorage = new AsyncLocalStorage<RequestContext>();

export function withRequestContext<T>(
  handler: () => Promise<T>,
  actorId?: number
): Promise<T> {
  const context: RequestContext = {
    requestId: nanoid(),
    actorId,
    startTime: Date.now(),
  };

  return asyncLocalStorage.run(context, handler);
}

export function getRequestContext(): RequestContext | undefined {
  return asyncLocalStorage.getStore();
}
