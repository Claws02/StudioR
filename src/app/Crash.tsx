import { Component, type ReactNode } from 'react';
import { download } from '@/components/ui';
import { exportFile } from './project';

/** If a panel breaks, say so and keep the work: an autosave or an exported file is always one press away. */
export class Crash extends Component<{ children: ReactNode }, { why: string | null }> {
  override state = { why: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { why: e instanceof Error ? e.message : String(e) }; }
  private save = () => { const f = exportFile('rbxl'); download(f.bytes, f.name, f.type); };
  override render() {
    if (this.state.why === null) return this.props.children;
    return <main className="mx-auto grid max-w-md gap-4 p-6 pt-[20vh]">
      <h1 className="text-xl font-semibold">StudioR stopped</h1>
      <p>Your last automatic save is still on this device. Reload to go on, or save a copy of the project first.</p>
      <p className="rounded-lg border border-line p-3 font-mono text-[12px]">{this.state.why}</p>
      <div className="flex gap-2"><button type="button" className="btn btn-main" onClick={() => location.reload()}>Reload</button><button type="button" className="btn btn-line" onClick={this.save}>Save a copy</button></div>
    </main>;
  }
}
