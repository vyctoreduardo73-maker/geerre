import { ClientForm } from '@/components/client-form';
import { PageHeader } from '@/components/ui';
export const metadata = { title: 'Novo cliente' };
export default function Page() { return <div className="mx-auto max-w-4xl"><PageHeader title="Novo cliente" /><ClientForm /></div>; }
