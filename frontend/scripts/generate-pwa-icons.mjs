// Generate every PWA/apple/favicon icon from the main HOREMOW logo
// (src/assets/horemow_logo.png, the sidebar logo) so the installed-app
// icon can never drift to a different logo again. Pure Node (zlib only):
// the source is a palette PNG; we decode, resize bilinearly, composite on
// white, and encode RGBA PNGs. Runs via npm predev/prebuild hooks.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = join(root, 'src/assets/horemow_logo.png')
const outDir = process.env.PWA_ICON_OUT_DIR || join(root, 'public/icons')

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('source logo is not a PNG')
  let off = 8, width = 0, height = 0, bitDepth = 0, colorType = 0
  let palette = null, trns = null
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4)
      bitDepth = data[8]; colorType = data[9]
      if (data[12] !== 0) throw new Error('interlaced logo PNG unsupported')
    } else if (type === 'PLTE') palette = data
    else if (type === 'tRNS') trns = data
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  if (bitDepth !== 8 || ![3, 6, 2].includes(colorType)) {
    throw new Error(`unsupported logo PNG format depth=${bitDepth} type=${colorType}`)
  }
  const channels = colorType === 3 ? 1 : colorType === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const px = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null
    const out = px.subarray(y * stride, (y + 1) * stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[i - channels] : 0
      const b = prev ? prev[i] : 0
      const c = prev && i >= channels ? prev[i - channels] : 0
      let v = row[i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`)
      out[i] = v & 0xff
    }
  }
  // Normalise to RGBA.
  const rgba = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    if (colorType === 3) {
      const idx = px[i]
      rgba.set([palette[idx * 3], palette[idx * 3 + 1], palette[idx * 3 + 2],
        trns && idx < trns.length ? trns[idx] : 255], i * 4)
    } else if (colorType === 6) rgba.set(px.subarray(i * 4, i * 4 + 4), i * 4)
    else rgba.set([px[i * 3], px[i * 3 + 1], px[i * 3 + 2], 255], i * 4)
  }
  return { width, height, rgba }
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// White canvas, main logo centred at `fill` fraction of the canvas
// (maskable uses a smaller fill so the logo stays in the safe zone).
function renderIcon(src, size, fill) {
  const out = Buffer.alloc(size * size * 4, 255)
  const draw = Math.round(size * fill)
  const offset = Math.round((size - draw) / 2)
  for (let y = 0; y < draw; y++) {
    const sy = ((y + 0.5) / draw) * src.height - 0.5
    const y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(src.height - 1, y0 + 1)
    const fy = Math.min(1, Math.max(0, sy - y0))
    for (let x = 0; x < draw; x++) {
      const sx = ((x + 0.5) / draw) * src.width - 0.5
      const x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(src.width - 1, x0 + 1)
      const fx = Math.min(1, Math.max(0, sx - x0))
      const dst = ((y + offset) * size + x + offset) * 4
      for (let ch = 0; ch < 4; ch++) {
        const top = src.rgba[(y0 * src.width + x0) * 4 + ch] * (1 - fx)
          + src.rgba[(y0 * src.width + x1) * 4 + ch] * fx
        const bot = src.rgba[(y1 * src.width + x0) * 4 + ch] * (1 - fx)
          + src.rgba[(y1 * src.width + x1) * 4 + ch] * fx
        const v = top * (1 - fy) + bot * fy
        out[dst + ch] = ch === 3 ? 255 : Math.round(v)
      }
      // Composite semi-transparent logo pixels over white.
      const alpha = (() => {
        const a = (yy, xx) => src.rgba[(yy * src.width + xx) * 4 + 3]
        const top = a(y0, x0) * (1 - fx) + a(y0, x1) * fx
        const bot = a(y1, x0) * (1 - fx) + a(y1, x1) * fx
        return (top * (1 - fy) + bot * fy) / 255
      })()
      for (let ch = 0; ch < 3; ch++) {
        out[dst + ch] = Math.round(out[dst + ch] * alpha + 255 * (1 - alpha))
      }
    }
  }
  return encodePng(size, out)
}

const src = decodePng(readFileSync(sourcePath))
mkdirSync(outDir, { recursive: true })
const icons = [
  ['icon-192.png', 192, 0.92],
  ['icon-512.png', 512, 0.92],
  ['maskable-512.png', 512, 0.72],
  ['apple-touch-icon.png', 180, 0.92],
  ['favicon-32.png', 32, 0.96],
]
for (const [name, size, fill] of icons) {
  writeFileSync(join(outDir, name), renderIcon(src, size, fill))
}
console.log(`PWA icons generated from main logo (${src.width}x${src.height}) -> ${outDir}`)
