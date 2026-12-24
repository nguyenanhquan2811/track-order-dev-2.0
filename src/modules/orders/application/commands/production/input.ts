import { z } from "zod";

const intMax = 2_147_483_647; // Prisma Int / PostgreSQL INTEGER
const positiveInt = z.number().int().positive().max(intMax);
const version = z.number().int().nonnegative().max(intMax);
const entityId = z.string().regex(/^c[0-9a-z]{24,29}$/);
const snapshot = { orderId: positiveInt, orderVersion: version };
const caseRef = z.object({ caseId: entityId, cycle: positiveInt, caseVersion: version }).strict();
const active = { ...snapshot, case: caseRef };
const track = z.enum(["CUTTING", "PULLING"]);
// trim() is only used to check blankness; the stored string is the original input.
const verbatim = (max: number) => z.string().max(max).refine((value) => value.trim().length > 0);

export const productionAdvanceSchema = z.discriminatedUnion("action", [
  z.object({
    ...snapshot,
    case: caseRef.nullable(),
    action: z.literal("CREATE_CUT_ORDER"),
    cutOrderText: verbatim(10_000),
    requestedSlaText: verbatim(2_000),
    nextTrack: track,
  }).strict(),
  z.object({ ...active, action: z.literal("START_CUTTING") }).strict(),
  z.object({ ...active, action: z.literal("FINISH_CUTTING") }).strict(),
  z.object({
    ...active,
    action: z.literal("START_PULLING"),
    supplierId: entityId,
    procurementNote: z.string().max(1000).optional(),
  }).strict(),
  z.object({ ...active, action: z.literal("CONFIRM_WAREHOUSE_RECEIPT") }).strict(),
  z.object({ ...active, action: z.literal("SWITCH_TRACK"), targetTrack: track }).strict(),
]);

export const createProductionSupplierSchema = z.object({ name: z.string().trim().min(1).max(255) }).strict();
export type ProductionAdvanceInput = z.input<typeof productionAdvanceSchema>;
