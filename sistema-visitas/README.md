# Sistema de Agendamento e Controle de Visitas

Sistema web completo para agendar, executar e acompanhar visitas de campo. Funciona no computador, tablet e celular (PWA instalável), com banco de dados PostgreSQL, login com níveis de acesso, histórico permanente e relatórios em PDF/Excel.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Front-end e API | Next.js 15 (App Router) + React 19 + TypeScript |
| Interface | Tailwind CSS, ícones Lucide, gráficos Recharts, tema claro/escuro |
| Banco de dados | PostgreSQL 16 + Prisma ORM (migrações versionadas) |
| Autenticação | Sessão JWT assinada (HS256) em cookie `httpOnly`, senhas com bcrypt (custo 12) |
| Exportação | ExcelJS (.xlsx) e jsPDF (.pdf) |
| Celular | PWA (manifesto + service worker), câmera e GPS do aparelho |

## Funcionalidades

- **Painel** com indicadores (total, hoje, realizadas, pendentes, canceladas, não realizadas, atrasadas, clientes, taxa de conclusão, em campo agora), gráficos por dia/semana/mês, realizadas x pendentes, visitas por funcionário e por cliente, desempenho da equipe e solicitações de reagendamento. Atualiza sozinho a cada minuto.
- **Clientes**: cadastro completo (CPF/CNPJ validados, máscaras, busca de endereço pelo CEP via ViaCEP), pesquisa por nome, documento ou telefone, histórico de visitas, mapa e link para o Google Maps, botões de ligar e WhatsApp.
- **Agendamentos**: todos os campos pedidos, tipos configuráveis, prioridade, anexos e fotos, **painel de disponibilidade da equipe** e **bloqueio de conflitos** de horário para o mesmo funcionário (no formulário e no servidor). Editar, reagendar, cancelar, duplicar e excluir (somente o administrador, e nunca uma visita iniciada ou concluída).
- **Calendário** diário, semanal e mensal, com cores por situação (azul agendada, amarelo em andamento, verde concluída, vermelho cancelada, laranja atrasada). As cores podem ser trocadas nas configurações. Clique na visita para ver os detalhes; clique num horário vazio para agendar.
- **Execução**: 8 status (Agendada, Confirmada, Em deslocamento, Em andamento, Concluída, Não realizada, Reagendada, Cancelada). O início registra data, hora, funcionário e **GPS** (com autorização). A finalização registra hora, relatório, observações, resultado, necessidade de retorno, fotos e documentos.
- **Área do funcionário** (`/minha-agenda`): agenda de hoje, próximas visitas e botões grandes para **Iniciar visita**, **Finalizar visita** e **Registrar ocorrência**, além de rota no Google Maps, ligar para o cliente, confirmar presença, marcar visita como não realizada e solicitar reagendamento.
- **Notificações** no sistema para nova visita, alteração, reagendamento, cancelamento, lembrete, atraso, conclusão, não realização e pedido de reagendamento. **Lembretes automáticos** com antecedência configurável (24 h, 2 h, 1 h, 30 min, 15 min). Integração pronta com **e-mail (SMTP)** e **WhatsApp Cloud API**, ativada por variáveis de ambiente.
- **Relatórios** com filtros por período, cliente, funcionário, tipo, status e cidade: realizadas, pendentes, canceladas, não realizadas, produtividade por funcionário, histórico por cliente, visitas por período e taxa de conclusão. Exportação em **PDF** e **Excel**.
- **Usuários e permissões**: Administrador, Gerente e Funcionário (detalhes abaixo).
- **Histórico e auditoria**: cada visita tem uma linha do tempo permanente (quem criou, alterou, reagendou, cancelou, iniciou ou finalizou, com o que mudou), e há um log de auditoria geral com logins, cadastros, configurações, anexos e exportações, incluindo o IP de origem.
- **Configurações**: nome, logotipo, contatos, horário de funcionamento, dias de atendimento, duração padrão, tipos de visita, cores dos status, antecedência dos lembretes, canais de notificação e exportação de backup.
- **Uso em campo sem sinal**: a agenda do dia e as visitas já abertas continuam acessíveis sem internet. Iniciar, finalizar (com fotos), confirmar, "a caminho", não realizada e ocorrências ficam guardados no celular e são enviados sozinhos quando o sinal volta, **com o horário real** em que aconteceram (até 72 h). O histórico indica "(sem conexão)". Se o servidor recusar alguma ação (ex.: o gestor cancelou a visita nesse meio tempo), o funcionário vê o aviso.
- **Notificações push no celular**: com o app instalado, o funcionário ativa em Notificações (ou no cartão da Minha agenda) e recebe avisos de novas visitas, alterações e lembretes mesmo com o app fechado.
- **Recuperação de senha**: "Esqueci minha senha" no login envia um link por e-mail (válido por 1 h). Sem e-mail configurado, o administrador gera o link em Usuários (ícone de chave, válido por 24 h) e envia pelo WhatsApp.
- **Localização do cliente**: botões "Localizar endereço no mapa" (OpenStreetMap) e "Usar minha localização atual" (GPS) preenchem latitude e longitude no cadastro.
- **Fuso horário por empresa**: definido em Configurações (o cadastro de empresa já usa o fuso do navegador). Lembretes, e-mails e WhatsApp mostram o horário no fuso da empresa.
- **Multiempresa**: todos os dados são separados por empresa (`companyId`). Novas empresas podem se cadastrar em `/cadastro` (desative com `ALLOW_SIGNUP=false`).

