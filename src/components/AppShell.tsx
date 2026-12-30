import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Check,
  ChevronDown,
  Clapperboard,
  Coins,
  Folder,
  FolderInput,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react'
import { toast } from 'sonner'
import { providerOf } from '@shared/providers'
import type { Conversation, Project } from '@shared/types'
import { api, getErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { nitroCandidates, useConversations, useModelSelection, useProfile, useProjects } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  EixoLogo,
  ProviderBadge,
} from './ui'

export type ShellSection = 'chat' | 'agents' | 'images' | 'videos' | 'profile' | 'admin'

export function AppShell({ children, section = 'chat' }: { children: ReactNode; section?: ShellSection }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState<boolean | null>(null)

  useEffect(() => {
    setSidebarOpen(null)
  }, [pathname])

  useEffect(() => {
    if (!loading && !user) navigate('/auth', { replace: true })
  }, [loading, user, navigate])

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <img src="/logo.png" alt="" className="size-10 animate-pulse" />
      </div>
    )
  }

  return (
    <div className="relative flex h-screen overflow-hidden bg-background">
      <Rail section={section} email={user.email} />
      {section === 'chat' && sidebarOpen !== false && (
        <ChatSidebar className={sidebarOpen === null ? 'max-md:hidden' : undefined} />
      )}
      {section === 'chat' && sidebarOpen && (
        <button
          type="button"
          aria-label="Fechar conversas"
          onClick={() => setSidebarOpen(null)}
          className="absolute inset-y-0 right-0 left-[72px] z-30 bg-background/70 md:hidden"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          section={section}
          onToggle={() => {
            const isMobile = window.matchMedia('(max-width: 767px)').matches
            setSidebarOpen((prev) => !(prev ?? !isMobile))
          }}
        />
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  )
}

/* ---------------------------------- Rail ---------------------------------- */

function Rail({ section, email }: { section: ShellSection; email: string }) {
  const { isAdmin, signOut } = useAuth()
  const navigate = useNavigate()
  const itemClass = (active: boolean) =>
    cn(
      'flex flex-col items-center gap-1 rounded-xl px-2 py-2 text-[11px] transition-colors',
      active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
    )
  const iconBox = (active: boolean) =>
    cn('flex size-9 items-center justify-center rounded-xl', active && 'bg-primary/15')

  return (
    <nav className="flex w-[72px] shrink-0 flex-col items-center gap-2 border-r border-border bg-rail py-4">
      <Link to="/" className="mb-4" aria-label="Eixo.IA">
        <EixoLogo className="size-9" />
      </Link>

      <Link to="/" className={itemClass(section === 'chat')}>
        <span className={iconBox(section === 'chat')}>
          <MessageSquare className="size-5" />
        </span>
        Chat
      </Link>

      <Link to="/agents" className={itemClass(section === 'agents')}>
        <span className={iconBox(section === 'agents')}>
          <Bot className="size-5" />
        </span>
        Agentes
      </Link>

      <Link to="/images" className={itemClass(section === 'images')}>
        <span className={iconBox(section === 'images')}>
          <ImageIcon className="size-5" />
        </span>
        Imagens
      </Link>

      <Link to="/videos" className={itemClass(section === 'videos')}>
        <span className={iconBox(section === 'videos')}>
          <Clapperboard className="size-5" />
        </span>
        Vídeos
      </Link>

      {isAdmin && (
        <Link to="/admin" className={itemClass(section === 'admin')}>
          <span className={iconBox(section === 'admin')}>
            <ShieldCheck className="size-5" />
          </span>
          Admin
        </Link>
      )}

      <div className="flex-1" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Menu da conta"
            className="flex size-9 items-center justify-center rounded-full bg-gradient-primary font-display text-sm font-bold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {email.slice(0, 2).toUpperCase()}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" className="w-56">
          <DropdownMenuLabel className="truncate font-normal tracking-normal normal-case text-muted-foreground">
            {email}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/perfil">
              <User />
              Meu perfil
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              void signOut().then(() => navigate('/auth', { replace: true }))
            }}
          >
            <LogOut />
            Sair
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  )
}

/* --------------------------------- Header --------------------------------- */

