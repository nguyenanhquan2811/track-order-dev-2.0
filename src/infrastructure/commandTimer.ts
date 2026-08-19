import "server-only";
import { logger } from "./logger";
import { getRequestContext, withRequestContext } from "./requestContext";

export async function withCommandTimer<T>(
  commandName: string,
  fn: () => Promise<T>
): Promise<T> {
  const run = async () => {
    const context = getRequestContext();
    const startTime = Date.now();

    logger.info(`Started command ${commandName}`, {
      command: commandName,
      requestId: context?.requestId,
      actorId: context?.actorId,
    });

    try {
      const result = await fn();
      const duration = Date.now() - startTime;

      logger.info(`Completed command ${commandName}`, {
        command: commandName,
        requestId: context?.requestId,
        actorId: context?.actorId,
        duration,
      });

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
    
      logger.error(`Error in command ${commandName}`, {
        command: commandName,
        requestId: context?.requestId,
        actorId: context?.actorId,
        duration,
        error: error instanceof Error ? error.message : String(error),
      });

      throw error;
    }
  };

  return getRequestContext() ? run() : withRequestContext(run);
}