### Permissões

| Ação | Administrador | Gerente | Funcionário |
|---|:-:|:-:|:-:|
| Painel, relatórios, funcionários | ✔ | ✔ | — |
| Clientes (cadastrar/editar/excluir) | ✔ | ✔ | só consulta clientes das próprias visitas |
| Agendar, editar, reagendar, cancelar, duplicar | ✔ | ✔ | — |
| Ver visitas | todas | todas | **somente as suas** |
| Confirmar, iniciar, finalizar, anexar, ocorrência | ✔ | ✔ | nas suas visitas |
| Solicitar reagendamento | — | — | ✔ |
| Excluir agendamento (não iniciado) | ✔ | — | — |
| Usuários, configurações, auditoria, backup | ✔ | — | — |

As permissões são verificadas **no servidor** em cada rota da API, e o middleware também bloqueia as páginas. Visitas concluídas não podem ser editadas nem excluídas, e os anexos delas só podem ser removidos pelo administrador.

## Banco de dados

Tabelas (veja `prisma/schema.prisma`): `Company` (empresa + configurações), `User` (usuários), `Employee` (funcionários), `Client` (clientes), `Appointment` (agendamentos), `Visit` (execução das visitas), `VisitHistory` (histórico), `Attachment` (anexos, guardados no próprio banco), `Notification` (notificações), `ReminderLog` (controle de lembretes enviados) e `AuditLog` (auditoria).

## Instalação local (desenvolvimento)

Requisitos: Node.js 20+ e PostgreSQL 14+.

```bash
cp .env.example .env
```

Edite o `.env` (principalmente `DATABASE_URL` e `AUTH_SECRET`; para gerar um segredo: `openssl rand -base64 48`).

```bash
npm install
```

```bash
npx prisma migrate deploy
```

```bash
npm run db:seed
```

```bash
npm run dev
```

Acesse http://localhost:3000. Usuários de demonstração criados pelo `db:seed` (**troque as senhas** antes de usar com dados reais):

| Perfil | E-mail | Senha |
|---|---|---|
| Administrador | admin@empresa.com | Admin@123 |
| Gerente | gerente@empresa.com | Gerente@123 |
| Funcionário | carlos@empresa.com | Func@1234 |
| Funcionária | ana@empresa.com | Func@1234 |

## Implantação em servidor

### Opção 1: Docker Compose (recomendada)

Sobe a aplicação, o PostgreSQL e um serviço de backup diário.

```bash
cp .env.example .env
```

No `.env`, defina `AUTH_SECRET`, `POSTGRES_PASSWORD`, `APP_URL` (ex.: `https://visitas.suaempresa.com.br`) e `ALLOW_SIGNUP`.

```bash
docker compose up -d --build
```

As migrações são aplicadas automaticamente ao iniciar. Dados de demonstração (opcional):

```bash
docker compose --profile seed run --rm seed
```

Coloque um proxy reverso com HTTPS na frente (Nginx, Caddy ou Traefik). O HTTPS é **necessário** para o GPS e a câmera funcionarem no celular e para instalar o app.

### Opção 2: Node.js direto no servidor

```bash
npm ci
```

```bash
npm run build
```

```bash
npx prisma migrate deploy
```

```bash
npm start
```

Use um gerenciador de processos (PM2 ou systemd) para manter o serviço ativo.

## Backup

