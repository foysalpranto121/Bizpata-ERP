import { describe, expect, it } from 'vitest'
import { parseXml, XlsxError, xlsxToCsv } from './xlsx'

const encoder = new TextEncoder()

async function deflate(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** A zip holding these files: every second one deflated, the others stored. */
async function zip(files: Record<string, string>): Promise<ArrayBuffer> {
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  let index = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = encoder.encode(name)
    const raw = encoder.encode(text)
    const method = index++ % 2 === 1 ? 8 : 0
    const data = method === 8 ? await deflate(raw) : raw
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(8, method, true)
    local.setUint32(18, data.byteLength, true)
    local.setUint32(22, raw.byteLength, true)
    local.setUint16(26, nameBytes.byteLength, true)
    parts.push(new Uint8Array(local.buffer), nameBytes, data)
    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(10, method, true)
    entry.setUint32(20, data.byteLength, true)
    entry.setUint32(24, raw.byteLength, true)
    entry.setUint16(28, nameBytes.byteLength, true)
    entry.setUint32(42, offset, true)
    central.push(new Uint8Array(entry.buffer), nameBytes)
    offset += 30 + nameBytes.byteLength + data.byteLength
  }
  const count = Object.keys(files).length
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, count, true)
  end.setUint16(10, count, true)
  end.setUint32(12, central.reduce((sum, p) => sum + p.byteLength, 0), true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.byteLength, 0))
  let at = 0
  for (const p of all) {
    out.set(p, at)
    at += p.byteLength
  }
  return out.buffer
}

const WORKBOOK = {
  'xl/workbook.xml':
    '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Statement" sheetId="1" r:id="rId7"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Type="worksheet" Target="worksheets/statement.xml"/></Relationships>',
  'xl/sharedStrings.xml':
    '<sst><si><t>City Bank PLC</t></si><si><t>Date</t></si><si><t>Description</t></si><si><t>Amount</t></si><si><r><t xml:space="preserve">BEFTN CR </t></r><r><t>Rahim &amp; Sons</t></r><rPh><t>x</t></rPh></si></sst>',
  'xl/styles.xml':
    '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs></styleSheet>',
  // Written with an "x:" prefix, as some generators do, with a gap row and gap columns.
  'xl/worksheets/statement.xml':
    '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData>' +
    '<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row>' +
    '<x:row r="3"><x:c r="A3" t="s"><x:v>1</x:v></x:c><x:c r="B3" t="s"><x:v>2</x:v></x:c><x:c r="D3" t="s"><x:v>3</x:v></x:c></x:row>' +
    '<x:row r="4"><x:c r="A4" s="1"><x:v>46342</x:v></x:c><x:c r="B4" t="s"><x:v>4</x:v></x:c><x:c r="D4"><x:v>1234.5599999999999</x:v></x:c></x:row>' +
    '<x:row r="5"><x:c r="A5" s="2"><x:v>46343</x:v></x:c><x:c r="B5" t="inlineStr"><x:is><x:t>Charge, "SMS"</x:t></x:is></x:c><x:c r="D5"><x:v>-575</x:v></x:c></x:row>' +
    '<x:row r="6"><x:c r="A6"/><x:c r="B6" t="str"><x:v></x:v></x:c></x:row>' +
    '</x:sheetData></x:worksheet>',
}

describe('xlsxToCsv', () => {
  it('reads the first sheet: shared, rich and inline text, dates and clean numbers', async () => {
    const csv = await xlsxToCsv(await zip(WORKBOOK))
    expect(csv.split('\r\n')).toEqual([
      'City Bank PLC',
      'Date,Description,,Amount',
      '2026-11-16,BEFTN CR Rahim & Sons,,1234.56',
      '2026-11-17,"Charge, ""SMS""",,-575',
    ])
  })

  it('refuses what is not a workbook', async () => {
    await expect(xlsxToCsv(encoder.encode('Date,Description,Amount').buffer)).rejects.toBeInstanceOf(XlsxError)
    await expect(xlsxToCsv(await zip({ 'word/document.xml': '<w/>' }))).rejects.toBeInstanceOf(XlsxError)
  })
})

describe('parseXml', () => {
  it('never applies a DTD or unknown entities', () => {
    const root = parseXml('<!DOCTYPE a [<!ENTITY e "boom">]><a>&e; &lt;b&gt; &#2453;</a>')
    const a = root.children.find((n) => n.name === 'a')
    expect(a?.text).toBe('&e; <b> ক')
  })
})
