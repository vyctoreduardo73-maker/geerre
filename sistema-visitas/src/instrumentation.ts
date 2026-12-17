// Executado uma vez ao iniciar o servidor: agenda o verificador de lembretes (apenas no runtime Node).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
