export class Emitter<Events extends object> {
  private listeners = new Map<keyof Events, Set<(payload: any) => void>>();

  on<K extends keyof Events>(event: K, fn: (payload: Events[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn);
    return () => void set.delete(fn);
  }

  /** One failing listener never stops the others. */
  emit<K extends keyof Events>(event: K, payload: Events[K], onError: (e: unknown) => void) {
    for (const fn of [...(this.listeners.get(event) ?? [])]) {
      try {
        fn(payload);
      } catch (e) {
        onError(e);
      }
    }
  }

  clear() {
    this.listeners.clear();
  }
}
