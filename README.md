# Eixo.IA — Todos os modelos de IA em um só lugar

Reconstrução funcional do app **Eixo.IA** (base: `myaiverse-command-center.lovable.app`): converse com modelos de **qualquer fornecedor** (OpenAI, Anthropic, Google, DeepSeek, OpenRouter, Groq, Mistral, xAI, Together, Ollama, LM Studio, vLLM, etc.), crie agentes, gere imagens, organize projetos, recarregue créditos por Pix e gerencie tudo em um painel administrativo completo.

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
2. Clique em **Adicionar provedor** (ou use um atalho: Groq, Mistral, xAI, Together AI, Fireworks AI, Perplexity, Cerebras, Ollama, LM Studio, vLLM).
3. Preencha:
   - **Nome** exibido (ex.: `Groq`, `Ollama Local`, `Meu gateway`)
   - **Identificador** (opcional; vira o prefixo dos modelos, ex.: `groq` → `groq/llama-3.3-70b-versatile`)
   - **Estilo de API**: `OpenAI compatível` (padrão, usado por Groq, Mistral, DeepSeek, Ollama, LM Studio, vLLM, Together…), `Anthropic` ou `Google Gemini`
   - **Endereço da API (URL base)** — ex.: `https://api.groq.com/openai/v1`, `http://localhost:11434/v1`
   - **Chave da API** (opcional para servidores locais sem chave)
4. Clique em **Testar conexão** — o app valida a chave e lista os modelos do provedor.
5. Clique em **Buscar modelos** e adicione um a um (**Adicionar**) ou use **Adicionar todos** (até 60).
   - Também é possível cadastrar manualmente em **Adicionar modelo**: escolha o fornecedor, digite o código do modelo (com sugestões do `datalist`), nome exibido, créditos por mensagem e descrição.
6. Em **Modelos de chat**, use **Testar** para conferir a resposta do modelo e ajuste nome, descrição, créditos, ordem ou status.
7. Selecione o modelo no seletor do topo do app e converse normalmente.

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
- Chaves definidas pelo admin ficam no banco e têm prioridade; na ausência delas, o app usa `.env` e, para provedores conhecidos, o fallback via `OPENROUTER_API_KEY`.
- `GET /api/admin/providers/:id/models` descobre os modelos do provedor:
  - estilo **openai** → `GET {base_url}/models`
  - estilo **google** → `GET {base_url}/models`
  - estilo **anthropic** → `GET {base_url}/v1/models`
- `POST /api/admin/providers/:id/test` envia uma pergunta curta e confirma que a chave/URL respondem.
- Modelos personalizados usam o formato de id `<provedor>/<codigo>` e aparecem imediatamente em `/api/models` para todos os usuários.
- O streaming de chat (`/api/chat`) fala o protocolo nativo de cada estilo (OpenAI `chat/completions`, Anthropic `messages`, Gemini `streamGenerateContent`) e contabiliza tokens/créditos no consumo.

---

## Funcionalidades

- **Chat** (`/`, `/chat/:threadId`): streaming em tempo real, markdown/GFM, raciocínio, anexos de texto/código, melhoria de prompt, ditado por voz (pt-BR), copiar/baixar resposta (md/html/txt), regenerar, excluir, Eixo Nitro (roteamento automático entre modelos).
- **Agentes** (`/agents`): criar/editar/excluir agentes com instruções próprias e iniciar conversas a partir deles.
- **Imagens** (`/images`): geração de imagens por modelo (GPT Image, Gemini), galeria, custo em créditos configurável.
- **Projetos e conversas**: sidebar com busca, criação de projetos, mover/excluir conversas.
- **Meu perfil** (`/perfil`): dados da conta, saldo, extrato de créditos, recarga por Pix, faturas com download em PDF.
- **Admin** (`/admin`):
  - **Usuários**: busca, criar usuário, editar nome, promover/remover admin, excluir, ver conversas e mensagens, recarregar créditos e histórico.
  - **Consumo**: tokens de entrada/saída por dia (gráfico + tabela), pedidos à IA, créditos usados, consumo por usuário e por modelo, períodos de 1/7/30/90 dias ou tudo.
  - **Faturas**: gerar faturas, marcar como paga (libera créditos), cancelar, PDF, filtros e quanto cada cliente deve.
  - **Chave Pix**: cadastrar chave (CPF, CNPJ, e-mail, celular, aleatória), favorecido e preço por 1.000 créditos.
  - **Modelos e preços**: provedores (qualquer LLM), descoberta/teste de modelos, modelos de chat, preço das imagens.

## Configuração (`.env`)

Todas as variáveis estão documentadas em [`.env.example`](.env.example). Principais:

| Variável | Descrição |
|---|---|
| `PORT` | Porta do servidor (padrão `8787`) |
| `AUTH_SECRET` | Segredo para assinar sessões (se vazio, é gerado em `data/.secret`) |
| `APP_URL` | URL pública do app (usada no OAuth Google) |
| `SIGNUP_BONUS_CREDITS` | Créditos de boas-vindas (padrão `1000`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Conta administradora inicial |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY` | Chaves dos provedores nativos (opcionais — também podem ser cadastradas pelo Admin) |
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

## Estrutura

```
server/          API Express: db.ts (SQLite), auth.ts, providers.ts (streaming), images.ts, routes.ts
shared/          Tipos e catálogos compartilhados (provedores, Pix, tipos)
src/
  components/    AppShell, Composer, primitivas de UI
  lib/           api, auth, hooks (TanStack Query), chat (SSE), invoice-pdf, utils
  pages/         AuthPage, HomePage, ChatPage, AgentsPage, ImagesPage, ProfilePage, AdminPage
    admin/       UsersTab, UsageTab, InvoicesTab, PixTab, ModelsTab (provedores e modelos)
data/            (ignorado no git) banco SQLite, segredo, uploads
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
