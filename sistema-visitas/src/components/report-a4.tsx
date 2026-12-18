'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { fDate, fTime } from '@/lib/dates';
import { RESULT_LABEL, STATUS_LABEL, type DisplayStatus } from '@/lib/constants';

export type A4Row = { id: string; code: number; startAt: string; endAt: string; client: string; city: string | null; employee: string; type: string; displayStatus: DisplayStatus; result: string | null; needsReturn: boolean; notDoneReason: string | null; durationMin: number | null };
export type A4Emp = { name: string; total: number; completed: number; notDone: number; canceled: number; late: number; avgDuration: number | null; rate: number };
type Summary = { total: number; completed: number; canceled: number; notDone: number; late: number; pending: number; completionRate: number };

type Props = {
  onClose: () => void;
  company: string; logo: string; title: string; filterText: string; generatedAt: string;
  summary: Summary; rows: A4Row[]; byEmployee: A4Emp[];
  showRows: boolean; showEmployees: boolean; colors: Record<string, string>;
};

// Medidas da folha A4 (retrato) em pixels CSS.
const MM = 96 / 25.4;
const PAD = 12; // margem da folha, em mm
const FOOTER_MM = 9;
const INNER = (297 - 2 * PAD - FOOTER_MM) * MM; // altura útil para o conteúdo
const COLS = [12, 21, 41, 28, 24, 23, 37]; // mm — soma 186 (largura útil)

