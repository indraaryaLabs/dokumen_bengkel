import { strToU8, zipSync } from 'fflate'
import { archiveColumns, archiveRows } from './archive-csv.ts'
import { BUSINESS_NAME } from './branding.ts'
import { formatDate, today, type State } from './model.ts'

const sheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const sheetName = 'Arsip dokumen'
const widths = [21, 25, 19, 33, 55, 24, 20, 20, 20]
const headerRow = 7
const firstRow = headerRow + 1
const style = {
  title: 1, meta: 2, summaryLabel: 3, summaryNumber: 4, header: 5,
  text: 6, wrap: 7, date: 8, rupiah: 9, alt: 10,
}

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

function cell(address: string, value: string | number, styleIndex: number) {
  return typeof value === 'number'
    ? `<c r="${address}" s="${styleIndex}"><v>${value}</v></c>`
    : `<c r="${address}" s="${styleIndex}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
}

function font(size: number, color: string, bold = false) {
  return `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><name val="Calibri"/><color rgb="${color}"/></font>`
}
const solidFill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
function xf(fontId: number, fillId: number, borderId: number, attributes: string, numFmtId = 0) {
  return `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"
    applyFont="1" applyFill="1" applyBorder="1"${numFmtId ? ' applyNumberFormat="1"' : ''} applyAlignment="1">
    <alignment ${attributes}/></xf>`
}
const textAlignment = 'vertical="center" horizontal="left" indent="1"'
const focusedAlignment = 'vertical="center" horizontal="center"'
const normalRows = (fill: number) => [
  xf(0, fill, 1, textAlignment),
  xf(0, fill, 1, textAlignment + ' wrapText="1"'),
  xf(0, fill, 1, focusedAlignment, 164),
  xf(0, fill, 1, 'vertical="center" horizontal="right" indent="1"', 165),
]
const cellStyles = [
  xf(0, 0, 0, textAlignment),
  xf(1, 2, 0, textAlignment),
  xf(2, 2, 0, textAlignment),
  xf(3, 3, 0, textAlignment),
  xf(4, 3, 0, textAlignment),
  xf(5, 4, 0, textAlignment),
  ...normalRows(0),
  ...normalRows(5),
]
const styles = `<styleSheet xmlns="${sheetNs}">
  <numFmts count="2"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/><numFmt numFmtId="165" formatCode="&quot;Rp &quot;#,##0"/></numFmts>
  <fonts count="6">${font(11, 'FF22292D')}${font(21, 'FFFFFFFF', true)}${font(10, 'FFCBD5D9')}
    ${font(10, 'FF3B5056', true)}${font(19, 'FF23363C', true)}${font(11, 'FFFFFFFF', true)}</fonts>
  <fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    ${solidFill('FF202C31')}${solidFill('FFE8EFF0')}${solidFill('FF385055')}${solidFill('FFF2F6F6')}</fills>
  <borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="hair"><color rgb="FFD6DFE0"/></bottom><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${cellStyles.length}">${cellStyles.join('')}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function band(row: number, values: (string | number)[], styleIndex: number) {
  const keys = ['A', 'D', 'G']
  return widths.map((_, index) => {
    const column = String.fromCharCode(65 + index)
    const value = values.length === 1 ? index === 0 ? values[0] : '' : values[keys.indexOf(column)] ?? ''
    return cell(column + row, value, styleIndex)
  }).join('')
}

