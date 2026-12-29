/**
 * Checks a photo on the visitor's own phone, before it is sent. It only gives
 * advice: a photo is never refused, because the check can be wrong.
 */

export interface PhotoMeasure {
  /** Average, from 0 (black) to 255 (white). */
  brightness: number;
  /** How strongly neighbouring dots differ; low when nothing is in focus. */
  sharpness: number;
}

/** The size at which photos are measured, so that the limits fit every camera. */
const MEASURE_SIDE = 640;
/** An ID must stay readable; a face needs less, and guards wait for both. */
export const SENT_SIDE = { user: 1000, environment: 1600 };

const TOO_DARK = 60;
const TOO_BRIGHT = 225;
// Sharp photos measured 387 and more, visibly blurred ones 11 and less.
export const BLURRED = 40;

/** `rgba` holds four numbers per dot, as a canvas returns them. */
export function measurePhoto(rgba: ArrayLike<number>, width: number, height: number): PhotoMeasure {
  const grey = new Float32Array(width * height);
  let total = 0;
  for (let i = 0; i < grey.length; i++) {
    grey[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    total += grey[i];
  }

  // The variance of the Laplacian: edges give large values, a blur gives none.
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const edge = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - width] - grey[i + width];
      sum += edge;
      squares += edge * edge;
      count++;
    }
  }
  const mean = count ? sum / count : 0;
  return {
    brightness: grey.length ? total / grey.length : 0,
    sharpness: count ? squares / count - mean * mean : 0,
  };
}

/** What to do better, or null when the photo looks fine. */
export function photoAdvice({ brightness, sharpness }: PhotoMeasure): string | null {
  if (brightness < TOO_DARK) return "This photo looks too dark. Move closer to a window or a lamp.";
  if (brightness > TOO_BRIGHT) return "This photo looks too bright. Turn off the flash or step out of the sun.";
  if (sharpness < BLURRED) return "This photo looks blurred. Hold the phone still and tap the screen to focus.";
  return null;
}

function draw(image: ImageBitmap, side: number) {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

/**
 * Makes a photo small enough to send and checks it. The new copy no longer
 * has the place and time that phones hide in their photos.
 */
export async function preparePhoto(file: File, side: number): Promise<{ file: File; advice: string | null }> {
  const image = await createImageBitmap(file);
  try {
    const small = draw(image, MEASURE_SIDE);
    const { width, height } = small.canvas;
    const { data } = small.context.getImageData(0, 0, width, height);
    const advice = photoAdvice(measurePhoto(data, width, height));

    const { canvas } = draw(image, side);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (!blob) throw new Error("The photo could not be read");
    return { file: new File([blob], "photo.jpg", { type: "image/jpeg" }), advice };
  } finally {
    image.close();
  }
}
