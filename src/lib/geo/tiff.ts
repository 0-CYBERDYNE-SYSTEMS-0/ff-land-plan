export interface DecodedTiff {
  width: number;
  height: number;
  values: Float32Array;
}

// TIFF 6.0, first image only. Both remote products use small single-band windows.
export async function decodeSingleBandTiff(buffer: ArrayBuffer): Promise<DecodedTiff> {
  const view = new DataView(buffer);
  function check(offset: number, size: number) {
    if (offset + size > buffer.byteLength) throw new Error('Truncated TIFF or out-of-bounds offset');
  }
  check(0, 8);
  const order = view.getUint16(0);
  const le = order === 0x4949;
  if (!le && order !== 0x4d4d) throw new Error('Invalid TIFF byte order');
  const short = (at: number) => view.getUint16(at, le);
  const long = (at: number) => view.getUint32(at, le);
  if (short(2) === 43) throw new Error('BigTIFF is unsupported');
  if (short(2) !== 42) throw new Error('Invalid TIFF magic');

  const dir = long(4);
  check(dir, 2);
  const count = short(dir);
  check(dir + 2, count * 12 + 4);
  const tags = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const at = dir + 2 + 12 * i;
    tags.set(short(at), at);
  }

  function field(tag: number) {
    const at = tags.get(tag);
    if (at === undefined) throw new Error(`Missing TIFF tag ${tag}`);
    const type = short(at + 2);
    const length = long(at + 4);
    const size = type === 4 ? 4 : type === 3 ? 2 : type === 2 ? 1 : 0;
    if (!length || !size || (type === 2) !== (tag === 42113)) throw new Error(`Invalid TIFF tag ${tag}`);
    const bytes = length * size;
    const start = bytes <= 4 ? at + 8 : long(at + 8);
    check(start, bytes);
    return { start, length, get: (i: number) => size === 4 ? long(start + i * 4) : short(start + i * 2) };
  }
  function scalar(tag: number, fallback?: number) {
    if (!tags.has(tag) && fallback !== undefined) return fallback;
    const f = field(tag);
    if (f.length !== 1) throw new Error(`Expected scalar TIFF tag ${tag}`);
    return f.get(0);
  }

  if (scalar(277, 1) !== 1) throw new Error('Multi-band TIFF is unsupported');
  const compression = scalar(259, 1);
  if (compression !== 1 && compression !== 8) {
    throw new Error(`Unsupported TIFF compression ${compression === 5 ? 'LZW' : compression}`);
  }
  const bits = scalar(258);
  const format = scalar(339, 1);
  const predictor = scalar(317, 1);
  if (![16, 32].includes(bits) || ![1, 2, 3].includes(format) || (format === 3 && bits !== 32)) {
    throw new Error(`Unsupported TIFF sample format ${format} at ${bits} bits`);
  }
  if (predictor !== 1 && !(predictor === 2 && bits === 16)) throw new Error('Unsupported TIFF predictor');
  let nodata = NaN;
  if (tags.has(42113)) {
    const { start, length } = field(42113);
    const ascii = new TextDecoder().decode(new Uint8Array(buffer, start, length)).split('\0')[0].trim();
    if (ascii) nodata = format === 3 ? Math.fround(Number(ascii)) : Number(ascii);
  }

  const width = scalar(256);
  const height = scalar(257);
  const tiled = tags.has(324);
  const blockW = tiled ? scalar(322) : width;
  const blockH = tiled ? scalar(323) : scalar(278, height);
  if (!width || !height || !blockW || !blockH || width * height > 16_777_216) {
    throw new Error('Invalid or oversized TIFF dimensions');
  }
  const offsets = field(tiled ? 324 : 273);
  const sizes = field(tiled ? 325 : 279);
  const across = Math.ceil(width / blockW);
  const blocks = across * Math.ceil(height / blockH);
  if (offsets.length !== blocks || sizes.length !== blocks) throw new Error('Invalid TIFF block count');
  const values = new Float32Array(width * height);
  for (let i = 0; i < blocks; i++) {
    const left = (i % across) * blockW;
    const top = Math.floor(i / across) * blockH;
    const rows = Math.min(height - top, blockH);
    const expected = blockW * (tiled ? blockH : rows) * (bits / 8);
    const offset = offsets.get(i);
    const size = sizes.get(i);
    check(offset, size);
    let data = new DataView(buffer, offset, size);
    if (compression === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
      data = new DataView(await new Response(stream).arrayBuffer());
    }
    if (data.byteLength < expected) throw new Error('Truncated TIFF tile or strip');
    for (let y = 0; y < rows; y++) {
      let previous = 0;
      for (let x = 0; x < blockW && x + left < width; x++) {
        const at = (y * blockW + x) * (bits / 8);
        let value: number;
        if (bits === 16) {
          const raw = data.getUint16(at, le);
          previous = predictor === 2 ? (previous + raw) & 0xffff : raw;
          value = format === 2 ? (previous << 16) >> 16 : previous;
        } else {
          value = format === 3 ? data.getFloat32(at, le)
            : format === 2 ? data.getInt32(at, le) : data.getUint32(at, le);
        }
        values[(top + y) * width + left + x] = value === nodata ? NaN : value;
      }
    }
  }
  return { width, height, values };
}