export function archiveXlsx(state: State) {
  const rows = archiveRows(state)
  const lastRow = headerRow + rows.length
  const range = 'A' + headerRow + ':I' + lastRow
  const column = (index: number) => String.fromCharCode(65 + index)
  const header = archiveColumns.map((label, index) => cell(column(index) + headerRow, label, style.header)).join('')
  const data = rows.map(([number, kind, date, customer, title, status, value, paid, remaining], index) => {
    const row = index + firstRow
    const day = Date.parse(date + 'T00:00:00Z') / 86_400_000 + 25_569
    const alt = index % 2 ? style.alt - style.text : 0
    const wrappedLines = (text: string, width: number) =>
      text.split(/\r?\n/).reduce((count, line) => count + Math.max(1, Math.ceil(line.length / width)), 0)
    const height = Math.max(27, 12 + 15 * Math.max(wrappedLines(customer, 27), wrappedLines(title, 47), wrappedLines(kind, 21), wrappedLines(status, 18)))
    return `<row r="${row}" ht="${height}" customHeight="1">
      ${cell('A' + row, number, style.text + alt)}${cell('B' + row, kind, style.wrap + alt)}
      ${Number.isFinite(day) ? cell('C' + row, day, style.date + alt) : cell('C' + row, date, style.text + alt)}
      ${cell('D' + row, customer, style.wrap + alt)}${cell('E' + row, title, style.wrap + alt)}
      ${cell('F' + row, status, style.wrap + alt)}${cell('G' + row, value, style.rupiah + alt)}
      ${cell('H' + row, paid, style.rupiah + alt)}${cell('I' + row, remaining, style.rupiah + alt)}
    </row>`
  }).join('')
  const columns = widths.map((width, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')
  const archived = state.docs.filter(doc => doc.issuedAt && doc.archivedAt).length
  const customers = new Set(rows.map(row => row[3].trim().toLowerCase()).filter(Boolean)).size
  const merges = ['A1:I1', 'A2:I2', 'A4:C4', 'D4:F4', 'G4:I4', 'A5:C5', 'D5:F5', 'G5:I5']
  const sheet = `<worksheet xmlns="${sheetNs}" xmlns:r="${officeRel}">
    <sheetPr><tabColor rgb="FF385055"/><pageSetUpPr fitToPage="1"/></sheetPr>
    <dimension ref="A1:I${lastRow}"/>
    <sheetViews><sheetView showGridLines="0" zoomScale="85" workbookViewId="0">
      <pane ySplit="${headerRow}" topLeftCell="A${firstRow}" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A${firstRow}" sqref="A${firstRow}"/>
    </sheetView></sheetViews><sheetFormatPr defaultRowHeight="19"/>
    <cols>${columns}</cols>
    <sheetData>
      <row r="1" ht="37" customHeight="1">${band(1, ['Arsip Dokumen'], style.title)}</row>
      <row r="2" ht="25" customHeight="1">${band(2, [BUSINESS_NAME + '  ·  Diekspor ' + formatDate(today())], style.meta)}</row>
      <row r="3" ht="9" customHeight="1"/>
      <row r="4" ht="21" customHeight="1">${band(4, ['Dokumen terbit', 'Pelanggan dalam arsip', 'Dokumen diarsipkan'], style.summaryLabel)}</row>
      <row r="5" ht="30" customHeight="1">${band(5, [rows.length, customers, archived], style.summaryNumber)}</row>
      <row r="6" ht="12" customHeight="1"/>
      <row r="${headerRow}" ht="30" customHeight="1">${header}</row>${data}
    </sheetData>
    <mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>
    <printOptions horizontalCentered="1"/>
    <pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
    <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
    <headerFooter><oddFooter>&amp;LBengkel Las Bubut Ilham&amp;RHal. &amp;P / &amp;N</oddFooter></headerFooter>
    <tableParts count="1"><tablePart r:id="rId1"/></tableParts>
  </worksheet>`
  const table = `<table xmlns="${sheetNs}" id="1" name="ArsipDokumen" displayName="ArsipDokumen" ref="${range}" totalsRowShown="0">
    <autoFilter ref="${range}"/>
    <tableColumns count="${archiveColumns.length}">${archiveColumns.map((name, index) => `<tableColumn id="${index + 1}" name="${escapeXml(name)}"/>`).join('')}</tableColumns>
  </table>`
  const relationship = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${officeRel}/${type}" Target="${target}"/>`
  const rels = (...relations: string[]) => `<Relationships xmlns="${packageRel}">${relations.join('')}</Relationships>`
  const files = {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': rels(relationship(1, 'officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': `<workbook xmlns="${sheetNs}" xmlns:r="${officeRel}">
      <sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>
      <definedNames>
        <definedName name="_xlnm.Print_Titles" localSheetId="0">'${sheetName}'!$${headerRow}:$${headerRow}</definedName>
        <definedName name="_xlnm.Print_Area" localSheetId="0">'${sheetName}'!$A$1:$I$${lastRow}</definedName>
      </definedNames>
    </workbook>`,
    'xl/_rels/workbook.xml.rels': rels(relationship(1, 'worksheet', 'worksheets/sheet1.xml'), relationship(2, 'styles', 'styles.xml')),
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/_rels/sheet1.xml.rels': rels(relationship(1, 'table', '../tables/table1.xml')),
    'xl/tables/table1.xml': table,
  }
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(declaration + xml)])))
  return new Uint8Array(zip).buffer
}
