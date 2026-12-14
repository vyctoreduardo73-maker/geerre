# Ponto Seguro — Controle de ponto com reconhecimento facial e geolocalização

Sistema web multiempresa (SaaS) para registro de ponto eletrônico. A marcação só é aceita quando o funcionário
está **fisicamente dentro do raio de um local autorizado**, é **reconhecido pelo rosto** com prova de vida e está
**dentro da sua escala**. O horário é sempre o do servidor. Funciona em qualquer navegador moderno, no computador e no celular.

## Sumário
1. [Arquitetura](#arquitetura)
2. [Como executar (desenvolvimento)](#como-executar-desenvolvimento)
3. [Publicação em produção](#publicação-em-produção)
4. [Usuários de demonstração](#usuários-de-demonstração)
5. [Como cada requisito foi atendido](#como-cada-requisito-foi-atendido)
6. [Testes automatizados](#testes-automatizados)
7. [Limitações conhecidas e recomendações](#limitações-conhecidas-e-recomendações)
8. [LGPD](#lgpd)
9. [Etapas de desenvolvimento](#etapas-de-desenvolvimento)

---

## Arquitetura

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + Vite, React Router, Recharts (gráficos), Leaflet/OpenStreetMap (mapas), face-api (modelos servidos localmente), jsQR |
| Backend | Node.js 22 + Express 5, API REST, validação com Zod |
| Banco | PostgreSQL 16 (migrações versionadas em `server/src/migrations`) |
| Arquivos | Evidências, atestados e logotipos **criptografados (AES-256-GCM)** em disco |
| Relatórios | PDF (pdfkit), Excel (exceljs), CSV |
| Implantação | Docker + docker compose + Caddy (HTTPS automático) |

```
ponto/
├── server/                 API, regras de negócio, jobs e testes
│   ├── src/routes/         auth, admin, org, employees, locations, face, punches, timesheet, requests, reports, misc
│   ├── src/lib/            journey (cálculo de jornada), geo (GPS/antifraude), face (biometria/prova de vida), crypto, exporters…
│   ├── src/jobs/           alertas de jornada, retenção LGPD, backup automático (pg_dump)
│   ├── src/migrations/     esquema completo do banco
│   └── test/               testes unitários e de integração (PostgreSQL real)
├── web/                    SPA React (painel administrativo, tela de ponto, terminal/quiosque)
├── Dockerfile · docker-compose.yml · Caddyfile · .env.example
```

**Isolamento multiempresa:** todas as tabelas de negócio têm `company_id`, e todas as consultas filtram pela empresa da
sessão. O administrador geral troca de empresa pelo seletor (cabeçalho `X-Company-Id`). O gestor enxerga apenas a própria equipe.

### Pipeline de uma marcação (`POST /api/punch`)
1. Funcionário ativo, com escala e com biometria cadastrada (`NO_SCHEDULE`, `FACE_NOT_ENROLLED`).
2. GPS: leitura presente, precisão máxima configurável, heurísticas de falsificação (abaixo).
3. Local autorizado mais próximo, entre os vinculados ao funcionário ou ao departamento: fora do raio → **"Registro não autorizado. Você está fora da área permitida para marcação de ponto."**
4. QR Code do local (opcional, por local).
5. Desafio de prova de vida (aleatório, de uso único, válido por 3 min) revalidado no servidor.
6. Comparação facial 1:1 com o template do funcionário e 1:N contra os demais rostos da empresa (impede usar o rosto de outra pessoa).
7. Transação com bloqueio por funcionário: duplicidade (60 s e idempotência por `client_request_id`), escala (cedo demais ou após o turno), jornada encerrada e sequência válida (entrada → saída intervalo → retorno intervalo → saída).
8. Gravação com **NSR sequencial por empresa** e **cadeia de hash SHA-256** (qualquer adulteração é detectada em *Segurança › Integridade*), protocolo e comprovante em PDF.

As tabelas de marcações, anulações e auditoria são **somente-inclusão** (gatilho no banco impede UPDATE/DELETE). Correções geram novas marcações do tipo "ajuste" e anulações vinculadas, e o original é sempre preservado.

---

## Como executar (desenvolvimento)

Pré-requisitos: Node 20+ e PostgreSQL 14+.

```bash
createuser -P ponto        # senha: ponto
```
```bash
createdb -O ponto ponto
```
```bash
cd server && npm install && npm run seed -- --demo && npm run dev
```
```bash
cd web && npm install && npm run dev
```

Acesse http://localhost:5173. O Vite redireciona `/api` para a API na porta 3000.
Variáveis opcionais estão em `.env.example`. Em desenvolvimento, as chaves de criptografia são derivadas automaticamente.

> Câmera e GPS só funcionam em **HTTPS** ou em `localhost`. Para testar no celular, use o deploy com HTTPS ou um túnel.

## Publicação em produção

```bash
cp .env.example .env
```
Preencha `DOMAIN`, `POSTGRES_PASSWORD`, `BIOMETRIC_KEY`, `APP_KEY` e `SUPERADMIN_*` (gere as chaves com o comando indicado no arquivo).
O domínio precisa apontar para o servidor, com as portas 80 e 443 abertas.

```bash
docker compose up -d --build
```
```bash
docker compose exec app node src/seed.js
```

O segundo comando cria o administrador geral (é exigida a troca de senha no primeiro acesso, e o 2FA é obrigatório).
Depois, cadastre as empresas em *Empresas*.

- **HTTPS:** o Caddy obtém e renova certificados automaticamente. A aplicação redireciona HTTP→HTTPS e envia HSTS, CSP, Permissions-Policy (câmera e GPS só na própria origem) e cookies `Secure; HttpOnly; SameSite=Strict`.
- **Backup:** `pg_dump` diário (horário `BACKUP_HOUR_UTC`), com rotação de `BACKUP_RETENTION_DAYS` dias, no volume `backups`. Execução manual: `docker compose exec app npm run backup`. Copie esse volume para um armazenamento externo.
- **Chaves:** guarde `BIOMETRIC_KEY` e `APP_KEY` em um cofre. Sem elas, os templates faciais, as evidências e os segredos 2FA ficam ilegíveis. A aplicação não inicia em produção sem essas chaves.
- Dados de demonstração são bloqueados em produção (`ALLOW_DEMO=true` para forçar).

### Opção sem servidor próprio: Render + Supabase

O banco fica no Supabase (schema `ponto`, isolado das demais tabelas do projeto) e a aplicação no Render. O arquivo `render.yaml`, na raiz do repositório, já traz toda a configuração.

1. No Supabase, abra o projeto, clique em **Connect** e copie a URI do **Session pooler** (porta 5432). Troque `[YOUR-PASSWORD]` pela senha do banco.
2. No Render (https://render.com), escolha **New › Blueprint**, conecte o GitHub e selecione este repositório e a branch.
3. Quando pedido, preencha `DATABASE_URL` (a URI do passo 1), `SUPERADMIN_EMAIL` e `SUPERADMIN_PASSWORD` (mínimo de 10 caracteres, com maiúscula, minúscula e número).
4. Clique em **Apply**. Em alguns minutos o sistema fica disponível em `https://ponto-seguro.onrender.com` (ou no nome que o Render atribuir), já com HTTPS.
5. Entre com o administrador geral. O sistema pede a troca de senha e a configuração do 2FA.
6. **Guarde as chaves** `BIOMETRIC_KEY` e `APP_KEY` geradas pelo Render (Environment) em um local seguro.

Variáveis específicas desse modo: `DB_SCHEMA=ponto`, `DB_SSL=no-verify` (conexão criptografada com o pooler do Supabase), `STORAGE_DRIVER=db` (arquivos criptografados guardados no banco, porque o Render gratuito não tem disco persistente) e `BACKUP_ENABLED=false` (o Render gratuito não tem disco para guardar os backups).

Limites do plano gratuito:
- O Render "adormece" o serviço após 15 minutos sem acesso. O primeiro acesso seguinte leva cerca de 1 minuto, e os alertas automáticos não rodam enquanto ele dorme. Para uso real, o plano pago mais simples elimina isso.
- **O plano gratuito do Supabase não faz backup automático.** Para uso real, use o plano Pro do Supabase (backups diários) ou exporte o banco periodicamente: `pg_dump --schema=ponto "URI-do-session-pooler" > backup.sql`.
- O banco gratuito do Supabase tem 500 MB, compartilhados com os outros sistemas do projeto. As fotos de evidência (cerca de 20 KB cada) ocupam a maior parte. Ajuste a retenção de evidências em *Configurações* conforme o número de funcionários.

### Opção Cloudflare Workers + Supabase

O sistema também roda no Cloudflare Workers (configuração em `server/wrangler.jsonc`, entrada em `server/src/worker.js`). Ele foi testado localmente no próprio runtime do Cloudflare (`wrangler dev`): login, 2FA, cadastro facial, registro de ponto, bloqueio fora da área, relatórios PDF/Excel/CSV e todas as telas.

**Requer o plano Workers Paid (cerca de US$ 5/mês).** No plano grátis, cada requisição tem só 10 ms de CPU, e o hash de senha do login passa disso.

1. Aplique as migrações no banco antes (no Supabase deste projeto já estão aplicadas). No Workers elas não rodam sozinhas (`SKIP_MIGRATIONS=true`).
2. No Cloudflare, vá em **Workers & Pages › Create › Import a repository** e escolha o repositório e a branch.
   - **Root directory:** `ponto/server`
   - **Build command:** `cd ../web && npm ci --include=dev && npm run build && cd ../server && npm ci`
   - **Deploy command:** `npx wrangler deploy`
3. Depois do primeiro deploy, abra **Settings › Variables and Secrets** e adicione como *Secret*: `DATABASE_URL` (URI do Session pooler do Supabase), `BIOMETRIC_KEY` e `APP_KEY` (64 caracteres hex: `openssl rand -hex 32`), `SUPERADMIN_EMAIL` e `SUPERADMIN_PASSWORD`. Faça o deploy de novo.
4. Acesse `https://ponto-seguro.<sua-conta>.workers.dev`. O administrador é criado no primeiro acesso.

Detalhes desse modo: uma conexão com o banco por requisição (`DB_PER_REQUEST=true`), alertas e retenção via Cron Triggers (a cada 5 min, diário às 03h UTC e semanal) e IP real do cliente via `cf-connecting-ip`. Os cabeçalhos de segurança das páginas estáticas ficam em `web/public/_headers`.

## Usuários de demonstração

Criados por `npm run seed -- --demo` (empresa "Construtora Horizonte Ltda", 10 funcionários, 3 locais, 5 escalas e 30 dias de histórico):

| Perfil | E-mail | Senha |
|---|---|---|
| Administrador geral | admin@ponto.local | Admin@2026 (exige configurar 2FA no 1º acesso) |
| Administrador da empresa (RH) | rh@horizonte.com.br | Senha@123 |
| Gestor (Operações) | gestora@horizonte.com.br | Senha@123 |
| Funcionário | funcionario@horizonte.com.br | Senha@123 |
| Terminal (quiosque, 1:N) | terminal@horizonte.com.br | Senha@123 |

O funcionário "João" não tem escala, para demonstrar o bloqueio. Local principal: Av. Paulista (-23.564421, -46.652492), raio de 100 m.

## Como cada requisito foi atendido

| Requisito | Implementação |
|---|---|
| Perfis | superadmin, administrador da empresa, gestor, funcionário e terminal, com permissões aplicadas no servidor (`middleware/auth.js`) |
| Reconhecimento facial | Cadastro guiado com prova de vida, 1:1 na marcação, 1:N no quiosque e entre funcionários, templates criptografados, recadastro, bloqueio de rosto já cadastrado para outra pessoa e registro de tentativas inválidas |
| Prova de vida | Desafio aleatório (piscar, virar à esquerda/direita, sorrir) gerado e validado no servidor, verificação de ordem e tempo das ações e rejeição de descritores idênticos (foto estática/tela) ou inconsistentes |
| Geolocalização | Locais ilimitados (busca de endereço, mapa, raio), vínculo por funcionário/departamento/todos, cálculo de distância (haversine) e a mensagem de bloqueio exigida |
| Antifraude de GPS | Precisão insuficiente, leitura antiga ou futura, precisão irreal, poucas casas decimais, leituras idênticas, deslocamento impossível (>300 km/h) e fuso divergente. Marcações suspeitas são sinalizadas ou bloqueadas (configurável) |
| Tela de ponto | Nome, foto, data/hora do servidor, local, status da câmera/GPS/rosto/área, próximo tipo detectado automaticamente, confirmação com protocolo, evidência e comprovante PDF |
| Dashboard | Cards (presentes, atrasos, ausentes, fora da área, suspeitas…), presença ao vivo por unidade, gráficos diário, mensal, por filial e por funcionário, com filtros de período/funcionário/departamento/filial |
| Escalas | Semanal (seg–sex, seg–sáb, personalizada), 12x36, flexível, ciclo personalizado, turno noturno, intervalos, folgas, feriados (por filial) e tolerância |
| Cálculos | Horas trabalhadas, previstas, extras, atrasos, saídas antecipadas, faltas, débito e banco de horas (atestados e justificativas aprovados abonam o dia) |
| Espelho de ponto | Mensal, com exportação PDF/Excel e assinatura eletrônica (reconfirmação de senha + hash SHA-256) |
| Ajustes | Solicitação pelo funcionário, aprovação, recusa ou pedido de informação pelo gestor/RH, mensagens, original preservado e auditoria |
| Relatórios | Por funcionário, presença, faltas, atrasos, horas extras, banco de horas, por filial, fora da área, suspeitas, alterações e produtividade (só indicadores de jornada), em PDF, Excel e CSV |
| Notificações | Central de notificações e alertas automáticos (falta de entrada/saída, jornada excedida, banco de horas, tentativas bloqueadas, solicitações) |
| Segurança | scrypt, 2FA TOTP para administradores, bloqueio após 5 tentativas, sessões com expiração por inatividade e duração máxima, revogação de sessões, CSRF, rate limit, logs de acesso, auditoria completa, HTTPS, backup e verificação de integridade |
| Extras | QR Code por local, comprovante, assinatura do espelho, atestados/documentos, departamentos, feriados, histórico completo do funcionário, importação via Excel (com modelo), modo quiosque, mapa de locais e presença por unidade |

## Testes automatizados

```bash
cd server && npm test
```

Executa 26 testes (9 unitários + 17 de integração) contra um PostgreSQL real (`TEST_DATABASE_URL`, padrão `ponto_test`, recriado a cada execução). Fluxos cobertos:

- Registro **fora da área autorizada** (bloqueio, mensagem e distância registrada)
- **Reconhecimento facial inválido**: rosto desconhecido, rosto de outro funcionário, foto estática e prova de vida falha
- **Registro duplicado**, sequência inválida e jornada encerrada
- **Funcionário sem escala**
- **Falha de GPS**: indisponível e precisão insuficiente
- Bloqueio de login, CSRF, 2FA obrigatório e isolamento entre empresas
- Consentimento LGPD, cadastro facial, rosto já cadastrado e desafio de uso único
- Imutabilidade das marcações e controle de acesso do funcionário
- Ajuste com aprovação do gestor, original preservado e integridade da cadeia de hash
- Espelho, banco de horas, assinatura e exportação de todos os relatórios
- Exportação de dados e revogação de consentimento (LGPD)
- Quiosque com identificação 1:N
- Atualização parcial validada de escalas, locais, funcionários e configurações
- Retenção LGPD: biometria de desligados eliminada após 30 dias
- Unitários: cálculo de jornada (atraso, extra, falta, noturno, 12x36, feriado), heurísticas de GPS, prova de vida, criptografia/TOTP (vetor RFC 6238) e fuso horário

Além disso, todas as telas foram exercitadas em navegador real (Chromium, com câmera e GPS simulados) no desktop e no celular, sem erros no console.

## Limitações conhecidas e recomendações

Por transparência:

- **GPS do navegador pode ser falsificado** (aplicativos de localização falsa, emuladores, extensões). O sistema **detecta e sinaliza** padrões suspeitos, mas nenhuma verificação no navegador é infalível. Para locais críticos, combine com QR Code dinâmico no local ou com o modo quiosque em dispositivo fixo.
- **Prova de vida no navegador**: os descritores faciais e as métricas são extraídos no dispositivo, e o servidor valida desafio, ordem, tempo e consistência. Um atacante determinado e técnico pode forjar esses dados. Para exigência alta, integre um serviço comercial de *liveness* certificado (ISO 30107-3). A arquitetura de desafio/validação no servidor facilita essa troca.
- O reconhecimento facial depende da iluminação e da qualidade da câmera. O limiar de similaridade é configurável por empresa.
- O mapa usa tiles e geocodificação do OpenStreetMap/Nominatim, que têm limites de uso. Em alto volume, configure um provedor próprio.
- O sistema calcula jornada e banco de horas, mas **não substitui validação jurídica**: confirme com o jurídico/contábil a aderência à Portaria MTP 671/2021 (REP-P) e às convenções coletivas da empresa.
- O `Dockerfile` segue o padrão oficial, mas a construção da imagem não pôde ser validada no ambiente de desenvolvimento usado (rede restrita). A aplicação foi validada em modo produção diretamente, inclusive com a configuração do Render (schema dedicado e arquivos no banco).

## LGPD

- **Consentimento** explícito e versionado antes do cadastro biométrico, com registro de data, IP e versão do termo.
- **Revogação** a qualquer momento: apaga os templates faciais imediatamente.
- **Portabilidade**: o funcionário exporta todos os seus dados (*Privacidade › Meus dados*).
- **Anonimização** de ex-funcionários pelo administrador, preservando os registros obrigatórios de jornada.
- **Retenção configurável**: evidências fotográficas, tentativas e logs de acesso são eliminados automaticamente após o prazo definido em *Configurações*. Templates faciais de funcionários desativados são eliminados 30 dias após a desativação.
- **Minimização**: armazena-se apenas o vetor numérico do rosto (criptografado), nunca a foto de cadastro. As fotos de evidência são criptografadas e têm retenção própria.
- **Auditoria** de todas as alterações e acessos administrativos.

## Etapas de desenvolvimento

| Etapa | Conteúdo |
|---|---|
| 1. Arquitetura e banco | Esquema multiempresa, migrações, imutabilidade e cadeia de hash |
| 2. Autenticação e permissões | Login, sessões, 2FA, perfis, CSRF, bloqueio e logs |
| 3. Cadastros | Empresas, usuários, funcionários (importação Excel), departamentos, filiais, feriados e escalas |
| 4. Geolocalização | Locais com mapa e raio, vínculos, QR Code e antifraude de GPS |
| 5. Reconhecimento facial | Consentimento, cadastro, prova de vida, 1:1 e 1:N |
| 6. Registro de ponto | Pipeline completo, comprovante, quiosque, ajustes e documentos |
| 7. Relatórios e dashboard | Cálculos de jornada, espelho, assinatura, relatórios, gráficos e notificações |
| 8. Testes e publicação | Testes automatizados, validação em navegador, Docker, HTTPS e backup |
