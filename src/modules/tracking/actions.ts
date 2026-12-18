"use server";

import {
  generateTrackingLinkCommand as generateTrackingLink,
  revokeTrackingLinksCommand as revokeTrackingLinks,
} from "./application/generateTrackingLink";

export async function generateTrackingLinkCommand(orderCode: string) {
  return generateTrackingLink(orderCode);
}

export async function revokeTrackingLinksCommand(orderCode: string) {
  return revokeTrackingLinks(orderCode);
}
