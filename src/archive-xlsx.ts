import { strToU8, zipSync } from 'fflate'
import { archiveColumns, archiveRows } from './archive-csv.ts'
import { BUSINESS_NAME } from './branding.ts'
import type { State } from './model.ts'

const sheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const styles = `<styleSheet xmlns="${sheetNs}">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;Rp&quot;#,##0"/></numFmts>
  <fonts count="3"><font><sz val="10"/><name val="Arial"/><color rgb="FF222222"/></font>
    <font><b/><sz val="15"/><name val="Arial"/><color rgb="FF222222"/></font>
    <font><b/><sz val="10"/><name val="Arial"/><color rgb="FFFFFFFF"/></font></fonts>
  <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF262626"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
const contentTypes = `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
</Types>`

function escapeXml(value: string) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character] ?? character)
}

function cell(address: string, value: string | number, style = 0) {
  return typeof value === 'number'
    ? `<c r="${address}" s="${style}"><v>${value}</v></c>`
    : `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
}

export function archiveXlsx(state: State) {
  const rows = archiveRows(state)
  const range = 'A4:I' + (4 + rows.length)
  const header = archiveColumns.map((column, index) => cell(String.fromCharCode(65 + index) + '4', column, 2)).join('')
  const data = rows.map(([number, kind, date, customer, title, status, value, paid, remaining], index) => {
    const row = index + 5
    const day = Date.parse(date + 'T00:00:00Z') / 86_400_000 + 25_569
    const wrapLines = Math.max(Math.ceil(customer.length / 28), Math.ceil(title.length / 43), 1)
    return `<row r="${row}" ht="${wrapLines * 14 + 4}" customHeight="1">
      ${cell('A' + row, number)}${cell('B' + row, kind)}${Number.isFinite(day) ? cell('C' + row, day, 3) : cell('C' + row, date)}
      ${cell('D' + row, customer, 5)}${cell('E' + row, title, 5)}${cell('F' + row, status)}
      ${cell('G' + row, value, 4)}${cell('H' + row, paid, 4)}${cell('I' + row, remaining, 4)}
    </row>`
  }).join('')
  const columns = [20, 24, 18, 31, 49, 21, 19, 19, 19].map((width, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')
  const sheet = `<worksheet xmlns="${sheetNs}" xmlns:r="${officeRel}">
    <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${columns}</cols>
    <sheetData><row r="1" ht="26" customHeight="1">${cell('A1', 'Arsip dokumen · ' + BUSINESS_NAME, 1)}</row>
    <row r="2">${cell('A2', rows.length + ' dokumen terbit')}</row>
    <row r="4" ht="25" customHeight="1">${header}</row>${data}</sheetData>
    <mergeCells count="2"><mergeCell ref="A1:I1"/><mergeCell ref="A2:I2"/></mergeCells>
    <tableParts count="1"><tablePart r:id="rId1"/></tableParts>
  </worksheet>`
  const table = `<table xmlns="${sheetNs}" id="1" name="ArsipDokumen" displayName="ArsipDokumen" ref="${range}" totalsRowShown="0">
    <autoFilter ref="${range}"/>
    <tableColumns count="${archiveColumns.length}">${archiveColumns.map((name, index) => `<tableColumn id="${index + 1}" name="${escapeXml(name)}"/>`).join('')}</tableColumns>
    <tableStyleInfo name="TableStyleMedium1" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>
  </table>`
  const relationship = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${officeRel}/${type}" Target="${target}"/>`
  const rels = (...relations: string[]) => `<Relationships xmlns="${packageRel}">${relations.join('')}</Relationships>`
  const files = {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rels(relationship(1, 'officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': `<workbook xmlns="${sheetNs}" xmlns:r="${officeRel}"><sheets><sheet name="Arsip dokumen" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(relationship(1, 'worksheet', 'worksheets/sheet1.xml'), relationship(2, 'styles', 'styles.xml')),
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/_rels/sheet1.xml.rels': rels(relationship(1, 'table', '../tables/table1.xml')),
    'xl/tables/table1.xml': table,
  }
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(declaration + xml)])))
  return new Uint8Array(zip).buffer
}
