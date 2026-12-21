import { Component } from 'react'
import { AlertTriangle } from 'lucide-react'

/**
 * Keeps one part of a page from blanking the whole page when it throws while rendering (weekly report, 2026-12-09:
 * "My Plan can't go black"). The ONE class component in the app: React has no hook for render errors
 * (getDerivedStateFromError / componentDidCatch exist only on classes) and no error-boundary package is installed.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error(`[${this.props.name || 'section'}] render error`, error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="glass rounded-3xl p-5 mb-6" role="alert" data-testid="error-boundary">
        <p className="text-sm text-white flex items-center gap-2"><AlertTriangle size={16} className="text-mf-danger" />
          {this.props.message || 'This part could not be shown.'}</p>
        <button type="button" onClick={() => this.setState({ failed: false })}
          className="mt-3 inline-flex items-center border border-white/15 text-white text-xs px-3 py-1.5 rounded-full mf-focus">Try again</button>
      </section>
    )
  }
}
