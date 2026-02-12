export type ZipExtractedImage = { name: string; dataUrl: string };

const ZIP_SIG_EOCD = 0x06054b50;
const ZIP_SIG_CEN = 0x02014b50;
const ZIP_SIG_LOC = 0x04034b50;

const readU16 = (dv: DataView, off: number) => dv.getUint16(off, true);
const readU32 = (dv: DataView, off: number) => dv.getUint32(off, true);

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });

const looksLikeImagePath = (name: string) => {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp")
  );
};

const mimeFromName = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
};

const findEocdOffset = (bytes: Uint8Array) => {
  // EOCD is within last 64k + fixed header
  const maxBack = Math.min(bytes.length, 0xffff + 22);
  for (let i = bytes.length - 22; i >= bytes.length - maxBack; i -= 1) {
    if (i < 0) break;
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
};

const toOwnedUint8 = (input: Uint8Array) => {
  const out = new Uint8Array(input.byteLength);
  out.set(input);
  return out;
};

const inflateRaw = async (compressed: Uint8Array) => {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream not available");
  }
  // TS 5.7 typed-array variance: BlobPart expects ArrayBuffer-backed view.
  const owned = toOwnedUint8(compressed);
  const stream = new Blob([owned]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
};

/**
 * Minimal ZIP extractor for image entries (stored + deflate).
 * - Supports: compression method 0 (stored), 8 (deflate)
 * - Limits output to maxImages
 * - Designed for browser runtime (uses DecompressionStream).
 */
export const extractImagesFromZipFile = async (
  zipFile: File,
  maxImages = 50
): Promise<ZipExtractedImage[]> => {
  const arrayBuffer = await zipFile.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);

  const eocdOff = findEocdOffset(bytes);
  if (eocdOff < 0) throw new Error("EOCD not found");

  if (readU32(dv, eocdOff) !== ZIP_SIG_EOCD) throw new Error("Bad EOCD signature");

  const cdSize = readU32(dv, eocdOff + 12);
  const cdOff = readU32(dv, eocdOff + 16);

  const cdEnd = cdOff + cdSize;
  if (cdOff <= 0 || cdEnd > bytes.length) throw new Error("Central directory out of range");

  const decoder = new TextDecoder("utf-8");
  const out: ZipExtractedImage[] = [];

  let p = cdOff;
  while (p + 46 <= cdEnd && out.length < maxImages) {
    const sig = readU32(dv, p);
    if (sig !== ZIP_SIG_CEN) break;

    const gpFlags = readU16(dv, p + 8);
    const compressionMethod = readU16(dv, p + 10);
    const compressedSize = readU32(dv, p + 20);
    const fileNameLen = readU16(dv, p + 28);
    const extraLen = readU16(dv, p + 30);
    const commentLen = readU16(dv, p + 32);
    const localHeaderOff = readU32(dv, p + 42);

    const nameStart = p + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > bytes.length) break;

    const nameBytes = bytes.slice(nameStart, nameEnd);
    const name = decoder.decode(nameBytes);
    const isDir = name.endsWith("/") || name.endsWith("\\");
    const isImage = looksLikeImagePath(name);

    // Advance pointer first (avoid infinite loops on malformed data)
    p = nameEnd + extraLen + commentLen;

    if (isDir || !isImage) continue;
    if (compressionMethod !== 0 && compressionMethod !== 8) continue;

    // Local file header
    if (localHeaderOff + 30 > bytes.length) continue;
    if (readU32(dv, localHeaderOff) !== ZIP_SIG_LOC) continue;

    const localNameLen = readU16(dv, localHeaderOff + 26);
    const localExtraLen = readU16(dv, localHeaderOff + 28);
    const dataOff = localHeaderOff + 30 + localNameLen + localExtraLen;
    if (dataOff + compressedSize > bytes.length) continue;

    const compressed = bytes.slice(dataOff, dataOff + compressedSize);

    // Some zips store sizes in a data descriptor when gpFlags bit 3 is set.
    // We still rely on central directory size fields for data slicing.
    const _hasDataDescriptor = (gpFlags & 0x0008) !== 0;
    void _hasDataDescriptor;

    const raw =
      compressionMethod === 0 ? compressed : await inflateRaw(compressed);

    const blob = new Blob([raw], { type: mimeFromName(name) });
    const dataUrl = await blobToDataUrl(blob);
    out.push({ name, dataUrl });
  }

  return out;
};
