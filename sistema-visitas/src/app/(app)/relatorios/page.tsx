'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { addDays, startOfMonth, endOfMonth, subMonths, startOfYear } from 'date-fns';
import { FileDown, FileSpreadsheet, BarChart3, Play, FileText } from 'lucide-react';
import { api, qs, ClientError } from '@/lib/client';
import { combine, fDate, fTime, toDateInput, fDateTime } from '@/lib/dates';
import { PRIORITY_LABEL, RESULT_LABEL, STATUS_LABEL, STATUSES, type DisplayStatus } from '@/lib/constants';
import { useApp } from '@/components/app-context';
import { EmptyState, Loading, PageHeader, Spinner, StatusBadge, useToast } from '@/components/ui';
import { ReportA4 } from '@/components/report-a4';

const TYPES = [
  { v: 'period', l: 'Visitas por período' },
  { v: 'completed', l: 'Visitas realizadas' },
  { v: 'pending', l: 'Visitas pendentes' },
  { v: 'canceled', l: 'Visitas canceladas' },
  { v: 'not_done', l: 'Visitas não realizadas' },
  { v: 'productivity', l: 'Produtividade por funcionário' },
  { v: 'client_history', l: 'Histórico por cliente' },
  { v: 'completion_rate', l: 'Taxa de conclusão' },
] as const;

type Row = { id: string; code: number; startAt: string; endAt: string; client: string; city: string | null; employee: string; type: string; subject: string; priority: string; status: string; displayStatus: DisplayStatus; startedAt: string | null; finishedAt: string | null; result: string | null; needsReturn: boolean; report: string | null; notDoneReason: string | null; durationMin: number | null };
type Emp = { name: string; total: number; completed: number; notDone: number; canceled: number; late: number; avgDuration: number | null; rate: number };
type Rep = { type: string; summary: { total: number; completed: number; canceled: number; notDone: number; late: number; pending: number; completionRate: number }; rows: Row[]; byEmployee: Emp[]; truncated: boolean };

