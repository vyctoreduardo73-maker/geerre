import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { Field } from './ui.jsx';

export const PERIODS = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['month', 'Mês atual'], ['custom', 'Personalizado']];

/** Filtros de período + funcionário/departamento/filial em uma linha */
export default function Filters({ value, onChange, showEmployee = true, periods = PERIODS }) {
  const [opts, setOpts] = useState({ employees: [], departments: [], branches: [] });
  useEffect(() => {
    Promise.all([api('/employees?active=true'), api('/org/departments'), api('/org/branches')])
      .then(([employees, departments, branches]) => setOpts({ employees, departments, branches })).catch(() => {});
  }, []);
  const set = (k, v) => onChange({ ...value, [k]: v });
  return (
    <div className="filters card card-pad" style={{ padding: 12 }}>
      <div className="field"><span>Período</span>
        <div className="seg">{periods.map(([k, l]) => <button key={k} className={value.period === k ? 'on' : ''} onClick={() => set('period', k)}>{l}</button>)}</div>
      </div>
      {value.period === 'custom' && <>
        <Field label="De"><input type="date" className="input" value={value.from || ''} onChange={(e) => set('from', e.target.value)} /></Field>
        <Field label="Até"><input type="date" className="input" value={value.to || ''} onChange={(e) => set('to', e.target.value)} /></Field>
      </>}
      {showEmployee && <Field label="Funcionário"><select className="input" value={value.employee_id || ''} onChange={(e) => set('employee_id', e.target.value)}>
        <option value="">Todos</option>{opts.employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>}
      <Field label="Departamento"><select className="input" value={value.department_id || ''} onChange={(e) => set('department_id', e.target.value)}>
        <option value="">Todos</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Filial"><select className="input" value={value.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)}>
        <option value="">Todas</option>{opts.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
    </div>
  );
}

export const filterQuery = (f) => ({
  period: f.period === 'custom' ? undefined : f.period, from: f.period === 'custom' ? f.from : undefined, to: f.period === 'custom' ? f.to : undefined,
  employee_id: f.employee_id, department_id: f.department_id, branch_id: f.branch_id,
});
