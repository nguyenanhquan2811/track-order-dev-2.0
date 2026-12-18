import { z } from "zod";

const requiredText = (label: string, maxLength: number) => z.string()
  .trim()
  .min(1, `${label} không được để trống.`)
  .max(maxLength, `${label} tối đa ${maxLength} ký tự.`);

const optionalText = (maxLength: number) => z.string()
  .trim()
  .max(maxLength, `Nội dung tối đa ${maxLength} ký tự.`)
  .transform((value) => value || null)
  .nullable()
  .optional();

export const vehicleFieldsSchema = z.object({
  name: requiredText("Tên xe", 60),
  licensePlate: requiredText("Biển số xe", 20)
    .transform((value) => value.toLocaleUpperCase("vi-VN")),
  vehicleType: requiredText("Loại xe", 60),
  capacity: optionalText(40),
  note: optionalText(500),
});

export const createVehicleSchema = vehicleFieldsSchema;

export const updateVehicleSchema = vehicleFieldsSchema.extend({
  id: z.number().int().positive(),
});

export const toggleVehicleActiveSchema = z.object({
  id: z.number().int().positive(),
  isActive: z.boolean(),
});

export type VehicleFields = z.infer<typeof vehicleFieldsSchema>;