function Inner() {
  const sp = useSearchParams();
  const { me, colors } = useApp();
  const toast = useToast();
  const [f, setF] = useState({
    type: sp.get('type') ?? 'period', from: toDateInput(startOfMonth(new Date())), to: toDateInput(endOfMonth(new Date())),
    clientId: sp.get('clientId') ?? '', employeeId: sp.get('employeeId') ?? '', visitType: '', status: '', city: '',
  });
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [emps, setEmps] = useState<{ id: string; name: string }[]>([]);
  const [rep, setRep] = useState<Rep | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [a4, setA4] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: { id: string; name: string }[] }>('/api/clients?limit=200').then((r) => setClients(r.items));
    api('/api/employees?all=1').then(setEmps);
  }, []);

  const run = async () => {
    setLoading(true);
    try {
      setRep(await api<Rep>('/api/reports' + qs({
        report: f.type, type: f.visitType, from: f.from ? combine(f.from, '00:00').toISOString() : undefined, to: f.to ? addDays(combine(f.to, '00:00'), 1).toISOString() : undefined,
        clientId: f.clientId, employeeId: f.employeeId, status: f.status, city: f.city,
      })));
    } catch (e) { toast('error', (e as ClientError).message); setRep(null); }
    finally { setLoading(false); }
  };
  useEffect(() => { run(); }, [f.type]); // eslint-disable-line react-hooks/exhaustive-deps

  const preset = (k: string) => {
    const n = new Date();
    const r: Record<string, [Date, Date]> = {
      month: [startOfMonth(n), endOfMonth(n)], last: [startOfMonth(subMonths(n, 1)), endOfMonth(subMonths(n, 1))],
      d30: [addDays(n, -29), n], year: [startOfYear(n), n], next: [n, addDays(n, 30)],
    };
    setF({ ...f, from: toDateInput(r[k][0]), to: toDateInput(r[k][1]) });
  };

  const typeLabel = TYPES.find((t) => t.v === f.type)?.l ?? '';
  const filterText = () => [
    `Período: ${f.from ? fDate(combine(f.from, '00:00')) : '—'} a ${f.to ? fDate(combine(f.to, '00:00')) : '—'}`,
    f.clientId && `Cliente: ${clients.find((c) => c.id === f.clientId)?.name}`,
    f.employeeId && `Funcionário: ${emps.find((c) => c.id === f.employeeId)?.name}`,
    f.visitType && `Tipo: ${f.visitType}`, f.status && `Status: ${STATUS_LABEL[f.status as DisplayStatus]}`, f.city && `Cidade: ${f.city}`,
  ].filter(Boolean).join(' · ');
  const showEmp = f.type === 'productivity' || f.type === 'completion_rate';
  const fileBase = `relatorio-${f.type}-${f.from}-a-${f.to}`;

  const exportExcel = async () => {
    if (!rep) return;
    setExporting('xlsx');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = me?.company.name ?? 'Agenda de Visitas';
      const resumo = wb.addWorksheet('Resumo');
      resumo.addRows([[`${me?.company.name ?? ''} — ${typeLabel}`], [filterText()], [`Gerado em ${fDateTime(new Date())}`], [],
        ['Total', rep.summary.total], ['Concluídas', rep.summary.completed], ['Pendentes', rep.summary.pending], ['Atrasadas', rep.summary.late], ['Não realizadas', rep.summary.notDone], ['Canceladas', rep.summary.canceled], ['Taxa de conclusão (%)', rep.summary.completionRate]]);
      resumo.getRow(1).font = { bold: true, size: 14 };
      resumo.getColumn(1).width = 28;
      const ws = wb.addWorksheet('Visitas');
      ws.columns = [
        { header: 'Nº', key: 'code', width: 7 }, { header: 'Data', key: 'date', width: 12 }, { header: 'Início', key: 'start', width: 8 }, { header: 'Término', key: 'end', width: 8 },
        { header: 'Cliente', key: 'client', width: 32 }, { header: 'Cidade', key: 'city', width: 18 }, { header: 'Funcionário', key: 'employee', width: 22 }, { header: 'Tipo', key: 'type', width: 18 },
        { header: 'Assunto', key: 'subject', width: 32 }, { header: 'Prioridade', key: 'priority', width: 11 }, { header: 'Status', key: 'status', width: 16 }, { header: 'Resultado', key: 'result', width: 22 },
        { header: 'Retorno', key: 'ret', width: 9 }, { header: 'Duração (min)', key: 'dur', width: 13 }, { header: 'Relatório / motivo', key: 'report', width: 50 },
      ];
      for (const r of rep.rows) ws.addRow({ code: r.code, date: fDate(r.startAt), start: fTime(r.startAt), end: fTime(r.endAt), client: r.client, city: r.city ?? '', employee: r.employee, type: r.type, subject: r.subject, priority: PRIORITY_LABEL[r.priority], status: STATUS_LABEL[r.displayStatus], result: r.result ? RESULT_LABEL[r.result] : '', ret: r.needsReturn ? 'Sim' : '', dur: r.durationMin ?? '', report: r.report ?? r.notDoneReason ?? '' });
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF253253' } };
      ws.autoFilter = { from: 'A1', to: 'O1' };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const we = wb.addWorksheet('Por funcionário');
      we.columns = [{ header: 'Funcionário', key: 'name', width: 26 }, { header: 'Total', key: 'total', width: 8 }, { header: 'Concluídas', key: 'completed', width: 11 }, { header: 'Não realizadas', key: 'notDone', width: 14 }, { header: 'Canceladas', key: 'canceled', width: 11 }, { header: 'Atrasadas', key: 'late', width: 10 }, { header: 'Duração média (min)', key: 'avgDuration', width: 19 }, { header: 'Taxa de conclusão (%)', key: 'rate', width: 20 }];
      rep.byEmployee.forEach((e) => we.addRow(e));
      we.getRow(1).font = { bold: true };
      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileBase}.xlsx`);
    } catch (e) { toast('error', 'Falha ao gerar Excel.'); console.error(e); }
    finally { setExporting(null); }
  };

  const exportPdf = async () => {
    if (!rep) return;
    setExporting('pdf');
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      doc.setFontSize(15); doc.text(`${me?.company.name ?? ''} — ${typeLabel}`, 40, 40);
      doc.setFontSize(9); doc.setTextColor(100); doc.text(filterText(), 40, 56); doc.text(`Gerado em ${fDateTime(new Date())}`, 40, 68);
      const s = rep.summary;
      doc.setTextColor(30); doc.setFontSize(10);
      doc.text(`Total: ${s.total}   Concluídas: ${s.completed}   Pendentes: ${s.pending}   Atrasadas: ${s.late}   Não realizadas: ${s.notDone}   Canceladas: ${s.canceled}   Taxa de conclusão: ${s.completionRate}%`, 40, 88);
      let y = 100;
      if (showEmp || rep.byEmployee.length) {
        autoTable(doc, { startY: y, head: [['Funcionário', 'Total', 'Concluídas', 'Não realizadas', 'Canceladas', 'Atrasadas', 'Duração média', 'Taxa']], body: rep.byEmployee.map((e) => [e.name, e.total, e.completed, e.notDone, e.canceled, e.late, e.avgDuration != null ? `${e.avgDuration} min` : '—', `${e.rate}%`]), styles: { fontSize: 8 }, headStyles: { fillColor: [37, 50, 83] } });
        y = (doc as any).lastAutoTable.finalY + 16;
      }
      if (!showEmp) {
        autoTable(doc, { startY: y, head: [['Nº', 'Data', 'Horário', 'Cliente', 'Funcionário', 'Tipo', 'Status', 'Resultado / motivo']], body: rep.rows.map((r) => [r.code, fDate(r.startAt), `${fTime(r.startAt)}–${fTime(r.endAt)}`, r.client, r.employee, r.type, STATUS_LABEL[r.displayStatus], r.result ? RESULT_LABEL[r.result] + (r.needsReturn ? ' (retorno)' : '') : r.notDoneReason ?? '']), styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [37, 50, 83] }, columnStyles: { 3: { cellWidth: 150 }, 7: { cellWidth: 160 } } });
      }
      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(150); doc.text(`Página ${i} de ${pages}`, doc.internal.pageSize.getWidth() - 90, doc.internal.pageSize.getHeight() - 20); }
      doc.save(`${fileBase}.pdf`);
    } catch (e) { toast('error', 'Falha ao gerar PDF.'); console.error(e); }
    finally { setExporting(null); }
  };

  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Filtre, visualize e exporte em PDF ou Excel." actions={rep && <>
        <button className="btn-primary" onClick={() => setA4(fDateTime(new Date()))}><FileText className="h-4 w-4" />Visualizar A4</button>
        <button className="btn-secondary" onClick={exportPdf} disabled={!!exporting}>{exporting === 'pdf' ? <Spinner className="h-4 w-4" /> : <FileDown className="h-4 w-4" />}PDF</button>
        <button className="btn-secondary" onClick={exportExcel} disabled={!!exporting}>{exporting === 'xlsx' ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />}Excel</button>
      </>} />

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {TYPES.map((t) => <button key={t.v} onClick={() => setF({ ...f, type: t.v })} className={`whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition ${f.type === t.v ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'}`}>{t.l}</button>)}
      </div>

      <section className="card mb-6 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label">Data inicial</label><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
          <div><label className="label">Data final</label><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
          <div><label className="label">Cliente{f.type === 'client_history' && <span className="text-red-500"> *</span>}</label><select className="input" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Todos</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label className="label">Funcionário</label><select className="input" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}><option value="">Todos</option>{emps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label className="label">Tipo de visita</label><select className="input" value={f.visitType} onChange={(e) => setF({ ...f, visitType: e.target.value })}><option value="">Todos</option>{me?.company.visitTypes.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="label">Status</label><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Todos</option>{[...STATUSES, 'LATE' as const].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div>
          <div><label className="label">Cidade</label><input className="input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} placeholder="Ex.: Marabá" /></div>
          <div className="flex items-end"><button className="btn-primary w-full" onClick={run} disabled={loading}>{loading ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />}Gerar relatório</button></div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {[['month', 'Este mês'], ['last', 'Mês passado'], ['d30', 'Últimos 30 dias'], ['year', 'Este ano'], ['next', 'Próximos 30 dias']].map(([k, l]) => <button key={k} className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300" onClick={() => preset(k)}>{l}</button>)}
        </div>
      </section>

      {loading && !rep ? <Loading /> : !rep ? <div className="card"><EmptyState icon={BarChart3} title="Selecione os filtros e gere o relatório" /></div> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[['Total', rep.summary.total, '#475569'], ['Concluídas', rep.summary.completed, colors.COMPLETED], ['Pendentes', rep.summary.pending, colors.SCHEDULED], ['Atrasadas', rep.summary.late, colors.LATE], ['Não realizadas', rep.summary.notDone, '#9f1239'], ['Canceladas', rep.summary.canceled, colors.CANCELED], ['Taxa de conclusão', `${rep.summary.completionRate}%`, colors.COMPLETED]].map(([l, v, c]) => (
              <div key={l as string} className="card p-3"><p className="text-xs text-slate-500">{l}</p><p className="text-xl font-bold tabular-nums" style={{ color: c as string }}>{v}</p></div>
            ))}
          </div>

          {(showEmp || rep.byEmployee.length > 1) && (
            <section className="card overflow-x-auto">
              <h2 className="border-b border-slate-100 p-4 font-semibold dark:border-slate-800">Produtividade por funcionário</h2>
              <table className="table-base">
                <thead><tr><th>Funcionário</th><th className="text-right">Total</th><th className="text-right">Concluídas</th><th className="text-right">Não realizadas</th><th className="text-right">Canceladas</th><th className="text-right">Atrasadas</th><th className="text-right">Duração média</th><th>Taxa de conclusão</th></tr></thead>
                <tbody>
                  {rep.byEmployee.map((e) => (
                    <tr key={e.name}>
                      <td className="font-medium">{e.name}</td><td className="text-right tabular-nums">{e.total}</td><td className="text-right tabular-nums">{e.completed}</td><td className="text-right tabular-nums">{e.notDone}</td><td className="text-right tabular-nums">{e.canceled}</td><td className="text-right tabular-nums">{e.late}</td>
                      <td className="text-right tabular-nums">{e.avgDuration != null ? `${e.avgDuration} min` : '—'}</td>
                      <td className="min-w-40"><div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full" style={{ width: `${e.rate}%`, background: colors.COMPLETED }} /></div><span className="w-12 text-right text-xs font-semibold tabular-nums">{e.rate}%</span></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {!showEmp && (
            <section className="card overflow-x-auto">
              <h2 className="border-b border-slate-100 p-4 font-semibold dark:border-slate-800">{typeLabel} ({rep.rows.length}){rep.truncated && <span className="ml-2 text-xs font-normal text-amber-600">limitado a 5.000 registros — refine o filtro</span>}</h2>
              {rep.rows.length ? (
                <table className="table-base">
                  <thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Funcionário</th><th>Tipo</th><th>Status</th><th>Resultado / motivo</th></tr></thead>
                  <tbody>
                    {rep.rows.map((r) => (
                      <tr key={r.id} className="cursor-pointer" onClick={() => window.open(`/visitas/${r.id}`, '_blank')}>
                        <td className="text-slate-400">#{r.code}</td>
                        <td className="whitespace-nowrap tabular-nums">{fDate(r.startAt)} <span className="text-xs text-slate-500">{fTime(r.startAt)}</span></td>
                        <td><p className="font-medium">{r.client}</p>{r.city && <p className="text-xs text-slate-500">{r.city}</p>}</td>
                        <td>{r.employee}</td><td>{r.type}</td>
                        <td><StatusBadge status={r.status} startAt={r.startAt} size="sm" /></td>
                        <td className="max-w-xs text-xs text-slate-600 dark:text-slate-400">{r.result ? `${RESULT_LABEL[r.result]}${r.needsReturn ? ' · retorno' : ''}${r.durationMin != null ? ` · ${r.durationMin} min` : ''}` : r.notDoneReason ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <EmptyState title="Nenhuma visita com estes filtros" />}
            </section>
          )}
        </div>
      )}

      {rep && a4 && (
        <ReportA4
          onClose={() => setA4(null)}
          company={me?.company.name ?? ''} logo={me?.company.logo || '/logo.png'} title={typeLabel}
          filterText={filterText()} generatedAt={a4}
          summary={rep.summary} rows={rep.rows} byEmployee={rep.byEmployee}
          showRows={!showEmp} showEmployees={showEmp || rep.byEmployee.length > 1} colors={colors}
        />
      )}
    </div>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Page() { return <Suspense><Inner /></Suspense>; }
