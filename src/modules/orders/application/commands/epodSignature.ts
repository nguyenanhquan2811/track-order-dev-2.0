import "server-only";
import { orderErrors, orderResult, type OrderOperationResult } from "../../domain/types";

/**
 * Decode and compress an ePOD PNG data URL outside a DB transaction
 * so sharp never runs while holding row locks.
 */
export async function decodeAndCompressEpodSignature(
  signatureDataUrl: string,
): Promise<OrderOperationResult<Buffer>> {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(signatureDataUrl);
  if (!match || match[1].length > 350000) return orderResult.failure(orderErrors.invalidUpload());
  const raw = Buffer.from(match[1], "base64");
  if (raw.length < 100 || raw.length > 262144) return orderResult.failure(orderErrors.invalidUpload());
  try {
    const sharp = (await import("sharp")).default;
    const image = sharp(raw, { limitInputPixels: 1_000_000, animated: false });
    const metadata = await image.metadata();
    if (
      metadata.format !== "png" ||
      !metadata.width ||
      !metadata.height ||
      metadata.width > 1600 ||
      metadata.height > 1200
    ) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
    const decoded = await image
      .clone()
      .flatten({ background: "white" })
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    let inkPixels = 0;
    for (let i = 0; i < decoded.data.length; i += decoded.info.channels) {
      if (decoded.data[i] < 180 && decoded.data[i + 1] < 180 && decoded.data[i + 2] < 180) {
        inkPixels++;
      }
    }
    if (inkPixels < 8) return orderResult.failure(orderErrors.invalidUpload());
    const compressed = await sharp(raw, { limitInputPixels: 1_000_000, animated: false })
      .png({ compressionLevel: 9, palette: true })
      .toBuffer();
    if (compressed.length < 100 || compressed.length > 262144) {
      return orderResult.failure(orderErrors.invalidUpload());
    }
    return orderResult.success(compressed);
  } catch {
    return orderResult.failure(orderErrors.invalidUpload());
  }
}
