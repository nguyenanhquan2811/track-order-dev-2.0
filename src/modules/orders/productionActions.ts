"use server";

import { withCommandTimer } from "@/infrastructure/commandTimer";
import {
  advanceProductionCommand,
  createProductionSupplierCommand,
} from "./application/commands/production/commands";

export async function advanceProductionAction(input: unknown) {
  return withCommandTimer("production.advance", () => advanceProductionCommand(input));
}

export async function createProductionSupplierAction(input: unknown) {
  return withCommandTimer("production.createSupplier", () => createProductionSupplierCommand(input));
}
