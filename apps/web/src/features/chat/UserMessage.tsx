export function UserMessage({ text, sending = false }: { text: string; sending?: boolean }) {
  return (
    <div className="flex flex-col items-end gap-1.5" data-testid="user-message">
      <div className="max-w-[80%] rounded-[18px] bg-muted px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {text}
      </div>
      {sending && <span className="text-xs text-muted-foreground">Sending…</span>}
    </div>
  )
}
