import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from './Markdown'

// jsdom can't lay out SVG, so Mermaid itself is replaced. What is tested is what happens around it.
const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(async () => true),
  render: vi.fn(async () => ({ svg: '<svg><g><text>Client</text></g></svg>' })),
}))
vi.mock('mermaid', () => ({ default: mermaid }))

const block = (code: string) => '```mermaid\n' + code + '\n```'

describe('MermaidBlock', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(cleanup)

  it('draws a finished diagram strictly, with text labels', async () => {
    render(<Markdown source={block('flowchart LR\n  A --> B')} />)
    expect(await screen.findByRole('img', { name: 'Diagram' })).toContainHTML('<text>Client</text>')
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', htmlLabels: false, startOnLoad: false }))
    expect(screen.getByRole('button', { name: 'Copy diagram code' })).toBeInTheDocument()
  })

  it('removes scripts and event handlers that get into the drawing', async () => {
    mermaid.render.mockResolvedValueOnce({
      svg: '<svg onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><text>x</text></a><foreignObject><div>html</div></foreignObject></svg>',
    })
    render(<Markdown source={block('flowchart LR\n  X --> Y')} />)
    const drawing = await screen.findByRole('img', { name: 'Diagram' })
    expect(drawing.innerHTML).not.toMatch(/script|onload|javascript:|foreignObject/i)
  })

  it('shows the code, with a note, when the diagram does not parse', async () => {
    mermaid.parse.mockRejectedValueOnce(new Error('Parse error on line 2:\nExpecting something'))
    render(<Markdown source={block('flowchart LR\n  A -->')} />)
    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t draw this diagram. Parse error on line 2:')
    expect(screen.getByTestId('code-block')).toHaveTextContent('A -->')
    expect(mermaid.render).not.toHaveBeenCalled()
  })

  it('waits until the answer is finished, showing the code meanwhile', () => {
    render(<Markdown source={block('flowchart LR\n  A --> B')} streaming />)
    expect(screen.getByTestId('code-block')).toHaveTextContent('A --> B')
    expect(mermaid.parse).not.toHaveBeenCalled()
  })

  it('does not draw a very long diagram', async () => {
    render(<Markdown source={block('flowchart LR\n' + '  A --> B\n'.repeat(1200))} />)
    expect(await screen.findByRole('status')).toHaveTextContent('too long to draw')
  })
})