function Header({ section, onToggle }: { section: ShellSection; onToggle: () => void }) {
  const { model, models, setModel, isNitro } = useModelSelection()
  const { data: profile } = useProfile(true)
  const candidates = useMemo(() => (models.length ? nitroCandidates(models) : []), [models])
  const nitroCost =
    candidates.length > 0
      ? `${Math.min(...candidates.map((m) => m.cost))}–${Math.max(...candidates.map((m) => m.cost))} cr`
      : ''

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
      {section === 'chat' && model && (
        <>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Alternar barra lateral"
            className="inline-flex size-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <PanelLeft className="size-5" />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex min-w-0 items-center gap-2 rounded-xl px-2 py-2 font-display font-semibold outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {isNitro ? (
                  <img src="/logo.png" alt="" className="size-5 shrink-0" />
                ) : (
                  <ProviderBadge provider={model.provider} />
                )}
                <span className="truncate">{model.name}</span>
                <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuItem
                onSelect={() => setModel('eixo:nitro')}
                className={cn('gap-3 py-2', isNitro && 'bg-accent')}
              >
                <img src="/logo.png" alt="" className="size-5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">Eixo Nitro</div>
                  <div className="truncate text-xs text-muted-foreground">Escolhe o melhor modelo para cada pedido</div>
                </div>
                {nitroCost && <span className="text-xs text-muted-foreground">{nitroCost}</span>}
                {isNitro && <Check className="size-4 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {models.map((item) => {
                const active = !isNitro && item.id === model.id
                return (
                  <DropdownMenuItem
                    key={item.id}
                    onSelect={() => setModel(item.id)}
                    className={cn('gap-3 py-2', active && 'bg-accent')}
                  >
                    <ProviderBadge provider={item.provider} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{item.name}</div>
                      <div className="truncate text-xs text-muted-foreground">{item.description}</div>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{item.cost} cr</span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}

      {section === 'agents' && <h1 className="font-display text-sm font-semibold">Agentes</h1>}
      {section === 'images' && <h1 className="font-display text-sm font-semibold">Geração de imagens</h1>}
      {section === 'videos' && <h1 className="font-display text-sm font-semibold">Geração de vídeos</h1>}
      {section === 'profile' && <h1 className="font-display text-sm font-semibold">Meu perfil</h1>}
      {section === 'admin' && <h1 className="font-display text-sm font-semibold">Administração</h1>}

      <div className="flex-1" />

      <div
        role="status"
        aria-label="Saldo de créditos"
        className="flex shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3 py-1.5"
      >
        <Coins className="size-4 text-primary" />
        <span className="font-display text-sm font-semibold">
          {profile ? profile.credits.toLocaleString('pt-BR') : '—'}
        </span>
        <span className="text-xs text-muted-foreground max-sm:hidden">créditos</span>
      </div>
    </header>
  )
}

/* ------------------------------ Chat sidebar ------------------------------ */

