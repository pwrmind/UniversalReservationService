// ================================================================
// ДОМЕН: шина событий (инкапсулирует подписчиков фасада)
// ================================================================

import type {
  ReservationEvent,
  ReservationEventHandler,
  ReservationEventType,
  Unsubscribe
} from './types.ts';

export class EventBus {
  #listeners = new Map<ReservationEventType, ReservationEventHandler[]>();

  publish(event: ReservationEvent): void {
    const handlers = this.#listeners.get(event.type);
    if (!handlers || handlers.length === 0) return;
    // Снимок массива: обработчик может отписаться во время рассылки.
    for (const handler of [...handlers]) {
      try {
        handler(event);
      } catch {
        // Падающий подписчик не должен ломать домен и остальных подписчиков.
      }
    }
  }

  subscribe(type: ReservationEventType, handler: ReservationEventHandler): Unsubscribe {
    const current = this.#listeners.get(type) ?? [];
    this.#listeners.set(type, [...current, handler]);

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const list = this.#listeners.get(type) ?? [];
      const filtered = list.filter(item => item !== handler);
      if (filtered.length === 0) this.#listeners.delete(type);
      else this.#listeners.set(type, filtered);
    };
  }

  listenerCount(type: ReservationEventType): number {
    return this.#listeners.get(type)?.length ?? 0;
  }
}