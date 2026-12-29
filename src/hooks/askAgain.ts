// When to ask the server again for what it failed to send.
//
// The server goes on sending a request's answer whenever what it is made of changes, and does so after a failure too. But the map
// hardly ever changes, so one that failed would stay so for hours. Asking again means that nothing on the page asks for it for a
// moment (`resting`), as the client sends the same request only once however many ask.
const FIRST_MS = 1000;
const LONGEST_MS = 30_000;
const REST_MS = 200;

export class AskAgain {
  private failed = new Map<string, { times: number; timer?: ReturnType<typeof setTimeout> }>();
  private rests = new Set<string>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  resting(key: string) {
    return this.rests.has(key);
  }

  /** The server failed it: it is asked for again in a second, and then at twice the time, up to half a minute. */
  hasFailed(key: string) {
    const now = this.failed.get(key) ?? { times: 0 };
    if (now.timer) return;
    now.timer = setTimeout(() => {
      now.timer = undefined;
      this.rest(key, true);
      setTimeout(() => this.rest(key, false), REST_MS);
    }, Math.min(FIRST_MS * 2 ** now.times++, LONGEST_MS));
    this.failed.set(key, now);
  }

  hasCome(key: string) {
    clearTimeout(this.failed.get(key)?.timer);
    this.failed.delete(key);
  }

  private rest(key: string, on: boolean) {
    if (on) this.rests.add(key);
    else this.rests.delete(key);
    this.listeners.forEach((listener) => listener());
  }
}
