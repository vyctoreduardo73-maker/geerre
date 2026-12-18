// Configuração do adaptador OpenNext para publicar na Cloudflare (Workers).
// O sistema é todo dinâmico (dados por usuário), então não usa cache incremental.
import { defineCloudflareConfig } from '@opennextjs/cloudflare';

export default defineCloudflareConfig({});
