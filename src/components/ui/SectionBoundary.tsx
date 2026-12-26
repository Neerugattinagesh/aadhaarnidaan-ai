import { Component, type ReactNode } from 'react';

/**
 * Keeps one broken section from blanking the whole page. If a section throws while drawing
 * (for example a value missing for a newly created district), only that section shows a message.
 */
export default class SectionBoundary extends Component<{ name: string; resetKey?: string; children: ReactNode }, { error: string | null; key?: string }> {
  state: { error: string | null; key?: string } = { error: null, key: this.props.resetKey };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  static getDerivedStateFromProps(p: { resetKey?: string }, s: { error: string | null; key?: string }) { return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null; }
  componentDidCatch(e: unknown) { console.error(`[${this.props.name}]`, e); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="note" className="panel text-sm text-slate-600">
        <p className="font-semibold text-slate-700">{this.props.name}: could not be shown for this district</p>
        <p className="mt-1 text-xs text-slate-500">Some figures needed for this section are missing in the data (common for newly created districts). The rest of the page is unaffected. Detail: {this.state.error}</p>
      </div>
    );
  }
}
