import { Link } from 'react-router-dom';
import { CheckCheck, Bell } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Empty, useAction } from '../components/ui.jsx';
import { fmtDateTime } from '../lib/format.js';

const DOT = { info: 'var(--primary)', warning: 'var(--warn)', danger: 'var(--bad)', success: 'var(--good)' };

export default function Notifications() {
  const { refresh } = useAuth();
  const { data, loading, reload } = useLoad(() => api('/notifications'));
  const [run] = useAction();
  const readAll = () => run(() => api('/notifications/read', { method: 'POST', body: {} })).then(() => { reload(); refresh(); });
  const read = (id) => api('/notifications/read', { method: 'POST', body: { ids: [id] } }).then(() => { reload(); refresh(); });
  return (
    <>
      <PageHead title="Central de notificações" subtitle={data ? `${data.unread} não lida(s)` : ''}>
        <button className="btn" onClick={readAll} disabled={!data?.unread}><CheckCheck /> Marcar todas como lidas</button>
      </PageHead>
      {loading && !data ? <Loading /> : <div className="card">
        {!data.items.length ? <Empty icon={Bell}>Nenhuma notificação.</Empty> : data.items.map((n) => (
          <div key={n.id} className="row" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', alignItems: 'flex-start', background: n.read_at ? undefined : 'var(--surface-2)' }}>
            <span className="dot" style={{ background: DOT[n.severity], marginTop: 7 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: n.read_at ? 500 : 700 }}>{n.title}</div>
              <div className="muted">{n.message}</div>
              <div className="subtle">{fmtDateTime(n.created_at)}</div>
            </div>
            {n.link && <Link className="btn btn-sm" to={n.link} onClick={() => !n.read_at && read(n.id)}>Abrir</Link>}
            {!n.read_at && <button className="btn btn-sm btn-ghost" onClick={() => read(n.id)}>Marcar lida</button>}
          </div>
        ))}
      </div>}
    </>
  );
}
