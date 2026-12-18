/**
 * Reads the first sheet of an Excel workbook (.xlsx) into CSV text, in the browser, so a bank
 * statement saved as Excel is uploaded like a CSV one (FR-ONE-07). It reads only what a statement
 * needs: shared and inline strings, numbers and dates. Old .xls files are not read.
 *
 * The file comes from outside, so sizes are capped and the XML reader never expands DTDs or
 * external entities; it only knows the five standard entities and character references.
 */

export class XlsxError extends Error {}

const MAX_FILE = 10 * 1024 * 1024
const MAX_PART = 40 * 1024 * 1024

// ---------------------------------------------------------------- zip (stored and deflate only)

interface Entry {
  method: number
  compressedSize: number
  offset: number
}

class Zip {
  private readonly entries = new Map<string, Entry>()
  private readonly bytes: Uint8Array<ArrayBuffer>
  private readonly view: DataView

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer)
    this.view = new DataView(buffer)
    const view = this.view
    // End of central directory, searched from the end (a zip comment is at most 64 KiB).
    let end = -1
    for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 22 - 0xffff); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        end = i
        break
      }
    }
    if (end < 0) throw new XlsxError('Not a zip file')
    const count = view.getUint16(end + 10, true)
    if (count === 0xffff) throw new XlsxError('Zip64 is not read')
    let at = view.getUint32(end + 16, true)
    const names = new TextDecoder()
    for (let n = 0; n < count; n++) {
      if (at + 46 > view.byteLength || view.getUint32(at, true) !== 0x02014b50) throw new XlsxError('Broken zip directory')
      const nameLength = view.getUint16(at + 28, true)
      const name = names.decode(this.bytes.subarray(at + 46, at + 46 + nameLength))
      this.entries.set(name.replace(/\\/g, '/').replace(/^\//, '').toLowerCase(), {
        method: view.getUint16(at + 10, true),
        compressedSize: view.getUint32(at + 20, true),
        offset: view.getUint32(at + 42, true),
      })
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
  }

  has(name: string) {
    return this.entries.has(name.toLowerCase())
  }

  async text(name: string): Promise<string> {
    const entry = this.entries.get(name.toLowerCase())
    if (!entry) throw new XlsxError(`Missing ${name}`)
    const { view } = this
    if (entry.offset + 30 > view.byteLength || view.getUint32(entry.offset, true) !== 0x04034b50) throw new XlsxError('Broken zip entry')
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true)
    if (start + entry.compressedSize > view.byteLength) throw new XlsxError('Broken zip entry')
    const data = this.bytes.slice(start, start + entry.compressedSize)
    if (entry.method === 0) {
      if (data.byteLength > MAX_PART) throw new XlsxError('Part too large')
      return new TextDecoder().decode(data)
    }
    if (entry.method !== 8) throw new XlsxError('Unknown compression')
    return new TextDecoder().decode(await inflate(data))
  }
}

/** Inflates one entry, stopping early if it grows past the cap (a "zip bomb"). */
async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_PART) {
      await reader.cancel()
      throw new XlsxError('Part too large')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

// ---------------------------------------------------------------- a small XML reader

export interface XmlNode {
  /** Local name, without any namespace prefix ("x:c" → "c"). */
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return ENTITIES[ref] ?? whole
    const code = ref[1] === 'x' || ref[1] === 'X' ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

const TOKEN = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![A-Z][^>]*>/g
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** Parses well-formed, machine-written XML into a tree. DTDs are skipped, never applied. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  let last = 0
  for (const m of xml.matchAll(TOKEN)) {
    const top = stack[stack.length - 1]
    if (m.index > last) top.text += decode(xml.slice(last, m.index))
    last = m.index + m[0].length
    if (m[5] !== undefined) top.text += m[5]
    if (!m[2]) continue
    if (m[1]) {
      if (stack.length > 1) stack.pop()
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of m[3].matchAll(ATTR)) attrs[a[1]] = decode(a[2] ?? a[3] ?? '')
    const node: XmlNode = { name: m[2].slice(m[2].indexOf(':') + 1), attrs, children: [], text: '' }
    top.children.push(node)
    if (!m[4]) stack.push(node)
  }
  return root
}

function find(node: XmlNode, name: string): XmlNode | undefined {
  for (const child of node.children) {
    if (child.name === name) return child
    const deeper = find(child, name)
    if (deeper) return deeper
  }
  return undefined
}

function findAll(node: XmlNode, name: string, into: XmlNode[] = []): XmlNode[] {
  for (const child of node.children) {
    if (child.name === name) into.push(child)
    else findAll(child, name, into)
  }
  return into
}

/** All <t> text under a node, leaving out phonetic hints (<rPh>). */
function textOf(node: XmlNode): string {
  if (node.name === 't') return node.text
  if (node.name === 'rPh' || node.name === 'phoneticPr') return ''
  return node.children.map(textOf).join('')
}

// ---------------------------------------------------------------- the workbook

/** Built-in number formats that show a date (not times alone). */
const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58])

