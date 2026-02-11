export interface ImageCompareResult {
  similarity: number; // 0 ~ 1 (higher = more similar)
  colorDiff: number; // 0 ~ 1 (higher = more different)
}

const loadImageData = async (source: string | File, size = 64): Promise<Uint8ClampedArray> => {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = (e) => reject(e);
      image.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");

    ctx.drawImage(img, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  } finally {
    if (typeof source !== "string") {
      URL.revokeObjectURL(url);
    }
  }
};

export const compareImageMetrics = async (
  sourceA: string | File,
  sourceB: string | File,
  size = 64
): Promise<ImageCompareResult> => {
  const dataA = await loadImageData(sourceA, size);
  const dataB = await loadImageData(sourceB, size);

  const pixels = Math.min(dataA.length, dataB.length) / 4;
  let mse = 0;
  let colorDiff = 0;

  for (let i = 0; i < pixels * 4; i += 4) {
    const rA = dataA[i];
    const gA = dataA[i + 1];
    const bA = dataA[i + 2];
    const rB = dataB[i];
    const gB = dataB[i + 1];
    const bB = dataB[i + 2];

    const grayA = 0.2126 * rA + 0.7152 * gA + 0.0722 * bA;
    const grayB = 0.2126 * rB + 0.7152 * gB + 0.0722 * bB;
    const diff = grayA - grayB;
    mse += diff * diff;

    colorDiff += (Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB)) / 3;
  }

  const normMse = mse / pixels / (255 * 255);
  const similarity = Math.max(0, 1 - normMse);
  const avgColorDiff = colorDiff / pixels / 255;

  return {
    similarity,
    colorDiff: avgColorDiff,
  };
};
