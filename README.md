# Aprova Posts

SaaS para social medias enviarem posts de Instagram para os clientes aprovarem por um link mágico.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 + Supabase (Auth, Postgres e Storage).

## Como rodar

Requisitos: Node.js 22+ e um projeto no [Supabase](https://supabase.com).

```bash
npm install
cp .env.example .env.local   # preencha com os dados do seu projeto
npm run dev                  # http://localhost:3000
```

### Banco de dados

As migrations ficam em `supabase/migrations/`. Para aplicar no seu projeto com o Supabase CLI:

```bash
npx supabase init            # só na primeira vez (cria supabase/config.toml)
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push
npm run db:types             # regenera src/types/database.ts
```

### Autenticação (Supabase → Authentication)

- **URL Configuration**: em *Site URL* use o valor de `NEXT_PUBLIC_SITE_URL` e adicione
  `http://localhost:3000/auth/confirm` (e o equivalente em produção) em *Redirect URLs*.
- **Confirmação de e-mail** (recomendado): em *Email Templates → Confirm signup*, troque o link por
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&proximo=/painel`.
  Assim a confirmação funciona mesmo se o e-mail for aberto em outro aparelho.
  O link padrão do Supabase também funciona, desde que aberto no mesmo navegador do cadastro.

## Scripts

| Comando             | O que faz                                          |
| ------------------- | -------------------------------------------------- |
| `npm run dev`       | Servidor de desenvolvimento                        |
| `npm run build`     | Build de produção                                  |
| `npm test`          | Todos os testes (unitários + RLS do banco)         |
| `npm run lint`      | ESLint                                             |
| `npm run typecheck` | Checagem de tipos                                  |
| `npm run db:types`  | Gera os tipos do banco a partir do projeto linkado |

Os testes do banco rodam as migrations de verdade num Postgres em memória
([PGlite](https://pglite.dev)), com um stub mínimo do Supabase (`tests/db/supabase-stub.sql`).
Não precisam de Docker nem de conexão com o Supabase.

## Estrutura

```
src/
  app/
    (auth)/entrar, (auth)/cadastro   telas de login e cadastro + server actions
    auth/confirm                     destino do link de confirmação de e-mail
    painel/                          área logada: clientes, posts, link e status
    a/[token]/                       página do cliente (sem login, pelo link mágico)
  lib/
    auth/                            validação, rotas, serviço de login/cadastro
    aprovacao/                       página do link e registro das decisões
    painel/                          cadastro de clientes/posts, geração de link
    links/token.ts                   geração e hash dos tokens
    supabase/                        clientes do Supabase (servidor, navegador, admin e proxy)
    env.ts, env-servidor.ts          validação das variáveis de ambiente
  proxy.ts                           renova a sessão e protege /painel
  types/database.ts                  tipos do banco
supabase/migrations/                 esquema, RLS e storage
tests/db/                            testes de RLS e das funções do banco
```

## Modelo de dados

| Tabela            | Para quê                                                                 |
| ----------------- | ------------------------------------------------------------------------ |
| `profiles`        | Um por social media (criado automaticamente no cadastro)                 |
| `clients`         | Clientes do social media                                                 |
| `posts`           | Posts de um cliente (legenda, status, data prevista, capa opcional)      |
| `post_slides`     | Mídias do post (1 ou até 20 num carrossel), no bucket privado `post-media` |
| `approval_links`  | Links mágicos: só o hash SHA-256 do token, com expiração e revogação     |
| `approval_events` | Histórico imutável de aprovações e pedidos de ajuste, com data e hora    |

Todas as tabelas têm RLS: cada social media só enxerga e altera os próprios dados.
O papel `anon` não tem acesso a nenhuma tabela nem função.

## Fluxo de aprovação

1. No painel, o social media cadastra o cliente, cria os posts (as mídias sobem direto do
   navegador para a pasta dele no bucket) e clica em **Gerar link**.
2. O app gera um token aleatório de 256 bits, grava só o hash SHA-256 e mostra a URL
   `/a/<token>` uma única vez. O link vale 30 dias; gerar outro revoga o anterior, e há o
   botão **Revogar link**.
3. O cliente abre o link (sem login). O servidor calcula o hash e chama
   `get_approval_page` com a chave secreta; a função valida o link a cada acesso e devolve
   só os posts daquele cliente. As mídias são exibidas por URLs assinadas válidas por 1 hora.
4. Cada **Aprovar** / **Pedir ajuste** chama `register_approval`, que valida o link de novo,
   grava em `approval_events` (com data e hora) e atualiza o status do post.
5. O painel mostra o status de cada post, o último comentário (ou áudio) e o histórico.

**Áudio:** no "Pedir ajuste", o cliente pode escrever (até 10.000 caracteres), gravar um áudio de até 3 minutos, ou os
dois. O servidor valida o link (`get_audio_upload_folder`), grava o arquivo na pasta do post no
bucket e só então registra o evento; se o registro falhar, o áudio é apagado.

**Editar e reenviar:** no painel, "Ajustar e reenviar" (ou "Editar") troca a legenda, a data e,
se quiser, as mídias. O post ganha uma nova versão e volta para "Aguardando aprovação"; o cliente
vê o aviso "Post ajustado" com o que tinha pedido. Cada resposta guarda a versão avaliada.

**Avisos:** em **Novidades** (no topo do painel) aparecem as últimas respostas dos clientes, com
um contador do que chegou desde a última visita. Se `RESEND_API_KEY` estiver configurada, o
social media também recebe um e-mail em todo pedido de ajuste e quando o cliente aprova o último
post pendente (aprovações intermediárias não geram e-mail, para não lotar a caixa de entrada).

**Capa:** ao criar ou editar um post há um campo separado, **Capa (opcional)**, para uma imagem
que aparece na **Grade do perfil** do cliente (e nas miniaturas do painel e do calendário). Sem
capa, a grade usa a primeira foto ou vídeo. Trocar ou tirar a capa conta como edição: o post
ganha nova versão e volta para aprovação. A grade segue a data de postagem (o último a ser
publicado aparece primeiro, como no perfil); posts sem data ficam no final.

**Vídeos leves:** antes do envio, o navegador do social media converte os vídeos pesados (4K,
60 fps, HEVC/.mov, taxa de bits alta) para MP4 H.264 de até 1080p, 30 fps e ~6 Mbps, com o índice no
começo do arquivo. Assim eles tocam sem travar no celular do cliente. Usa WebCodecs (biblioteca
`mediabunny`, carregada só quando há vídeo); se o navegador não conseguir converter, envia o original.

**Calendário:** em **Calendário** o social media vê os posts de todos os clientes no mês (cada
cliente com uma cor), abre a agenda de um dia, cria um post já com a data, muda a data/horário de
um post (sem pedir nova aprovação) e vê os posts ainda sem data. Dá para filtrar por cliente.
O app organiza e planeja; a publicação no Instagram continua sendo feita por você.

**Editar cliente:** na página do cliente, **Editar cliente** troca o nome, o @ e a foto de
perfil (ou tira a foto). A foto antiga é apagada do armazenamento.

**Excluir:** clientes e posts podem ser excluídos no painel. Para excluir um cliente é preciso
digitar o nome dele; os posts, mídias, links e histórico vão junto.

**Confirmação de e-mail:** se o link de confirmação falhar ou o e-mail não chegar, a tela de
entrar oferece **Reenviar e-mail de confirmação** (a resposta é a mesma exista ou não a conta).

A página do link envia `Referrer-Policy: no-referrer` (o token não vaza para outros sites),
`X-Robots-Tag: noindex` e `Cache-Control: private, no-store`.

## Mídias no Cloudflare R2

Fotos, vídeos e áudios podem ficar no [Cloudflare R2](https://developers.cloudflare.com/r2/)
(grátis até 10 GB, sem cobrança por download). O banco e o login continuam no Supabase.

| Onde ficam as mídias | Limite por arquivo |
| -------------------- | ------------------ |
| Supabase Storage (padrão, sem variáveis R2_*) | 50 MB (plano gratuito) |
| Cloudflare R2 (com as quatro variáveis R2_*) | 500 MB |

Como funciona: o servidor confere quem está logado, escolhe o caminho dentro da pasta do
usuário e gera um link de envio assinado (válido por 30 min) que amarra o **tipo** e o
**tamanho** do arquivo; o navegador envia direto para o R2 com barra de progresso. As mídias
são exibidas por links de leitura assinados, válidos por 1 hora.

### Configurar

1. **Bucket:** no painel da Cloudflare, **R2 → Create bucket** (ex.: `aprova-posts`). Deixe privado.
2. **CORS do bucket:** em **Settings → CORS policy**, cole (troque pelo seu domínio):
   ```json
   [
     {
       "AllowedOrigins": ["https://aprova-posts-u8lh.vercel.app", "http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
3. **Chave de acesso:** **R2 → Manage API tokens → Create API token**, permissão
   **Object Read & Write**, só para esse bucket. Guarde o *Access Key ID* e o *Secret Access Key*.
4. **Variáveis:** preencha `R2_ACCOUNT_ID` (aparece na página do R2), `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` e `R2_BUCKET` no `.env.local` e na Vercel (marcadas como Sensitive),
   e faça um novo deploy.
5. **Copiar as mídias que já existem** (o Supabase não é apagado):
   ```
   node --env-file=.env.local scripts/migrar-midias-para-r2.mjs
   ```
   Pode rodar de novo: o que já foi copiado é pulado.
