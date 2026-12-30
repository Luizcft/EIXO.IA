# Eixo.IA — Todos os modelos de IA em um só lugar

Reconstrução funcional do app **Eixo.IA** (base: `myaiverse-command-center.lovable.app`): converse com modelos de **qualquer fornecedor** (OpenAI, Anthropic, Google, DeepSeek, OpenRouter, OpenCode, Groq, Mistral, xAI, Together, Ollama, LM Studio, vLLM, etc.), crie agentes, gere **imagens e vídeos**, organize projetos, recarregue créditos por Pix e gerencie tudo em um painel administrativo completo.

- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + TanStack Query + Radix + Recharts
- **Backend:** Express 5 + `node:sqlite` (sem banco externo) + streaming SSE compatível com Vercel AI UI message stream
- **Autenticação:** e-mail + senha (scrypt) com token HMAC Bearer; login com Google opcional (OAuth)
- **100% local:** sem Supabase/Lovable Cloud; dados em `data/eixoia.db` e uploads em `data/uploads`

---

## Requisitos

- **Node.js 22.13+** (recomendado 24 LTS ou superior; o projeto usa `node:sqlite` sem dependências nativas)
- npm 10+

## Rodando localmente

```bash
npm install
cp .env.example .env    # opcional: o app funciona sem .env, usando os padrões
npm run dev             # API em http://localhost:8787 + Vite em http://localhost:5173
```

Abra **http://localhost:5173/auth**.

Para rodar como em produção (um único servidor servindo API + frontend compilado):

```bash
npm run build
npm start               # http://localhost:8787
```

## Acesso

