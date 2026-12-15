import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import type { CitationPart } from '@/api/types'
import { CitationProvider } from '../Citations'
import { markerOf, splitMarkers } from './citations'
import { Markdown } from './Markdown'

afterEach(cleanup)
const source = (marker: number): CitationPart => ({ type: 'citation', marker, sourceType: 'web', sourceId: 's', title: `Title ${marker}`, url: 'https://example.com/a' })

function show(markdown: string, citations: CitationPart[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CitationProvider value={citations}>
          <Markdown source={markdown} />
        </CitationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('citation markers', () => {
  it('splits markers out of text, but not array indexes', () => {
    expect(splitMarkers('a [1][2].').map((n) => n.url ?? n.value)).toEqual(['a ', '#cite-1', '#cite-2', '.'])
    expect(splitMarkers('args[1] and [100]')).toEqual([{ type: 'text', value: 'args[1] and [100]' }])
  })

  it('reads a marker only from its own kind of link', () => {
    expect(markerOf('#cite-12')).toBe(12)
    expect(markerOf('#cite-x')).toBeNull()
    expect(markerOf('https://a.b/#cite-1')).toBeNull()
  })

  it('renders a chip per known source and leaves unknown markers as text', () => {
    const { container } = show('Fast [1], slow [7].', [source(1)])
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Source 1: Title 1' })).toBeTruthy()
    expect(container.textContent).toContain('slow [7].')
  })

  it('leaves code alone', () => {
    show('`x [1]` and\n\n```\ny [1]\n```', [source(1)])
    expect(screen.queryByRole('button', { name: /Source 1/ })).toBeNull()
  })
})