export function ReportA4(p: Props) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<A4Row[][] | null>(null);
  const [zoom, setZoom] = useState(1);

  const closeRef = useRef(p.onClose);
  closeRef.current = p.onClose;
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (window.innerWidth - 16) / (210 * MM)));
    fit();
    window.addEventListener('resize', fit);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, []);

  // Mede cada linha numa folha invisível e distribui as linhas pelas páginas.
  useLayoutEffect(() => {
    const paginate = () => {
      const m = measureRef.current;
      if (!m) return;
      const h = (sel: string) => m.querySelector(sel)?.getBoundingClientRect().height ?? 0;
      const intro = h('[data-m=intro]');
      if (!p.showRows) { setPages([[]]); return; }
      const cont = h('[data-m=cont]');
      const thead = h('[data-m=thead]');
      const heights = [...m.querySelectorAll('[data-m=row]')].map((e) => e.getBoundingClientRect().height);
      const out: A4Row[][] = [];
      let cur: A4Row[] = [];
      let cap = INNER - intro - thead;
      let used = 0;
      heights.forEach((rh, i) => {
        if (used + rh > cap && cur.length) { out.push(cur); cur = []; used = 0; cap = INNER - cont - thead; }
        cur.push(p.rows[i]);
        used += rh;
      });
      out.push(cur);
      setPages(out);
    };
    paginate();
    document.fonts?.ready.then(paginate).catch(() => {});
  }, [p.rows, p.showRows, p.byEmployee, p.filterText]);

  const s = p.summary;
  const boxes: [string, string | number, string][] = [
    ['Total', s.total, '#475569'], ['Concluídas', s.completed, p.colors.COMPLETED], ['Pendentes', s.pending, p.colors.SCHEDULED],
    ['Atrasadas', s.late, p.colors.LATE], ['Não realizadas', s.notDone, '#9f1239'], ['Canceladas', s.canceled, p.colors.CANCELED],
    ['Conclusão', `${s.completionRate}%`, p.colors.COMPLETED],
  ];

  const Intro = () => (
    <div data-m="intro" style={{ paddingBottom: '5mm' }}>
      <div className="flex items-center gap-3 border-b-2 border-brand-900 pb-3">
        <img src={p.logo} alt="" className="h-14 w-14 shrink-0 rounded-full object-contain" />
        <div className="min-w-0 flex-1">
          <p className="text-[15pt] font-extrabold leading-tight text-brand-900">{p.company}</p>
          <p className="text-[11pt] font-semibold text-slate-600">{p.title}</p>
        </div>
        <div className="text-right text-[8pt] leading-tight text-slate-500">
          <p>Gerado em</p><p className="font-semibold text-slate-700">{p.generatedAt}</p>
        </div>
      </div>
      <p className="mt-2 text-[8.5pt] text-slate-600">{p.filterText}</p>
      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {boxes.map(([l, v, c]) => (
          <div key={l} className="rounded-md border border-slate-200 px-2 py-1.5">
            <p className="text-[7pt] uppercase tracking-wide text-slate-500">{l}</p>
            <p className="text-[13pt] font-bold tabular-nums leading-tight" style={{ color: c }}>{v}</p>
          </div>
        ))}
      </div>
      {p.showEmployees && (
        <>
          <p className="mb-1 mt-4 text-[9.5pt] font-bold text-brand-900">Produtividade por funcionário</p>
          <table className="w-full border-collapse text-[8.5pt]">
            <thead>
              <tr className="bg-brand-900 text-left text-white">
                {['Funcionário', 'Total', 'Concluídas', 'Não realiz.', 'Canceladas', 'Atrasadas', 'Duração média', 'Conclusão'].map((h, i) => (
                  <th key={h} className={`px-2 py-1 font-semibold ${i ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.byEmployee.map((e) => (
                <tr key={e.name} className="border-b border-slate-200">
                  <td className="px-2 py-1 font-medium">{e.name}</td>
                  {[e.total, e.completed, e.notDone, e.canceled, e.late, e.avgDuration != null ? `${e.avgDuration} min` : '—', `${e.rate}%`].map((v, i) => (
                    <td key={i} className="px-2 py-1 text-right tabular-nums">{v}</td>
                  ))}
                </tr>
              ))}
              {!p.byEmployee.length && <tr><td colSpan={8} className="px-2 py-2 text-center text-slate-500">Nenhuma visita com estes filtros.</td></tr>}
            </tbody>
          </table>
        </>
      )}
      {p.showRows && <p className="mt-4 text-[9.5pt] font-bold text-brand-900">Visitas ({p.rows.length})</p>}
    </div>
  );

  const Cont = () => (
    <div data-m="cont" style={{ paddingBottom: '3mm' }}>
      <div className="flex items-center justify-between border-b border-slate-300 pb-1.5 text-[8.5pt]">
        <span className="font-bold text-brand-900">{p.company}</span>
        <span className="text-slate-500">{p.title} — continuação</span>
      </div>
    </div>
  );

  const Head = (props: { m?: boolean }) => (
    <thead {...(props.m ? { 'data-m': 'thead' } : {})}>
      <tr className="bg-brand-900 text-left text-white">
        {['Nº', 'Data', 'Cliente', 'Funcionário', 'Tipo', 'Status', 'Resultado / motivo'].map((h) => <th key={h} className="px-1.5 py-1 font-semibold">{h}</th>)}
      </tr>
    </thead>
  );

  const RowEl = ({ r, m }: { r: A4Row; m?: boolean }) => {
    const c = p.colors[r.displayStatus] ?? '#475569';
    const res = r.result ? `${RESULT_LABEL[r.result]}${r.needsReturn ? ' · retorno' : ''}${r.durationMin != null ? ` · ${r.durationMin} min` : ''}` : r.notDoneReason ?? '';
    return (
      <tr {...(m ? { 'data-m': 'row' } : {})} className="border-b border-slate-200 align-top">
        <td className="px-1.5 py-1 text-slate-500">#{r.code}</td>
        <td className="px-1.5 py-1 tabular-nums">{fDate(r.startAt)}<br /><span className="text-slate-500">{fTime(r.startAt)}–{fTime(r.endAt)}</span></td>
        <td className="break-words px-1.5 py-1"><span className="font-medium">{r.client}</span>{r.city && <><br /><span className="text-slate-500">{r.city}</span></>}</td>
        <td className="break-words px-1.5 py-1">{r.employee}</td>
        <td className="break-words px-1.5 py-1">{r.type}</td>
        <td className="px-1.5 py-1"><span className="inline-block rounded px-1.5 py-0.5 font-semibold" style={{ color: c, background: `${c}1f` }}>{STATUS_LABEL[r.displayStatus]}</span></td>
        <td className="break-words px-1.5 py-1 text-slate-600">{res}</td>
      </tr>
    );
  };

  const Table = ({ rows, m }: { rows: A4Row[]; m?: boolean }) => (
    <table className="w-full table-fixed border-collapse text-[8pt] leading-snug">
      <colgroup>{COLS.map((w, i) => <col key={i} style={{ width: `${w}mm` }} />)}</colgroup>
      <Head m={m} />
      <tbody>{rows.map((r) => <RowEl key={r.id} r={r} m={m} />)}</tbody>
    </table>
  );

  const total = pages?.length ?? 1;

  return createPortal(
    <div className="a4-print fixed inset-0 z-[100] overflow-auto bg-slate-600/90 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Relatório em A4">
      <div className="no-print sticky top-0 z-10 flex items-center gap-2 bg-slate-900/95 px-3 py-2 text-white shadow">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{p.title} <span className="font-normal text-slate-400">· A4 · {total} {total === 1 ? 'página' : 'páginas'}</span></p>
        <button className="btn bg-white text-slate-900 hover:bg-slate-100" onClick={() => window.print()} disabled={!pages}><Printer className="h-4 w-4" />Imprimir / Salvar PDF</button>
        <button className="btn bg-white/10 text-white hover:bg-white/20" onClick={p.onClose} aria-label="Fechar"><X className="h-4 w-4" /><span className="hidden sm:inline">Fechar</span></button>
      </div>

      <div className="a4-zoom space-y-6 py-6" style={{ zoom }}>
        {pages?.map((rows, i) => (
          <div key={i} className="a4-page mx-auto bg-white text-slate-900 shadow-2xl" style={{ width: '210mm', minHeight: '297mm', padding: `${PAD}mm ${PAD}mm ${PAD}mm` }}>
            <div style={{ minHeight: `${INNER}px` }}>
              {i === 0 ? <Intro /> : <Cont />}
              {p.showRows && (rows.length ? <Table rows={rows} /> : i === 0 && <p className="py-6 text-center text-[9pt] text-slate-500">Nenhuma visita com estes filtros.</p>)}
            </div>
            <div className="flex items-end justify-between border-t border-slate-200 text-[7.5pt] text-slate-500" style={{ height: `${FOOTER_MM}mm` }}>
              <span>{p.company} · {p.title}</span>
              <span>Página {i + 1} de {total}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Folha invisível usada só para medir a altura das linhas */}
      <div ref={measureRef} className="a4-measure pointer-events-none absolute left-[-10000px] top-0 bg-white text-slate-900" style={{ width: '210mm', padding: `0 ${PAD}mm`, visibility: 'hidden' }} aria-hidden>
        <Intro />
        <Cont />
        {p.showRows && <Table rows={p.rows} m />}
      </div>
    </div>,
    document.body,
  );
}
