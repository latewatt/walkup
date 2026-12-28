/** Off: reading a page has not been tried on a real person's handwriting, so no photo button is shown. */
export const PHOTO_ON: boolean = false;

/**
 * Client-side preparation for notebook page photos.
 * Resizes to at most 1600 px on the long side, respects camera EXIF rotation,
 * and encodes a JPEG under 2 MB. The photo stays in memory only, never stored.
 */

export const MAX_PHOTO_LONG_SIDE = 1600;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const INITIAL_JPEG_QUALITY = 0.85;
export const JPEG_QUALITY_STEPS = [0.85, 0.72, 0.6, 0.48, 0.36] as const;

export interface PhotoDimensions {
  width: number;
  height: number;
}

export type PreparePhotoResult =
  | {
      ok: true;
      blob: Blob;
      width: number;
      height: number;
      quality: number;
      objectUrl: string;
    }
  | {
      ok: false;
      code: "UNREADABLE_PHOTO" | "PHOTO_TOO_LARGE";
    };

/**
 * Computes upright target dimensions so the longer side is at most `maxLongSide`
 * without upscaling smaller images.
 */
export function fitPhotoSize(
  width: number,
  height: number,
  maxLongSide: number = MAX_PHOTO_LONG_SIDE,
): PhotoDimensions {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error("Invalid photo dimensions");
  }
  const limit = Math.max(1, Math.round(maxLongSide));
  const longSide = Math.max(width, height);
  if (longSide <= limit) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }
  const scale = limit / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface DecodedPhotoSource {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  close: () => void;
}

export interface PhotoEncoderDeps {
  decode: (file: Blob) => Promise<DecodedPhotoSource | null>;
  encodeJpeg: (
    source: DecodedPhotoSource,
    width: number,
    height: number,
    quality: number,
  ) => Promise<Blob | null>;
  createObjectUrl: (blob: Blob) => string;
}

/**
 * Safely revokes a `blob:` URL created in memory. No-op for non-blob strings.
 */
export function revokePhotoUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith("blob:")) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke errors
  }
}

async function decodeWithImageBitmap(file: Blob): Promise<DecodedPhotoSource | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, {
      imageOrientation: "from-image",
    });
  } catch {
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      return null;
    }
  }
  if (!bitmap || bitmap.width <= 0 || bitmap.height <= 0) {
    bitmap?.close?.();
    return null;
  }
  const bmp = bitmap;
  return {
    width: bmp.width,
    height: bmp.height,
    drawTo(ctx, w, h) {
      ctx.drawImage(bmp, 0, 0, w, h);
    },
    close() {
      try {
        bmp.close();
      } catch {
        // Ignore close errors
      }
    },
  };
}

async function decodeWithHtmlImage(file: Blob): Promise<DecodedPhotoSource | null> {
  if (typeof Image === "undefined" || typeof URL === "undefined") return null;
  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image load failed"));
      el.src = tempUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      URL.revokeObjectURL(tempUrl);
      return null;
    }
    return {
      width,
      height,
      drawTo(ctx, w, h) {
        ctx.drawImage(img, 0, 0, w, h);
      },
      close() {
        URL.revokeObjectURL(tempUrl);
      },
    };
  } catch {
    URL.revokeObjectURL(tempUrl);
    return null;
  }
}

async function defaultDecode(file: Blob): Promise<DecodedPhotoSource | null> {
  const fromBitmap = await decodeWithImageBitmap(file);
  if (fromBitmap) return fromBitmap;
  return decodeWithHtmlImage(file);
}

async function defaultEncodeJpeg(
  source: DecodedPhotoSource,
  width: number,
  height: number,
  quality: number,
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // White backing prevents black rectangles if a transparent PNG is chosen
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  source.drawTo(ctx, width, height);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((out) => resolve(out), "image/jpeg", quality);
  });

  // Release canvas backing store promptly on mobile devices
  canvas.width = 0;
  canvas.height = 0;

  if (!blob || blob.size === 0) return null;
  return blob.type === "image/jpeg"
    ? blob
    : new Blob([blob], { type: "image/jpeg" });
}

const DEFAULT_DEPS: PhotoEncoderDeps = {
  decode: defaultDecode,
  encodeJpeg: defaultEncodeJpeg,
  createObjectUrl: (blob) => URL.createObjectURL(blob),
};

/**
 * Encodes an already-decoded photo into a JPEG under `maxBytes`, lowering quality
 * first and shrinking dimensions only if even low-quality JPEG exceeds the limit.
 */
export async function encodePhotoUnderLimit(
  source: DecodedPhotoSource,
  opts?: {
    maxLongSide?: number;
    maxBytes?: number;
    qualitySteps?: readonly number[];
    encodeJpeg?: PhotoEncoderDeps["encodeJpeg"];
  },
): Promise<
  | { ok: true; blob: Blob; width: number; height: number; quality: number }
  | { ok: false; code: "UNREADABLE_PHOTO" | "PHOTO_TOO_LARGE" }
