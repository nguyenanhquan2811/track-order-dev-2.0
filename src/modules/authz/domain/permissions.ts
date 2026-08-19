import { PERMISSIONS } from "@/permissions/registry";

/** Authz aliases backed by the canonical permission registry. */
export const AUTHZ_PERMISSIONS = {
  ORDER: {
    /** See all orders system-wide (admin, coordinator, accountant) */
    VIEW_ENTIRE: PERMISSIONS.ORDER.VIEW_ENTIRE,
    /** Update basic order information */
    UPDATE_BASIC: PERMISSIONS.ORDER.UPDATE_BASIC,
  },
} as const;
