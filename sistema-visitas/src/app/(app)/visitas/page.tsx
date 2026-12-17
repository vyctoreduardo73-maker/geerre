import { Suspense } from 'react';
import { VisitList } from './visit-list';
export const metadata = { title: 'Visitas' };
export default function Page() { return <Suspense><VisitList /></Suspense>; }