> {
  const maxLongSide = opts?.maxLongSide ?? MAX_PHOTO_LONG_SIDE;
  const maxBytes = opts?.maxBytes ?? MAX_PHOTO_BYTES;
  const qualitySteps = opts?.qualitySteps ?? JPEG_QUALITY_STEPS;
  const encodeJpeg = opts?.encodeJpeg ?? defaultEncodeJpeg;

  if (
    !Number.isFinite(source.width) ||
    !Number.isFinite(source.height) ||
    source.width <= 0 ||
    source.height <= 0
  ) {
    return { ok: false, code: "UNREADABLE_PHOTO" };
  }

  let dims = fitPhotoSize(source.width, source.height, maxLongSide);
  let sawValidBlob = false;

  for (const quality of qualitySteps) {
    const blob = await encodeJpeg(source, dims.width, dims.height, quality);
    if (!blob) continue;
    sawValidBlob = true;
    if (blob.size <= maxBytes) {
      return {
        ok: true,
        blob,
        width: dims.width,
        height: dims.height,
        quality,
      };
    }
  }

  // Fallback for extraordinarily noisy images: step down dimensions slightly
  for (const fallbackSide of [1200, 900]) {
    if (Math.max(dims.width, dims.height) <= fallbackSide) continue;
    dims = fitPhotoSize(source.width, source.height, fallbackSide);
    const quality = 0.65;
    const blob = await encodeJpeg(source, dims.width, dims.height, quality);
    if (!blob) continue;
    sawValidBlob = true;
    if (blob.size <= maxBytes) {
      return {
        ok: true,
        blob,
        width: dims.width,
        height: dims.height,
        quality,
      };
    }
  }

  return {
    ok: false,
    code: sawValidBlob ? "PHOTO_TOO_LARGE" : "UNREADABLE_PHOTO",
  };
}

/**
 * Turns any user-chosen image file into an upright JPEG (<= 1600 px long side,
 * <= 2 MB) with an in-memory object URL for display. Caller must revoke `objectUrl`.
 */
export async function preparePhoto(
  file: Blob | null | undefined,
  deps?: Partial<PhotoEncoderDeps>,
): Promise<PreparePhotoResult> {
  if (!file || file.size === 0) {
    return { ok: false, code: "UNREADABLE_PHOTO" };
  }

  const resolved: PhotoEncoderDeps = {
    decode: deps?.decode ?? DEFAULT_DEPS.decode,
    encodeJpeg: deps?.encodeJpeg ?? DEFAULT_DEPS.encodeJpeg,
    createObjectUrl: deps?.createObjectUrl ?? DEFAULT_DEPS.createObjectUrl,
  };

  let source: DecodedPhotoSource | null = null;
  try {
    source = await resolved.decode(file);
  } catch {
    source = null;
  }

  if (!source) {
    return { ok: false, code: "UNREADABLE_PHOTO" };
  }

  try {
    const encoded = await encodePhotoUnderLimit(source, {
      encodeJpeg: resolved.encodeJpeg,
    });
    if (!encoded.ok) return encoded;
    return {
      ok: true,
      blob: encoded.blob,
      width: encoded.width,
      height: encoded.height,
      quality: encoded.quality,
      objectUrl: resolved.createObjectUrl(encoded.blob),
    };
  } catch {
    return { ok: false, code: "UNREADABLE_PHOTO" };
  } finally {
    source.close();
  }
}

/** Two or so degrees: enough for the reader to look at every number afresh */
const TILT_DEG = 1.6;

/** The same page slightly tilted, for a second reading. Null when it can't be made: one reading will do. */
export async function tiltPhoto(photo: Blob): Promise<Blob | null> {
  const source = await defaultDecode(photo).catch(() => null);
  if (!source) return null;
  try {
    const angle = (TILT_DEG * Math.PI) / 180;
    const width = Math.ceil(source.width * Math.cos(angle) + source.height * Math.sin(angle));
    const height = Math.ceil(source.height * Math.cos(angle) + source.width * Math.sin(angle));
    const tilted: DecodedPhotoSource = {
      width,
      height,
      drawTo(ctx) {
        ctx.translate(width / 2, height / 2);
        ctx.rotate(angle);
        ctx.translate(-source.width / 2, -source.height / 2);
        source.drawTo(ctx, source.width, source.height);
      },
      close: () => undefined,
    };
    const blob = await defaultEncodeJpeg(tilted, width, height, 0.82);
    return blob && blob.size <= MAX_PHOTO_BYTES ? blob : null;
  } finally {
    source.close();
  }
}
