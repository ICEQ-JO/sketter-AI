import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/onest'
import '@fontsource-variable/shantell-sans'
import '@fontsource-variable/geist-mono'
import '@fontsource/jersey-10'
import './style.css'
import { App } from './App.tsx'

/** Without this, one mistake in our code leaves an empty page and no way back. */
class Safe extends Component<{ children: ReactNode }, { broke?: string }> {
  state: { broke?: string } = {}
  static getDerivedStateFromError = (e: unknown) => ({ broke: String((e as Error)?.message ?? e) })
  render() {
    if (this.state.broke === undefined) return this.props.children
    return (
      <main className="nothing">
        <h1>Something went wrong in Skitter</h1>
        <p>Your canvas is saved. Only the words you were typing just now may be lost.</p>
        <button className="solid" onClick={() => location.reload()}>Open it again</button>
        <p><small>{this.state.broke}</small></p>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>)