function dateStyles(styles: XmlNode): Set<number> {
  const custom = new Map(findAll(styles, 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']))
  const isDate = (id: number) => {
    if (DATE_FORMATS.has(id)) return true
    const code = custom.get(id)
    if (!code) return false
    // Quoted text, [colour] and [$-locale] parts and escaped characters say nothing about dates.
    return /[dy]/i.test(code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, ''))
  }
  const cellXfs = find(styles, 'cellXfs')
  const xfs = cellXfs ? cellXfs.children.filter((x) => x.name === 'xf') : []
  return new Set(xfs.flatMap((xf, i) => (isDate(Number(xf.attrs.numFmtId ?? 0)) ? [i] : [])))
}

function columnIndex(ref: string): number {
  let n = 0
  for (const ch of ref.toUpperCase()) {
    const code = ch.charCodeAt(0)
    if (code < 65 || code > 90) break
    n = n * 26 + (code - 64)
  }
  return n - 1
}

function serialToIso(serial: number, date1904: boolean) {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  return new Date(base + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10)
}

const csvCell = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)

/** The first sheet of an .xlsx file as CSV text (dates as YYYY-MM-DD, numbers without noise). */
export async function xlsxToCsv(buffer: ArrayBuffer): Promise<string> {
  if (buffer.byteLength > MAX_FILE) throw new XlsxError('File too large')
  const zip = new Zip(buffer)
  const workbook = parseXml(await zip.text('xl/workbook.xml'))
  const date1904 = ['1', 'true'].includes(find(workbook, 'workbookPr')?.attrs.date1904 ?? '')
  const sheet = find(workbook, 'sheet')
  if (!sheet) throw new XlsxError('No sheet')
  const relId = Object.entries(sheet.attrs).find(([k]) => k === 'r:id' || k.endsWith(':id'))?.[1]
  let path = 'xl/worksheets/sheet1.xml'
  if (relId && zip.has('xl/_rels/workbook.xml.rels')) {
    const target = findAll(parseXml(await zip.text('xl/_rels/workbook.xml.rels')), 'Relationship').find((r) => r.attrs.Id === relId)?.attrs.Target
    if (target) path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  }
  const shared = zip.has('xl/sharedStrings.xml') ? findAll(parseXml(await zip.text('xl/sharedStrings.xml')), 'si').map(textOf) : []
  const dates = zip.has('xl/styles.xml') ? dateStyles(parseXml(await zip.text('xl/styles.xml'))) : new Set<number>()

  const cellText = (c: XmlNode): string => {
    const v = find(c, 'v')?.text ?? ''
    switch (c.attrs.t ?? 'n') {
      case 's':
        return shared[Number(v)] ?? ''
      case 'inlineStr': {
        const is = find(c, 'is')
        return is ? textOf(is) : ''
      }
      case 'str':
        return v
      case 'b':
        return v === '1' ? 'TRUE' : 'FALSE'
      case 'e':
        return ''
      case 'd':
        return v.slice(0, 10)
      default: {
        if (v.trim() === '') return ''
        const n = Number(v)
        if (!Number.isFinite(n)) return v
        if (dates.has(Number(c.attrs.s ?? -1))) return serialToIso(n, date1904)
        // 1234.5599999999999 is how Excel sometimes stores 1234.56.
        return String(Math.round(n * 1e6) / 1e6)
      }
    }
  }

  const rows: string[] = []
  for (const row of findAll(parseXml(await zip.text(path)), 'row')) {
    const cells: string[] = []
    let next = 0
    for (const c of row.children) {
      if (c.name !== 'c') continue
      const col = c.attrs.r ? columnIndex(c.attrs.r) : next
      if (col < 0 || col > 16_383) continue
      next = col + 1
      cells[col] = cellText(c)
    }
    const filled = Array.from(cells, (x) => x ?? '')
    if (filled.some((x) => x.trim())) rows.push(filled.map(csvCell).join(','))
  }
  if (!rows.length) throw new XlsxError('Empty sheet')
  return rows.join('\r\n')
}