- **Automático (Docker)**: o serviço `backup` executa `scripts/backup.sh` uma vez por dia, grava em `./backups` e mantém `KEEP_DAYS` dias (padrão 30).
- **Manual / cron**: `./scripts/backup.sh /caminho/destino` (usa o `DATABASE_URL` do `.env`). Para restaurar: `./scripts/restore.sh arquivo.dump`.
- **Cópia fora do servidor** (recomendado; se o servidor for perdido, o backup continua salvo):
  - **Google Drive, Dropbox, OneDrive, S3, Backblaze etc.**: configure o [rclone](https://rclone.org) (`rclone config`), copie o `rclone.conf` para `./rclone/rclone.conf` e defina `RCLONE_REMOTE="nome-do-remoto:pasta"` no `.env`. Os arquivos no destino são mantidos por `REMOTE_KEEP_DAYS` dias (padrão 90).
  - **Amazon S3 (AWS CLI)**: defina `BACKUP_S3_URI="s3://bucket/pasta"`, `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY`.
  - **Criptografia**: defina `BACKUP_PASSPHRASE` para gerar `.dump.enc` (AES-256). Guarde essa senha em local seguro: sem ela o backup não pode ser restaurado. O `restore.sh` descriptografa automaticamente quando `BACKUP_PASSPHRASE` está definida.
  - Se o envio falhar, o script termina com erro (o arquivo local é mantido), para que o cron ou o monitoramento avise.
- **Pela interface**: Configurações → Exportar dados (JSON com todos os dados da empresa).

## Lembretes e notificações externas

O servidor verifica lembretes e atrasos a cada `REMINDER_INTERVAL_SECONDS` (padrão: 60 s). Em ambientes sem processo contínuo (serverless), desative com `0` e chame `GET /api/cron/lembretes` com o cabeçalho `Authorization: Bearer <CRON_SECRET>` a cada minuto.

- **E-mail**: preencha `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `SMTP_FROM`, e ative "Enviar por e-mail" em Configurações.
- **WhatsApp**: preencha `WHATSAPP_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` (Meta WhatsApp Cloud API) e ative em Configurações. As mensagens vão para o telefone cadastrado do funcionário. Para mensagens fora da janela de 24 h, a Meta exige **modelos aprovados**: crie no WhatsApp Manager um modelo com 3 variáveis no corpo (`{{1}}` título, `{{2}}` detalhes da visita, `{{3}}` link), por exemplo "*{{1}}*\n{{2}}\nDetalhes: {{3}}", e informe o nome em `WHATSAPP_TEMPLATE` (idioma em `WHATSAPP_TEMPLATE_LANG`, padrão `pt_BR`). Sem modelo, é enviada mensagem de texto comum.
- **Push no celular**: gere as chaves com `npx web-push generate-vapid-keys` e preencha `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` (`mailto:` de contato). Exige HTTPS. No iPhone (iOS 16.4+), o app precisa ser adicionado à tela de início antes de ativar.

## Segurança

- Senhas com bcrypt; regra mínima de 8 caracteres com letras e números.
- Sessão em cookie `httpOnly` + `SameSite=Lax` (e `Secure` em HTTPS), com expiração de 12 h. Trocar a senha, mudar o perfil ou desativar um usuário encerra as outras sessões dele.
- Limite de tentativas de login por e-mail e por IP.
- Todas as consultas são filtradas pela empresa do usuário logado; funcionários só acessam as próprias visitas.
- Validação de todos os formulários no servidor (Zod), incluindo CPF/CNPJ, e-mail, CEP e telefones.
- Uploads limitados a 10 MB, com tipos permitidos (imagens, PDF, Office, texto); as fotos são reduzidas no navegador antes do envio.
- Cabeçalhos de segurança (`X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`).

## Testes

Com o servidor rodando (`npm start` ou `npm run dev`) e o banco com o seed:

```bash
npm run test:api
```

```bash
npm run test:ui
```

`test:api` cobre 130 verificações (autenticação, validação, conflitos, permissões, fluxo completo de execução, reagendamento, lembretes, relatórios, usuários, sessões, separação por empresa, recuperação de senha, fuso horário, push, ações enviadas sem sinal, localização, auditoria e backup). `test:ui` usa o Playwright no desktop e no celular (incluindo o uso sem sinal e a sincronização) e salva capturas em `tests/screens/`.

## Estrutura

```
prisma/              schema, migrações e seed
src/app/(app)/       páginas autenticadas (painel, agenda, visitas, clientes, ...)
src/app/api/         API (rotas REST)
src/components/      componentes de interface
src/lib/             regras de negócio, autenticação, validação, notificações
src/middleware.ts    proteção de rotas por perfil
public/              PWA (manifesto, service worker, ícones)
scripts/             backup e restauração
tests/               testes automatizados
```
