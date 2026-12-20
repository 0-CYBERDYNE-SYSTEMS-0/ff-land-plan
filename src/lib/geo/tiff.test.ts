import { expect, it } from 'vitest';
import { decodeSingleBandTiff } from './tiff';

async function fixture({ le = true, tile = 0, diff = false, compression = 1, bands = 1 } = {}) {
  const side = tile ? tile / 2 : 2;
  const stride = tile || side;
  const raw = new DataView(new ArrayBuffer(stride ** 2 * (diff ? 2 : 4)));
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const index = y * stride + x;
      if (diff) raw.setInt16(index * 2, x ? 2 : y - 5, le);
      else raw.setFloat32(index * 4, y * side + x - 1, le);
    }
  }
  const pixels = compression === 8
    ? await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()
    : raw.buffer;
  const tags = [
    [256, side], [257, side], [258, diff ? 16 : 32], [259, compression], [277, bands],
    [317, diff ? 2 : 1], [339, diff ? 2 : 3], [42113, 0],
    ...(tile ? [[322, tile], [323, tile]] : [[278, side]]),
    [tile ? 324 : 273, 256], [tile ? 325 : 279, pixels.byteLength],
  ];
  const buf = new ArrayBuffer(256 + pixels.byteLength);
  const d = new DataView(buf);
  d.setUint16(0, le ? 0x4949 : 0x4d4d);
  d.setUint16(2, 42, le);
  d.setUint32(4, 8, le);
  d.setUint16(8, tags.length, le);
  tags.forEach(([tag, value], i) => {
    const at = 10 + 12 * i;
    d.setUint16(at, tag, le);
    d.setUint16(at + 2, tag === 42113 ? 2 : 4, le);
    d.setUint32(at + 4, tag === 42113 ? 3 : 1, le);
    if (tag === 42113) new Uint8Array(buf, at + 8, 3).set([45, 49, 0]);
    else d.setUint32(at + 8, value, le);
  });
  new Uint8Array(buf, 256).set(new Uint8Array(pixels));
  return buf;
}

it.each([true, false])('decodes striped float32 and nodata, LE=%s', async le => {
  expect([...(await decodeSingleBandTiff(await fixture({ le }))).values]).toEqual([NaN, 0, 1, 2]);
});

it('uses padded 3DEP tile stride', async () => {
  const { values } = await decodeSingleBandTiff(await fixture({ tile: 128 }));
  expect(values).toHaveLength(4096);
  expect(values[4095]).toBe(4094);
});

it('restarts signed horizontal differences on every inflated tile row', async () => {
  const { values } = await decodeSingleBandTiff(await fixture({ tile: 256, diff: true, compression: 8 }));
  expect([...values.slice(0, 4)]).toEqual([-5, -3, NaN, 1]);
  expect(values[128]).toBe(-4);
});

it('rejects unsupported headers and truncated data', async () => {
  const buf = await fixture();
  await expect(decodeSingleBandTiff(buf.slice(0, -1))).rejects.toThrow(/truncated/i);
  new DataView(buf).setUint16(2, 43, true);
  await expect(decodeSingleBandTiff(buf)).rejects.toThrow(/BigTIFF/);
  await expect(decodeSingleBandTiff(await fixture({ compression: 5 }))).rejects.toThrow(/LZW/);
  await expect(decodeSingleBandTiff(await fixture({ bands: 3 }))).rejects.toThrow(/multi-band/i);
});