function ChatSidebar({ className }: { className?: string }) {
  const navigate = useNavigate()
  const { threadId } = useParams()
  const queryClient = useQueryClient()
  const { data: conversations = [] } = useConversations(true)
  const { data: projects = [] } = useProjects(true)
  const [query, setQuery] = useState('')
  const [projectsOpen, setProjectsOpen] = useState(true)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const filtered = useMemo(
    () => conversations.filter((c) => c.title.toLowerCase().includes(query.toLowerCase())),
    [conversations, query],
  )

  const createProject = async () => {
    const name = window.prompt('Nome do projeto')
    if (!name?.trim()) return
    try {
      await api('/projects', { method: 'POST', body: { name: name.trim().slice(0, 80) } })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
    } catch {
      toast.error('Não foi possível criar o projeto.')
    }
  }

  const deleteProject = async (id: string) => {
    if (!window.confirm('Excluir este projeto? As conversas serão mantidas.')) return
    try {
      await api(`/projects/${id}`, { method: 'DELETE' })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível excluir o projeto.'))
    }
    await queryClient.invalidateQueries({ queryKey: ['projects'] })
    await queryClient.invalidateQueries({ queryKey: ['conversations'] })
  }

  const moveConversation = async (conversationId: string, projectId: string | null) => {
    try {
      await api(`/conversations/${conversationId}`, { method: 'PATCH', body: { project_id: projectId } })
      await queryClient.invalidateQueries({ queryKey: ['conversations'] })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível mover a conversa.'))
    }
  }

  const deleteConversation = async (conversationId: string) => {
    if (!window.confirm('Excluir esta conversa?')) return
    try {
      await api(`/conversations/${conversationId}`, { method: 'DELETE' })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível excluir a conversa.'))
    }
    await queryClient.invalidateQueries({ queryKey: ['conversations'] })
    if (threadId === conversationId) navigate('/')
  }

  const renderConversation = (conversation: Conversation) => {
    const provider = providerOf(conversation.model)
    const active = threadId === conversation.id
    return (
      <div
        key={conversation.id}
        className={cn('group flex items-center gap-1 rounded-lg pr-1 hover:bg-secondary', active && 'bg-secondary')}
      >
        <Link to={`/chat/${conversation.id}`} className="min-w-0 flex-1 truncate px-2.5 py-2 text-sm text-foreground/90">
          {conversation.title}
        </Link>
        {provider && <ProviderBadge provider={provider} className="size-4 text-[9px] group-hover:hidden" />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Opções"
              className="hidden rounded p-1 text-muted-foreground hover:text-foreground group-hover:block data-[state=open]:block"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <FolderInput />
                Mover para projeto
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {projects.map((project) => (
                  <DropdownMenuItem key={project.id} onSelect={() => void moveConversation(conversation.id, project.id)}>
                    {project.name}
                  </DropdownMenuItem>
                ))}
                {conversation.project_id && (
                  <DropdownMenuItem onSelect={() => void moveConversation(conversation.id, null)}>
                    Remover do projeto
                  </DropdownMenuItem>
                )}
                {projects.length === 0 && <DropdownMenuItem disabled>Nenhum projeto</DropdownMenuItem>}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => void deleteConversation(conversation.id)} className="text-destructive">
              <Trash2 />
              Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  return (
    <aside
      className={cn(
        'flex w-72 shrink-0 flex-col border-r border-border bg-panel max-md:absolute max-md:inset-y-0 max-md:left-[72px] max-md:z-40 max-md:shadow-xl',
        className,
      )}
    >
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <h2 className="font-display text-lg font-semibold">Chats</h2>
        <Link
          to="/"
          className="flex items-center gap-1.5 rounded-xl border border-input px-3 py-1.5 text-sm transition-colors hover:bg-secondary"
        >
          <MessageSquarePlus className="size-4" />
          Chat
        </Link>
      </div>

      <div className="px-4 pb-3">
        <label className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Pesquisar…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        <div className="flex items-center justify-between px-2 py-2">
          <button
            type="button"
            onClick={() => setProjectsOpen((value) => !value)}
            className="flex items-center gap-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
          >
            Projetos
            <ChevronDown className={cn('size-3 transition-transform', !projectsOpen && '-rotate-90')} />
          </button>
          <button
            type="button"
            onClick={() => void createProject()}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3.5" />
            Criar projeto
          </button>
        </div>

        {projectsOpen &&
          projects.map((project: Project) => {
            const items = filtered.filter((c) => c.project_id === project.id)
            return (
              <div key={project.id} className="mb-0.5">
                <div className="group flex items-center rounded-lg pr-1 hover:bg-secondary">
                  <button
                    type="button"
                    onClick={() => setExpanded((current) => ({ ...current, [project.id]: !current[project.id] }))}
                    className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-sm"
                  >
                    <Folder className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{project.name}</span>
                    <span className="text-xs text-muted-foreground">{items.length}</span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Opções do projeto"
                        className="hidden rounded p-1 text-muted-foreground hover:text-foreground group-hover:block data-[state=open]:block"
                      >
                        <MoreHorizontal className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => navigate(`/?project=${project.id}`)}>
                        <MessageSquarePlus />
                        Novo chat no projeto
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void deleteProject(project.id)} className="text-destructive">
                        <Trash2 />
                        Excluir projeto
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {expanded[project.id] && (
                  <div className="ml-4 border-l border-border pl-2">
                    {items.map(renderConversation)}
                    {items.length === 0 && <p className="px-2.5 py-1.5 text-xs text-muted-foreground">Sem conversas</p>}
                  </div>
                )}
              </div>
            )
          })}

        <div className="px-2 pt-4 pb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Chats
        </div>
        {filtered
          .filter((c) => !c.project_id)
          .map(renderConversation)}
        {conversations.length === 0 && <p className="px-2.5 text-sm text-muted-foreground">Nenhuma conversa ainda.</p>}
      </div>
    </aside>
  )
}
