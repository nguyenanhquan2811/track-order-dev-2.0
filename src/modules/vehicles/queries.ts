import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/db";
import { formatVehicleInfo } from "./presentation";
import type { VehicleListItem, VehicleOption } from "./types";
import type { Actor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";

export async function getVehicles(search?: string): Promise<VehicleListItem[]> {
  const term = search?.trim();
  const where: Prisma.VehicleWhereInput = term
    ? {
        OR: [
          { name: { contains: term, mode: "insensitive" } },
          { licensePlate: { contains: term, mode: "insensitive" } },
          { vehicleType: { contains: term, mode: "insensitive" } },
          { capacity: { contains: term, mode: "insensitive" } },
        ],
      }
    : {};

  return prisma.vehicle.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { licensePlate: "asc" }],
  });
}

export async function getActiveVehicleOptions(actor: Actor): Promise<VehicleOption[]> {
  if (!authorizeBusinessAction(actor, BUSINESS_ACTIONS.VEHICLE.OPTIONS_VIEW, undefined).allowed) return [];
  const vehicles = await prisma.vehicle.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      licensePlate: true,
      vehicleType: true,
      capacity: true,
    },
    orderBy: [{ licensePlate: "asc" }, { name: "asc" }],
  });

  return vehicles.map((vehicle) => ({
    id: vehicle.id,
    label: formatVehicleInfo(vehicle),
  }));
}
