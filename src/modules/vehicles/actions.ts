"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { logger } from "@/infrastructure/logger";
import { AuthorizationError, requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import {
  createVehicleSchema,
  toggleVehicleActiveSchema,
  updateVehicleSchema,
} from "./schema";

type VehicleActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

function vehicleError(error: unknown): string {
  if (error instanceof AuthorizationError) {
    return "Bạn không có quyền quản lý danh mục xe.";
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return "Biển số xe đã tồn tại trong danh mục.";
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return "Xe không còn tồn tại trong danh mục.";
  }
  return "Không thể lưu thông tin xe. Vui lòng thử lại.";
}

function revalidateVehicleViews() {
  revalidatePath("/settings/vehicles");
  revalidatePath("/orders");
}

export async function createVehicleAction(input: unknown): Promise<VehicleActionResult> {
  try {
    await requireBusinessActionV1(BUSINESS_ACTIONS.VEHICLE.CREATE, undefined);
    const parsed = createVehicleSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "Thông tin xe chưa hợp lệ." };
    }

    await prisma.vehicle.create({ data: parsed.data });
    revalidateVehicleViews();
    return { success: true, message: "Đã thêm xe vào danh mục." };
  } catch (error) {
    logger.error("Không thể tạo xe", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, error: vehicleError(error) };
  }
}

export async function updateVehicleAction(input: unknown): Promise<VehicleActionResult> {
  try {
    await requireBusinessActionV1(BUSINESS_ACTIONS.VEHICLE.UPDATE, undefined);
    const parsed = updateVehicleSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "Thông tin xe chưa hợp lệ." };
    }

    const { id, ...data } = parsed.data;
    await prisma.vehicle.update({ where: { id }, data });
    revalidateVehicleViews();
    return { success: true, message: "Đã cập nhật thông tin xe." };
  } catch (error) {
    logger.error("Không thể cập nhật xe", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, error: vehicleError(error) };
  }
}

export async function toggleVehicleActiveAction(input: unknown): Promise<VehicleActionResult> {
  try {
    await requireBusinessActionV1(BUSINESS_ACTIONS.VEHICLE.ACTIVE_STATUS_UPDATE, undefined);
    const parsed = toggleVehicleActiveSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Thông tin trạng thái xe chưa hợp lệ." };

    await prisma.vehicle.update({
      where: { id: parsed.data.id },
      data: { isActive: parsed.data.isActive },
    });
    revalidateVehicleViews();
    return {
      success: true,
      message: parsed.data.isActive ? "Xe đã hoạt động trở lại." : "Xe đã được ngừng sử dụng.",
    };
  } catch (error) {
    logger.error("Không thể cập nhật trạng thái xe", { errorType: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, error: vehicleError(error) };
  }
}
