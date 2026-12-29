import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Lightbulb, PenLine, Scale } from 'lucide-react'
import { toast } from 'sonner'
import { AppShell } from '@/components/AppShell'
import { Composer } from '@/components/Composer'
import { EixoLogo, EixoWordmark } from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { useModelSelection, useProfile } from '@/lib/hooks'

const SUGGESTIONS = [
  { icon: Lightbulb, text: 'Sugira nomes criativos para um novo produto' },
  { icon: Scale, text: 'Quais são os prós e contras de trabalhar remoto?' },
  { icon: PenLine, text: 'Ajude-me a melhorar este texto: ' },
]

export function HomePage() {
  return (
    <AppShell section="chat">
      <HomeContent />
    </AppShell>
  )
}

function HomeContent() {
  const [searchParams] = useSearchParams()
  const project = searchParams.get('project')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { model } = useModelSelection()
  const { data: profile } = useProfile(true)
  const firstName = profile?.display_name?.split(' ')[0]

  const startConversation = async (text: string) => {
    if (!model) throw new Error('Nenhum modelo disponível no momento.')
    const created = await api<{ id: string }>('/conversations', {
      method: 'POST',
      body: { title: text.slice(0, 60), model: model.id, project_id: project },
    })
    try {
      sessionStorage.setItem(`eixo:pending:${created.id}`, text)
    } catch {
      /* ignore */
    }
    void queryClient.invalidateQueries({ queryKey: ['conversations'] })
    navigate(`/chat/${created.id}`)
  }

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-6 py-16">
      <div className="mb-3 flex items-center justify-center gap-3">
        <EixoLogo className="size-11" />
        <EixoWordmark className="text-3xl" />
      </div>

      <h1 className="mb-10 text-center font-display text-3xl font-medium tracking-tight sm:text-4xl">
        Olá
        {firstName ? (
          <>
            , <span className="text-gradient-primary">{firstName}</span>
          </>
        ) : (
          ''
        )}
        ! Conte comigo. O que você precisa?
      </h1>

      <Composer
        onSend={startConversation}
        placeholder="Escolha o modelo no topo e comece a conversar…"
      />

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {SUGGESTIONS.map(({ icon: Icon, text }) => (
          <button
            key={text}
            type="button"
            onClick={() => {
              startConversation(text).catch((error) => toast.error(getErrorMessage(error)))
            }}
            className="flex items-center gap-2 rounded-xl border border-border bg-card/50 px-3 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            <Icon className="size-4 shrink-0 text-primary" />
            <span className="truncate">{text}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
