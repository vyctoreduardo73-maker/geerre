// Exportação genérica de tabelas em PDF, Excel (xlsx) e CSV.
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';

/**
 * @param {import('express').Response} res
 * @param {'pdf'|'xlsx'|'csv'} format
 * @param {{title:string, subtitle?:string, columns:{key:string,label:string,width?:number,align?:string}[], rows:object[], filename:string,
 *          summary?:[string,string][], footer?:string, signature?:string}} t
 */
export async function exportTable(res, format, t) {
  const cell = (row, c) => { const v = row[c.key]; return v === null || v === undefined ? '' : String(v); };
  if (format === 'csv') {
    const esc = (v) => (/[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [t.columns.map((c) => esc(c.label)).join(';'), ...t.rows.map((r) => t.columns.map((c) => esc(cell(r, c))).join(';'))];
    res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', `attachment; filename="${t.filename}.csv"`);
    return res.send(`﻿${lines.join('\r\n')}`);
  }
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Ponto Facial';
    const ws = wb.addWorksheet(t.title.slice(0, 30).replace(/[\\/?*[\]:]/g, '-'));
    ws.addRow([t.title]).font = { bold: true, size: 14 };
    if (t.subtitle) ws.addRow([t.subtitle]);
    ws.addRow([]);
    const hr = ws.addRow(t.columns.map((c) => c.label));
    hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }; });
    for (const r of t.rows) ws.addRow(t.columns.map((c) => cell(r, c)));
    if (t.summary?.length) { ws.addRow([]); for (const [k, v] of t.summary) ws.addRow([k, v]).font = { bold: true }; }
    if (t.signature) { ws.addRow([]); ws.addRow([t.signature]); }
    t.columns.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(10, (c.width || 12) * 1.1); });
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .set('Content-Disposition', `attachment; filename="${t.filename}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }
  // PDF
  res.set('Content-Type', 'application/pdf').set('Content-Disposition', `attachment; filename="${t.filename}.pdf"`);
  const landscape = t.columns.length > 6;
  const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 30, bufferPages: true });
  doc.pipe(res);
  const W = doc.page.width - 60;
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111').text(t.title);
  if (t.subtitle) doc.font('Helvetica').fontSize(9).fillColor('#444').text(t.subtitle);
  doc.moveDown(0.6);
  const totalW = t.columns.reduce((s, c) => s + (c.width || 12), 0);
  const widths = t.columns.map((c) => ((c.width || 12) / totalW) * W);
  const drawHeader = () => {
    let x = 30; const y = doc.y;
    doc.rect(30, y - 2, W, 16).fill('#1e3a5f');
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(7.5);
    t.columns.forEach((c, i) => { doc.text(c.label, x + 2, y + 2, { width: widths[i] - 4, lineBreak: false, ellipsis: true }); x += widths[i]; });
    doc.y = y + 16; doc.fillColor('#111');
  };
  drawHeader();
  doc.font('Helvetica').fontSize(7.5);
  t.rows.forEach((r, idx) => {
    const texts = t.columns.map((c) => cell(r, c));
    const h = Math.max(...texts.map((tx, i) => doc.heightOfString(tx, { width: widths[i] - 4 }))) + 4;
    if (doc.y + h > doc.page.height - 50) { doc.addPage(); drawHeader(); doc.font('Helvetica').fontSize(7.5); }
    const y = doc.y;
    if (idx % 2) doc.rect(30, y, W, h).fill('#f1f4f8').fillColor('#111');
    let x = 30;
    texts.forEach((tx, i) => { doc.text(tx, x + 2, y + 2, { width: widths[i] - 4, align: t.columns[i].align || 'left' }); x += widths[i]; });
    doc.y = y + h;
  });
  if (t.summary?.length) {
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(9);
    for (const [k, v] of t.summary) doc.text(`${k}: ${v}`, 30);
  }
  if (t.signature) {
    doc.moveDown(1).font('Helvetica').fontSize(8).fillColor('#225').text(t.signature, 30, doc.y, { width: W });
  }
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(7).fillColor('#888').text(`${t.footer || 'Ponto Facial'} — página ${i + 1}/${range.count} — gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
      30, doc.page.height - 25, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
}
