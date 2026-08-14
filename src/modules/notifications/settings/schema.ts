import { z } from "zod";

export const updateNotificationRulesSchema = z.object({
    rules: z.array(z.object({
        id: z.coerce.number().int().positive(),
        requiredPermissionId: z.coerce.number().int().positive(),
        enabled: z.boolean(),
    })).min(1, "Cần ít nhất một notification rule."),
});
