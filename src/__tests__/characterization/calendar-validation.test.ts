import { describe, it, expect } from "vitest";
import { scheduleSettingsSchema } from "@/modules/calendar/schema";

describe("Calendar Schema Validation", () => {
    it("FIXED P0.10: invalidates when workEndTime is less than workStartTime", () => {
        const data = {
            workDays: "1,2,3,4,5",
            workStartTime: "17:00",
            workEndTime: "08:00"
        };
        const result = scheduleSettingsSchema.safeParse(data);
        
        expect(result.success).toBe(false); 
        if (!result.success) {
            expect(result.error.issues[0].message).toBe("Giờ kết thúc phải sau giờ bắt đầu");
        }
    });

    it("FIXED P0.10: invalidates when workEndTime is equal to workStartTime", () => {
        const data = {
            workDays: "1,2,3,4,5",
            workStartTime: "08:00",
            workEndTime: "08:00"
        };
        const result = scheduleSettingsSchema.safeParse(data);
        
        expect(result.success).toBe(false); 
    });

    it("allows valid formats", () => {
        const data = {
            workDays: "1,2",
            workStartTime: "08:00",
            workEndTime: "17:00"
        };
        const result = scheduleSettingsSchema.safeParse(data);
        expect(result.success).toBe(true);
    });
});