| | |
|---|---|
| Página de login | `/auth` (ou **http://localhost:5173/auth** em dev) |
| Administrador padrão | `admin@eixo.ia` / `eixoia-admin` |
| Cadastro | botão **Cadastre-se** na tela de login (novos usuários ganham `SIGNUP_BONUS_CREDITS`, padrão 1.000 créditos) |
| Painel admin | `/admin` (visível no rail lateral apenas para administradores) |

> ⚠️ Em produção, troque `ADMIN_PASSWORD` (e `AUTH_SECRET`) no `.env`. A conta admin inicial só é criada no primeiro start, se ainda não existir.

---

## Adicionar qualquer LLM de qualquer fornecedor

O app não é limitado a OpenAI, Anthropic e Google. **Qualquer API compatível com OpenAI, Anthropic ou Google Gemini** pode ser cadastrada como provedor, com URL base, chave e modelos próprios.

### Pela interface (recomendado)

1. Entre como administrador e abra **Admin → Modelos e preços → Provedores**.
2. Clique em **Adicionar provedor** (ou use um atalho: Groq, Mistral, xAI, Together AI, Fireworks AI, Perplexity, Cerebras, Ollama, LM Studio, vLLM). OpenRouter e OpenCode já vêm como provedores nativos — basta informar a chave.
3. Preencha:
   - **Nome** exibido (ex.: `Groq`, `Ollama Local`, `Meu gateway`)
   - **Identificador** (opcional; vira o prefixo dos modelos, ex.: `groq` → `groq/llama-3.3-70b-versatile`)
   - **Estilo de API**: `OpenAI compatível` (padrão, usado por Groq, Mistral, OpenRouter, OpenCode, DeepSeek, Ollama, LM Studio, vLLM, Together…), `Anthropic` ou `Google Gemini`
   - **Endereço da API (URL base)** — ex.: `https://api.groq.com/openai/v1`, `https://openrouter.ai/api/v1`, `https://opencode.ai/inference/openai/v1`, `http://localhost:11434/v1`
   - **Chave da API** (opcional para servidores locais sem chave)
4. Clique em **Testar conexão** — o app valida a chave de verdade (no OpenRouter consulta `/key` antes de listar) e mostra quantos modelos de **chat, imagem e vídeo** o provedor tem.
5. Clique em **Buscar modelos** e adicione um a um (**Adicionar**) ou use **Adicionar todos** (até 60). Cada modelo já entra com o **tipo principal** identificado automaticamente (veja abaixo) e aparece com uma etiqueta `Chat`, `Imagem` ou `Vídeo`.
   - Também é possível cadastrar manualmente em **Adicionar modelo**: escolha o fornecedor, digite o código do modelo (com sugestões do `datalist`), nome exibido, **tipo principal** (detectado automaticamente, ajustável), créditos e descrição.
6. Em **Modelos cadastrados**, use **Testar** para conferir a resposta dos modelos de chat e ajuste nome, descrição, tipo principal, créditos, ordem ou status. Modelos de imagem e vídeo são testados nas abas **Imagens** e **Vídeos**.
7. Selecione o modelo no seletor do topo do app e converse normalmente.

### Tipo principal do modelo: chat, imagem ou vídeo

Cada modelo cadastrado tem um **tipo principal** (`kind`: `chat`, `image` ou `video`) que define onde ele aparece e como é cobrado:

| Tipo | Onde aparece | Como é cobrado |
|---|---|---|
| **Chat** | Seletor do chat, agentes e Eixo Nitro | Créditos por mensagem (definidos no modelo) |
| **Imagem** | Aba **Imagens** (`/images`) | Tabela **Preço das imagens** |
| **Vídeo** | Aba **Vídeos** (`/videos`) | Tabela **Preço dos vídeos** (créditos por segundo × duração) |

A identificação é automática, nesta ordem:

1. **Metadados do provedor** — o campo `type` (OpenCode: `chat`, `image`, `video`, …) e as modalidades de saída (`output_modalities` no OpenRouter, `modalities.output` no OpenCode). Tipos não generativos (embedding, transcrição, áudio etc.) são ignorados na listagem.
2. **Nome/código do modelo** — palavras-chave como `veo`, `sora`, `kling`, `seedance`, `video` → vídeo; `dall-e`, `gpt-image`, `imagen`, `flux`, `seedream`, `banana` → imagem.
3. **Padrão** — chat.

O tipo pode ser ajustado manualmente a qualquer momento no seletor **Tipo** de cada modelo em Admin. O backend também bloqueia modelos que não são de chat no `/api/chat` (e o Eixo Nitro só escolhe modelos de chat).

### Exemplo: Groq

| Campo | Valor |
|---|---|
| Nome | Groq |
| Identificador | `groq` |
| Estilo de API | OpenAI compatível |
| URL base | `https://api.groq.com/openai/v1` |
| Chave | sua chave `gsk_…` de console.groq.com |

### Exemplo: Ollama (local, sem chave)

| Campo | Valor |
|---|---|
| Nome | Ollama (local) |
| Identificador | `ollama` |
| Estilo de API | OpenAI compatível |
| URL base | `http://localhost:11434/v1` |
| Chave | deixe em branco |

Depois clique em **Buscar modelos** e adicione, por exemplo, `llama3.2`, `qwen2.5-coder`, `mistral`…

### Pelo `.env` (opcional)

Provedores personalizados também podem ser pré-configurados por variáveis de ambiente. Para um provedor `meuprovedor`:

```env
MEUPROVEDOR_BASE_URL=https://api.exemplo.com/v1
MEUPROVEDOR_API_KEY=...
MEUPROVEDOR_API_STYLE=openai   # openai | anthropic | google
```

### Como funciona por baixo

- Tabela `providers` (SQLite) guarda provedores nativos e personalizados: `id`, `name`, `api_style`, `base_url`, `api_key`, `enabled`.
- Chaves definidas pelo admin ficam no banco e têm prioridade; na ausência delas, o app usa `.env`.
- **OpenRouter** é um provedor nativo (`https://openrouter.ai/api/v1`). Quando ele tem chave, também serve de alternativa para OpenAI, Anthropic, Google e DeepSeek sem chave própria — os códigos de modelo são resolvidos para o catálogo do OpenRouter (aliases como `anthropic/claude-3.5-sonnet` → versão atual disponível, remoção de `:free/:batch/:tee` etc.). OpenCode e OpenRouter **não** usam esse fallback (cada um exige a própria chave).
- **OpenCode** é um provedor nativo (`https://opencode.ai/inference/openai/v1`, chave via `OPENCODE_API_KEY`/`OPENCODE_ZEN_API_KEY` ou Admin).
- `GET /api/admin/providers/:id/models` descobre os modelos do provedor e devolve `{ id, name?, kind }[]`:
  - estilo **openai** → `GET {base_url}/models` (enriquecido com `type`/`modalities.output` no OpenCode e `architecture.output_modalities` no OpenRouter)
  - estilo **google** → `GET {base_url}/models`
  - estilo **anthropic** → `GET {base_url}/v1/models`
- `POST /api/admin/providers/:id/test` valida a conexão de verdade: confere a chave no OpenRouter (`GET {base_url}/key`), lista os modelos e informa quantos são de chat, imagem e vídeo. (Para conferir se um modelo de chat responde, use `POST /api/admin/models/test` ou o botão **Testar** em cada modelo.)
- Erros comuns dos provedores são traduzidos em mensagens claras: chave recusada (401/403 — sem confundir com bloqueio de moderação em 403), créditos esgotados no provedor (402), limite de uso (429), modelo não encontrado (404) e respostas JSON de erro mesmo com HTTP 200.
- Modelos usam o formato de id `<provedor>/<codigo>`, têm um `kind` (`chat` | `image` | `video`) e aparecem imediatamente em `/api/models` (`?kind=chat|image|video` filtra por tipo) para todos os usuários.
- O streaming de chat (`/api/chat`) fala o protocolo nativo de cada estilo (OpenAI `chat/completions` — também usado por OpenRouter e OpenCode —, Anthropic `messages`, Gemini `streamGenerateContent`), só aceita modelos `kind=chat` e contabiliza tokens/créditos no consumo.
- **Imagens:** `POST /api/generate-image` (multipart) com OpenAI, Google ou OpenRouter (`/api/v1/images`), galeria em `/api/images`.
- **Vídeos:** `POST /api/generate-video` cria o pedido e devolve `202` na hora; a geração roda em segundo plano com acompanhamento de status e download do arquivo. O frontend consulta `GET /api/videos` a cada 3 s enquanto houver vídeo em geração. Os créditos são cobrados no aceite e **devolvidos automaticamente** se a geração falhar (inclusive se o servidor reiniciar no meio). Modelos nativos de vídeo (OpenRouter e OpenCode) usam a API assíncrona `POST {base}/videos` → polling de `polling_url` → download de `unsigned_urls[0]`.

### OpenRouter e OpenCode

| | OpenRouter | OpenCode |
|---|---|---|
| URL base (chat) | `https://openrouter.ai/api/v1` | `https://opencode.ai/inference/openai/v1` |
| Estilo de API | OpenAI compatível | OpenAI compatível |
| Chave (`.env` ou Admin) | `OPENROUTER_API_KEY` | `OPENCODE_API_KEY` / `OPENCODE_ZEN_API_KEY` |
| Modelos | centenas de chat + imagem + vídeo | catálogo próprio com `type` explícito |
| Imagens | `POST {base}/images` e `/images/generations` | via OpenAI compatível quando aplicável |
| Vídeos | `POST {base}/videos` (API de vídeos do OpenRouter) | `POST https://opencode.ai/inference/openrouter/api/v1/videos` (derivada automaticamente de `/openai/v1`) |
| Fallback do OpenRouter | — | não (precisa de chave própria) |

---

## Funcionalidades

- **Chat** (`/`, `/chat/:threadId`): streaming em tempo real, markdown/GFM, raciocínio, anexos de texto/código, melhoria de prompt, ditado por voz (pt-BR), copiar/baixar resposta (md/html/txt), regenerar, excluir, Eixo Nitro (roteamento automático entre modelos de chat).
- **Agentes** (`/agents`): criar/editar/excluir agentes com instruções próprias e iniciar conversas a partir deles.
- **Imagens** (`/images`): geração de imagens por modelo (GPT Image, Gemini, OpenRouter), galeria, custo em créditos configurável.
- **Vídeos** (`/videos`): geração assíncrona de vídeos por modelo (OpenRouter e OpenCode), com escolha de duração, resolução e proporção, galeria com player, download, exclusão, acompanhamento em tempo real do status, aviso de conclusão/falha e custo em créditos por segundo configurável. A cobrança é feita no aceite e estornada se a geração falhar.
- **Projetos e conversas**: sidebar com busca, criação de projetos, mover/excluir conversas.
- **Meu perfil** (`/perfil`): dados da conta, saldo, extrato de créditos, recarga por Pix, faturas com download em PDF.
- **Admin** (`/admin`):
  - **Usuários**: busca, criar usuário, editar nome, promover/remover admin, excluir, ver conversas e mensagens, recarregar créditos e histórico.
  - **Consumo**: tokens de entrada/saída por dia (gráfico + tabela), pedidos à IA, créditos usados, consumo por usuário e por modelo (com marcação de Chat, Imagens ou Vídeos), períodos de 1/7/30/90 dias ou tudo.
  - **Faturas**: gerar faturas, marcar como paga (libera créditos), cancelar, PDF, filtros e quanto cada cliente deve.
  - **Chave Pix**: cadastrar chave (CPF, CNPJ, e-mail, celular, aleatória), favorecido e preço por 1.000 créditos.
  - **Modelos e preços**: preço das imagens e preço dos vídeos (créditos/segundo por modelo), provedores (qualquer LLM, incluindo OpenRouter e OpenCode), descoberta/teste de modelos com tipo principal automático (chat, imagem ou vídeo), modelos cadastrados com tipo ajustável.

## Configuração (`.env`)

Todas as variáveis estão documentadas em [`.env.example`](.env.example). Principais:

| Variável | Descrição |
|---|---|
| `PORT` | Porta do servidor (padrão `8787`) |
| `AUTH_SECRET` | Segredo para assinar sessões (se vazio, é gerado em `data/.secret`) |
| `APP_URL` | URL pública do app (usada no OAuth Google) |
| `SIGNUP_BONUS_CREDITS` | Créditos de boas-vindas (padrão `1000`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Conta administradora inicial |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`/`OPENCODE_ZEN_API_KEY` | Chaves dos provedores nativos (opcionais — também podem ser cadastradas em Admin > Provedores) |
| `*_BASE_URL` (`OPENROUTER_BASE_URL`, `OPENCODE_BASE_URL`, `OPENAI_BASE_URL`, …) | URL base alternativa para um provedor nativo (opcional) |
| `OPENAI_IMAGE_MODEL*`, `GEMINI_IMAGE_MODEL*` | IDs reais dos modelos de imagem (opcional) |
| `VIDEO_POLL_INTERVAL_MS`, `VIDEO_TIMEOUT_MS` | Intervalo de consulta de status (padrão 5000 ms) e tempo máximo de espera por vídeo (padrão 600000 ms) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Login com Google (opcional). Redirect: `<APP_URL>/api/auth/google/callback` |

Os dados gerados em tempo de execução (`data/`) e `.env` não são versionados.

## Scripts

| Script | O que faz |
|---|---|
| `npm run dev` | API (`tsx watch`, porta 8787) + Vite (porta 5173, proxy `/api`) |
| `npm run dev:api` / `npm run dev:web` | Apenas API / apenas frontend |
| `npm run build` | Typecheck + build de produção em `dist/` |
| `npm start` | Sobe o servidor Express servindo API + `dist/` na porta 8787 |
| `npm run typecheck` | `tsc --noEmit` |

## Executável (Windows)

O app pode ser empacotado como aplicativo desktop com **Electron** + **electron-builder**:

```bash
npm run build        # gera dist/ (frontend)
npx electron-builder --win   # gera dist\win-unpacked\Eixo.IA.exe (portátil) e dist\Eixo.IA Setup 1.0.0.exe (instalador)
```

O executável inicia o servidor da API (`server/index.ts` via `tsx`) e abre o frontend servido na porta 8787. Para configurar chaves/provedores, coloque um `.env` na pasta do executável (ou use as variáveis de ambiente).

## Estrutura

```
server/          API Express: db.ts (SQLite), auth.ts, providers.ts (streaming), images.ts, videos.ts (geração assíncrona), routes.ts
shared/          Tipos e catálogos compartilhados (provedores, modelos de imagem/vídeo, tipos)
src/
  components/    AppShell, Composer, primitivas de UI
  lib/           api, auth, hooks (TanStack Query), chat (SSE), invoice-pdf, utils
  pages/         AuthPage, HomePage, ChatPage, AgentsPage, ImagesPage, VideosPage, ProfilePage, AdminPage
    admin/       UsersTab, UsageTab, InvoicesTab, PixTab, ModelsTab (provedores, modelos e preços)
data/            (ignorado no git) banco SQLite, segredo, uploads (imagens e vídeos)
public/          logo/favicon
```

## Publicar no GitHub

```bash
git init -b main
git add .
git commit -m "Eixo.IA — app completo (frontend + API + admin)"
git remote add origin https://github.com/<seu-usuario>/<seu-repo>.git
git push -u origin main
```

> Não versione `.env` nem `data/`. Em produção, rode `npm run build && npm start` (ou use um serviço como Render/Railway/Fly.io) e mantenha `data/` em um volume persistente.
