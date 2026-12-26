"use server";

import {
  acceptComplaintCommand,
  cancelComplaintCommand,
  createComplaintCommand,
  decideComplaintCommand,
  resolveComplaintCommand,
  returnComplaintToReviewCommand,
  updateComplaintCommand,
} from "./application/commands/complaintCommands";
import {
  deleteComplaintPhotoCommand,
  finalizeComplaintPhotosCommand,
  issueComplaintPhotoUploadUrlCommand,
} from "./application/commands/complaintPhotos";

export async function createComplaint(input: unknown) {
  return createComplaintCommand(input);
}

export async function updateComplaint(input: unknown) {
  return updateComplaintCommand(input);
}

export async function acceptComplaint(input: unknown) {
  return acceptComplaintCommand(input);
}

export async function decideComplaint(input: unknown) {
  return decideComplaintCommand(input);
}

export async function returnComplaintToReview(input: unknown) {
  return returnComplaintToReviewCommand(input);
}

export async function resolveComplaint(input: unknown) {
  return resolveComplaintCommand(input);
}

export async function cancelComplaint(input: unknown) {
  return cancelComplaintCommand(input);
}

export async function issueComplaintPhotoUploadUrl(input: unknown) {
  return issueComplaintPhotoUploadUrlCommand(input);
}

export async function finalizeComplaintPhotos(input: unknown) {
  return finalizeComplaintPhotosCommand(input);
}

export async function deleteComplaintPhoto(input: unknown) {
  return deleteComplaintPhotoCommand(input);
}
