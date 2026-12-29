import { Component, ErrorInfo, ReactNode } from 'react';
import { noteTrouble } from '../trouble.ts';

const TRY_AGAIN_MS = 15_000;

type Props = {
  /** What it is around, for the record of what went wrong. */
  of: string;
  children: ReactNode;
  /** Shown in its place while it can't be drawn. */
  instead?: ReactNode;
  /** Told of the error, for one that can't show anything itself: what is drawn by Pixi has no place for words. */
  onError?: (error: Error) => void;
};

/**
 * Keeps an error in a part of the page from taking down the rest: React removes everything up to the nearest one of these, and the
 * whole page when there is none. It tries again by itself, as what could not be drawn has often changed by then. It does not load
 * the page again: in the middle of a deploy there is none to load.
 */
export class Boundary extends Component<Props, { error?: Error }> {
  state: { error?: Error } = {};
  private timer?: ReturnType<typeof setTimeout>;

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, { componentStack }: ErrorInfo) {
    noteTrouble('drawing', `${this.props.of}: ${error?.message} ${(error?.stack ?? '').split('\n').slice(1, 4).join(' ')}${componentStack?.split('\n').slice(0, 4).join(' ')}`);
    this.props.onError?.(error);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ error: undefined }), TRY_AGAIN_MS);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    return this.state.error ? this.props.instead ?? null : this.props.children;
  }
}

/** In place of the whole page. */
export function PageStopped() {
  return (
    <main className="fixed inset-0 flex items-center justify-center bg-brown-900 p-4 font-body text-brown-100">
      <div className="town-panel flex max-w-md flex-col items-center gap-3 p-5 text-center" role="alert">
        <p>The page ran into a problem and stopped. It tries again by itself in a few seconds.</p>
        <button type="button" className="footer-button px-4 py-1" onClick={() => location.reload()}>
          Reload the page
        </button>
      </div>
    </main>
  );
}
