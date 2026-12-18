'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import clsx from 'clsx';
import { createPortal } from 'react-dom';
import { X, Loader2, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { STATUS_LABEL, colorGroup, displayStatus, PRIORITY_LABEL, type DisplayStatus } from '@/lib/constants';
import { useApp } from './app-context';

export function Field({ label, error, children, hint, className, required }: { label?: string; error?: string; hint?: string; children: React.ReactNode; className?: string; required?: boolean }) {
  return (
    <div className={className}>
      {label && <label className="label">{label}{required && <span className="text-red-500"> *</span>}</label>}
      {children}
      {error ? <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{error}</p> : hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('animate-spin', className ?? 'h-5 w-5')} aria-label="Carregando" />;
}

export function Loading({ text = 'Carregando...' }: { text?: string }) {
  return <div className="flex items-center justify-center gap-3 py-16 text-slate-500"><Spinner /> {text}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon?: React.ElementType; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {Icon && <div className="mb-3 rounded-2xl bg-slate-100 p-3 text-slate-400 dark:bg-slate-800"><Icon className="h-7 w-7" /></div>}
      <p className="font-semibold text-slate-700 dark:text-slate-200">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function StatusBadge({ status, startAt, size = 'md' }: { status: string; startAt?: string | Date; size?: 'sm' | 'md' }) {
  const { colors } = useApp();
  const ds: DisplayStatus = startAt ? displayStatus(status, startAt) : (status as DisplayStatus);
  const color = colors[colorGroup(ds)];
  const label = ds === 'LATE' ? `Atrasada${status !== 'SCHEDULED' ? ` · ${STATUS_LABEL[status as DisplayStatus]}` : ''}` : STATUS_LABEL[ds];
  return (
    <span className={clsx('chip whitespace-nowrap', size === 'sm' && 'px-2 text-[11px]')} style={{ backgroundColor: color + '1f', color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const cls: Record<string, string> = {
    LOW: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    NORMAL: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    HIGH: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    URGENT: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  };
  return <span className={clsx('chip', cls[priority])}>{PRIORITY_LABEL[priority]}</span>;
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open || typeof document === 'undefined') return null;
  const w = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={title}>
      <div className={clsx('flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-2xl', w)}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-ghost -mr-2 p-2" onClick={onClose} aria-label="Fechar"><X className="h-5 w-5" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="safe-bottom flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 dark:border-slate-800 sm:flex-row sm:justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---- Notificações rápidas (toasts) ----
type Toast = { id: number; type: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<(type: Toast['type'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((type: Toast['type'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, type, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), type === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3 sm:bottom-6 sm:left-auto sm:right-6 sm:top-auto sm:items-end">
        {items.map((t) => {
          const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
          return (
            <div key={t.id} role="status" className={clsx('pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg',
              t.type === 'success' ? 'bg-emerald-600' : t.type === 'error' ? 'bg-red-600' : 'bg-slate-800')}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" /> <span>{t.text}</span>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function ConfirmButton({ onConfirm, children, className, title = 'Confirmar ação', message, confirmText = 'Confirmar', danger }: { onConfirm: () => Promise<void> | void; children: React.ReactNode; className?: string; title?: string; message: string; confirmText?: string; danger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{children}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} size="sm"
        footer={<>
          <button className="btn-secondary" onClick={() => setOpen(false)}>Voltar</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); setOpen(false); } finally { setBusy(false); } }}>
            {busy && <Spinner className="h-4 w-4" />}{confirmText}
          </button>
        </>}>
        <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
      </Modal>
    </>
  );
}

export function StatCard({ label, value, icon: Icon, color, hint, href }: { label: string; value: React.ReactNode; icon: React.ElementType; color: string; hint?: string; href?: string }) {
  const inner = (
    <div className="card flex h-full items-start gap-3 p-4 transition hover:shadow-md">
      <div className="rounded-xl p-2.5" style={{ backgroundColor: color + '1a', color }}><Icon className="h-5 w-5" /></div>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        <p className="mt-0.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{value}</p>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    </div>
  );
  return href ? <a href={href} className="block">{inner}</a> : inner;
}
