import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { createAssistant, updateAssistant } from '@/api/mutations'
import { queryKeys, useAssistants, useModels } from '@/api/queries'
import type { Assistant } from '@/api/types'
import { Field, FormError, Select, TextArea } from '@/components/Field'
import { Button, buttonVariants } from '@/components/ui/button'
import { useUnsavedGuard } from '@/components/useUnsavedGuard'
import { errorMessage } from '@/lib/errorMessage'
import { assistantSchema, TOOL_NAMES, type AssistantForm } from '@/lib/schemas'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast'
import { toolName } from '../chat/tools'
import { PageHeader } from '../layout/PageHeader'

const TOOL_HELP: Record<(typeof TOOL_NAMES)[number], string> = {
  calculator: 'Calculate exactly, instead of guessing.',
  current_time: 'Tell the date and time.',
  model_info: 'Say which model is answering.',
  web_search: 'Search the web.',
  read_page: 'Open a web page and read it.',
  document_search: 'Look things up in your files.',
  save_note: 'Save a note. It always asks you first.',
}

function formValues(source: Assistant | undefined, copy: boolean): AssistantForm {
  return {
    name: source ? (copy ? `${source.name} copy`.slice(0, 60) : source.name) : '',
    description: source?.description ?? '',
    instructions: source?.instructions ?? '',
    defaultModelId: source?.defaultModelId ?? '',
    allowedTools: source?.allowedTools ?? [],
  }
}

function Editor({ editing, copyOf }: { editing?: Assistant; copyOf?: Assistant }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const models = useModels()
  const form = useForm<AssistantForm>({ resolver: zodResolver(assistantSchema), defaultValues: formValues(editing ?? copyOf, !editing) })
  const { errors, isDirty, isSubmitting } = form.formState
  const guard = useUnsavedGuard(isDirty)

  const save = form.handleSubmit(async ({ defaultModelId, ...values }) => {
    const body = { ...values, defaultModelId: defaultModelId || null }
    try {
      await (editing ? updateAssistant(editing.id, body) : createAssistant(body))
    } catch (e) {
      form.setError('root', { message: errorMessage(e) })
      return
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.assistants })
    toast(editing ? 'Assistant saved' : 'Assistant created')
    guard.allow()
    await navigate('/assistants')
  })

  return (
    <form onSubmit={(e) => void save(e)} noValidate aria-label={editing ? 'Edit assistant' : 'New assistant'} className="flex flex-col gap-5">
      <Field label="Name" autoFocus error={errors.name?.message} {...form.register('name')} />
      <Field label="Description (optional)" hint="Shown when you choose an assistant." error={errors.description?.message} {...form.register('description')} />
      <TextArea
        label="Instructions"
        rows={8}
        hint="How it should behave. Your custom instructions still apply."
        placeholder="Review the Java code I paste. List bugs first, then design issues…"
        error={errors.instructions?.message}
        {...form.register('instructions')}
      />
      {/* Keyed, because a native select can only show its value once the options exist. */}
      <Select key={models.data ? 'ready' : 'loading'} label="Model" error={errors.defaultModelId?.message} {...form.register('defaultModelId')}>
        <option value="">My default model</option>
        {models.data?.map((m) => (
          <option key={m.id} value={m.id}>
            {m.displayName}
            {m.available ? '' : ' (not installed)'}
          </option>
        ))}
      </Select>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1.5 text-[13px] font-medium">Tools it may use</legend>
        {TOOL_NAMES.map((tool) => (
          <label key={tool} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" value={tool} className="size-[18px] accent-primary" {...form.register('allowedTools')} />
            <span>
              {toolName(tool)} <span className="text-muted-foreground">· {TOOL_HELP[tool]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <FormError message={errors.root?.message} />
      <div className="flex gap-2">
        <Button type="submit" className="h-11" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : editing ? 'Save changes' : 'Create assistant'}
        </Button>
        <Link to="/assistants" className={cn(buttonVariants({ variant: 'outline' }), 'h-11')}>
          Cancel
        </Link>
      </div>
      {guard.dialog}
    </form>
  )
}

/** /assistants/new, /assistants/new?from=<id> to start from a copy, and /assistants/<id>. */
export function AssistantEditorPage() {
  const { assistantId } = useParams()
  const [params] = useSearchParams()
  const assistants = useAssistants()
  const sourceId = assistantId ?? params.get('from')
  const source = assistants.data?.find((a) => a.id === sourceId)
  const missing = assistantId && assistants.data && (!source || source.builtIn)
  return (
    <>
      <PageHeader>
        <Link to="/assistants" aria-label="Back to assistants" className="flex size-11 items-center justify-center rounded-[10px] hover:bg-muted">
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <h1 className="flex-1 truncate font-display text-base font-semibold md:text-lg">{assistantId ? (source?.name ?? 'Assistant') : 'New assistant'}</h1>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[640px] px-4 py-6 pb-20 sm:px-6">
          {sourceId && assistants.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : sourceId && assistants.isError ? (
            <FormError message="Couldn’t load this assistant." />
          ) : missing ? (
            <p className="text-sm text-muted-foreground">{source ? 'Built-in assistants can’t be changed. Duplicate it to make your own version.' : 'This assistant doesn’t exist. It may have been deleted.'}</p>
          ) : (
            <Editor key={sourceId ?? 'new'} {...(assistantId ? { editing: source } : { copyOf: source })} />
          )}
        </div>
      </div>
    </>
  )
}
