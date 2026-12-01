import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

describe('Markdown', () => {
  it('renders GFM: headings, lists, tables and inline code', () => {
    const { container } = render(<Markdown source={'## Title\n\n- one\n- `two`\n\n| a | b |\n|---|---|\n| 1 | 2 |'} />)
    expect(screen.getByRole('heading', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(container.querySelector('table')).not.toBeNull()
    expect(container.querySelector('code')?.textContent).toBe('two')
  })

  it('never renders an image, and offers the remote URL as a link instead', () => {
    const { container } = render(<Markdown source="![diagram](https://example.com/x.png)" />)
    expect(container.querySelector('img')).toBeNull()
    const link = screen.getByRole('link', { name: 'Image not loaded: diagram' })
    expect(link).toHaveAttribute('href', 'https://example.com/x.png')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
  })

  it('does not render raw HTML from the model', () => {
    const { container } = render(<Markdown source={'<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>'} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
  })

  it('drops unsafe link URLs', () => {
    render(<Markdown source="[click](javascript:alert(1)) and [docs](https://spring.io)" />)
    expect(screen.queryByRole('link', { name: 'click' })).toBeNull()
    expect(screen.getByText('click')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'docs' })).toHaveAttribute('target', '_blank')
  })

  it('renders fenced code as a code block with its language', () => {
    render(<Markdown source={'```java\nclass A {}\n```'} />)
    const block = screen.getByTestId('code-block')
    expect(block).toHaveTextContent('java')
    expect(block).toHaveTextContent('class A {}')
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
  })

  it('keeps earlier blocks mounted while the last one streams', () => {
    const { rerender, container } = render(<Markdown source={'First paragraph.\n\nSecond'} streaming />)
    const first = container.querySelector('.markdown > p')
    rerender(<Markdown source={'First paragraph.\n\nSecond, longer now'} streaming />)
    expect(container.querySelector('.markdown > p')).toBe(first)
    expect(container).toHaveTextContent('Second, longer now')
  })
})
