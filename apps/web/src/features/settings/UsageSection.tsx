import { useState } from 'react'
import { useModels, useUsage } from '@/api/queries'
import type { ModelUsage } from '@/api/types'
import { FormError, Select } from '@/components/Field'

const n = (value: number) => value.toLocaleString('en-US')
const sum = (rows: ModelUsage[], key: 'answers' | 'promptTokens' | 'completionTokens') => rows.reduce((total, r) => total + r[key], 0)
const cell = 'px-3.5 py-2.5 text-right font-mono text-xs'

export function UsageSection() {
  const [days, setDays] = useState(30)
  const usage = useUsage(days)
  const models = useModels()
  const rows = usage.data?.models ?? []
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-[17px] font-semibold">Usage</h2>
          <p className="text-sm text-muted-foreground">Everything runs on this machine, so tokens cost time, not money.</p>
        </div>
        <Select label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </Select>
      </div>
      {usage.isError && <FormError message="Couldn’t load your usage." />}
      {usage.data && rows.length === 0 && <p className="text-sm text-muted-foreground">No answers in this period.</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border-subtle">
          <table className="w-full text-sm" data-testid="usage-table">
            <thead>
              <tr className="border-b border-border-subtle text-xs text-muted-foreground">
                <th scope="col" className="px-3.5 py-2.5 text-left font-semibold">
                  Model
                </th>
                {['Answers', 'Tokens read', 'Tokens written'].map((h) => (
                  <th key={h} scope="col" className="px-3.5 py-2.5 text-right font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.modelId} className="border-b border-border-subtle">
                  <th scope="row" className="px-3.5 py-2.5 text-left font-medium">
                    {models.data?.find((m) => m.id === r.modelId)?.displayName ?? r.modelId}
                  </th>
                  <td className={cell}>{n(r.answers)}</td>
                  <td className={cell}>{n(r.promptTokens)}</td>
                  <td className={cell}>{n(r.completionTokens)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <th scope="row" className="px-3.5 py-2.5 text-left">
                  Total
                </th>
                <td className={cell}>{n(sum(rows, 'answers'))}</td>
                <td className={cell}>{n(sum(rows, 'promptTokens'))}</td>
                <td className={cell}>{n(sum(rows, 'completionTokens'))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  )
}
