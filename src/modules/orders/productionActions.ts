"use server";

import { withCommandTimer } from "@/infrastructure/commandTimer";
import { advanceProductionCommand } from "./application/commands/production/commands";

export async function advanceProductionAction(input: unknown) {
  return withCommandTimer("production.advance", () => advanceProductionCommand(input));
}
