import { AppProvider } from '@/components/app-context';
import { AppShell } from '@/components/app-shell';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppProvider><AppShell>{children}</AppShell></AppProvider>;
}
