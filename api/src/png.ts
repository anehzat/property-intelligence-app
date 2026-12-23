import { inflateSync } from "node:zlib"

// Minimal PNG reader for the LMR/TOD probe: ArcGIS returns a tiny transparent png32 (sometimes palette) export,
// and all we need is the alpha of the centre pixel. 8-bit, non-interlaced only.

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
/** Bytes per pixel at 8-bit depth, by colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Alpha (0–255) of the centre pixel of a PNG. Throws on anything it can't read. */
export function pngCentreAlpha(buf: Uint8Array): number {
  if (buf.length < 8 || SIGNATURE.some((b, i) => buf[i] !== b)) throw new Error("Not a PNG")
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let width = 0
  let height = 0
  let colorType = -1
  let trns: Uint8Array | null = null
  const idat: Uint8Array[] = []
  for (let at = 8; at + 8 <= buf.length; ) {
    const len = view.getUint32(at)
    const type = String.fromCharCode(...buf.subarray(at + 4, at + 8))
    const data = buf.subarray(at + 8, at + 8 + len)
    if (type === "IHDR") {
      width = view.getUint32(at + 8)
      height = view.getUint32(at + 12)
      const depth = data[8]
      colorType = data[9]
      if (depth !== 8 || data[12] !== 0) throw new Error(`Unsupported PNG (depth ${depth}, interlace ${data[12]})`)
    } else if (type === "tRNS") trns = data
    else if (type === "IDAT") idat.push(data)
    else if (type === "IEND") break
    at += 12 + len
  }
  const bpp = CHANNELS[colorType]
  if (!bpp || !width || !height || !idat.length) throw new Error("Unreadable PNG")

  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const cy = Math.floor(height / 2)
  let prev = new Uint8Array(stride)
  let row = prev
  for (let y = 0; y <= cy; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]
    row = new Uint8Array(raw.subarray(start + 1, start + 1 + stride))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      const pred = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c)
      if (filter > 4) throw new Error(`Bad PNG filter ${filter}`)
      row[i] = (row[i] + pred) & 255
    }
    prev = row
  }
  const px = Math.floor(width / 2) * bpp
  if (colorType === 6) return row[px + 3]
  if (colorType === 4) return row[px + 1]
  if (colorType === 3) return trns && row[px] < trns.length ? trns[row[px]] : 255
  return 255
}
