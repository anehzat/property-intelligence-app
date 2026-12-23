import { test } from "node:test"
import assert from "node:assert/strict"
import { crc32, deflateSync } from "node:zlib"
import { pngCentreAlpha } from "./png.ts"

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** A w×h PNG. `rows` are raw scanlines (filter byte first). */
function png(w: number, h: number, colorType: number, rows: number[][], extra: Buffer[] = []): Uint8Array {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = colorType
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IDAT", deflateSync(Buffer.from(rows.flat()))),
    chunk("IEND", new Uint8Array()),
  ])
}

/** 5×5 RGBA, filter 0, every pixel transparent except (2,2) with the given alpha. */
function rgba(centre: number, filter = 0): Uint8Array {
  const rows = Array.from({ length: 5 }, (_, y) => {
    const px = Array.from({ length: 5 }, (_, x) => (x === 2 && y === 2 ? [10, 20, 30, centre] : [0, 0, 0, 0])).flat()
    return [filter, ...px]
  })
  return png(5, 5, 6, rows)
}

test("RGBA: opaque centre is 255, transparent centre is 0", () => {
  assert.equal(pngCentreAlpha(rgba(255)), 255)
  assert.equal(pngCentreAlpha(rgba(0)), 0)
})

test("palette with tRNS reads alpha from tRNS; without tRNS it is opaque", () => {
  const plte = chunk("PLTE", new Uint8Array([0, 0, 0, 255, 0, 0]))
  const trns = chunk("tRNS", new Uint8Array([0, 200]))
  const rows = Array.from({ length: 3 }, (_, y) => [0, 0, y === 1 ? 1 : 0, 0])
  assert.equal(pngCentreAlpha(png(3, 3, 3, rows, [plte, trns])), 200)
  assert.equal(pngCentreAlpha(png(3, 3, 3, Array.from({ length: 3 }, () => [0, 0, 0, 0]), [plte, trns])), 0)
  assert.equal(pngCentreAlpha(png(3, 3, 3, rows, [plte])), 255)
})

test("decodes Sub, Up, Average and Paeth filtered rows", () => {
  // 3×3 gray+alpha (2 bytes per pixel). Target: every pixel alpha = 100 + x*10 + y*5, gray 0.
  const want = (x: number, y: number) => [0, 100 + x * 10 + y * 5]
  const raw = Array.from({ length: 3 }, (_, y) => Array.from({ length: 3 }, (_, x) => want(x, y)).flat())
  const bpp = 2
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }
  for (const filter of [1, 2, 3, 4]) {
    const rows = raw.map((row, y) => {
      const prev = y > 0 ? raw[y - 1] : row.map(() => 0)
      const out = row.map((v, i) => {
        const a = i >= bpp ? row[i - bpp] : 0
        const b = prev[i]
        const c = i >= bpp ? prev[i - bpp] : 0
        const pred = filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : paeth(a, b, c)
        return (v - pred + 256) & 255
      })
      return [filter, ...out]
    })
    assert.equal(pngCentreAlpha(png(3, 3, 4, rows)), 100 + 10 + 5, `filter ${filter}`)
  }
})

test("RGB without alpha is opaque", () => {
  const rows = Array.from({ length: 1 }, () => [0, 1, 2, 3])
  assert.equal(pngCentreAlpha(png(1, 1, 2, rows)), 255)
})

test("non-PNG bytes throw", () => {
  assert.throws(() => pngCentreAlpha(new TextEncoder().encode("<html>403</html>")))
})
