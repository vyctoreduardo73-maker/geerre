export default function Offline() {
  return (
    <div className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <h1 className="text-xl font-bold">Sem conexão</h1>
        <p className="mt-2 text-slate-500">Verifique sua internet. O sistema precisa estar online para salvar as informações.</p>
        <a href="/" className="btn-primary mt-6">Tentar novamente</a>
      </div>
    </div>
  );
}
