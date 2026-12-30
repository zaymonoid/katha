/**
 * Lit adapter — bridges a StoreHandle into Lit components.
 *
 * `fromStore` creates a reactive controller that selects a slice of state.
 * Reading and writing are separate concerns: `fromStore` is for reading,
 * `store.dispatch` is for writing.
 */

import { deepEqual } from "fast-equals";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { Action, StoreHandle } from "./types.ts";

/** A boxed selection, so "nothing selected yet" can't be confused with a selected `undefined`. */
type Selection<T> = { readonly value: T };

/** `prev` when `next` is deep-equal to it — so an unchanged selection keeps its reference. */
const keepIfEqual = <T>(prev: Selection<T> | undefined, next: T): Selection<T> =>
  prev !== undefined && deepEqual(prev.value, next) ? prev : { value: next };

class StoreController<S, A extends Action, T> implements ReactiveController {
  private _host: ReactiveControllerHost;
  private _store: StoreHandle<S, A>;
  private _select: (s: S) => T;
  private _unsub?: () => void;
  /** The getter's cache, for reference stability only — any read updates it. */
  private _last: Selection<T> | undefined;
  /** The selection the host last rendered with; the store listener compares against it. */
  private _rendered: Selection<T> | undefined;

  // Nothing is selected here: field initialisers run before the host's
  // properties are set, so a selector reading them could throw.
  constructor(host: ReactiveControllerHost, store: StoreHandle<S, A>, select: (s: S) => T) {
    this._host = host;
    this._store = store;
    this._select = select;
    host.addController(this);
  }

  /**
   * The current selection: `select(store.getState())`, re-run on every read.
   * Deriving it on read, rather than caching it on store changes, means it
   * also follows host properties the selector reads
   * (`(s) => s.users[this.userId]`) — fresh in `willUpdate` as well as
   * `render`. A deep-equal result keeps the previous reference.
   */
  get value(): T {
    this._last = keepIfEqual(this._last, this._select(this._store.getState()));
    return this._last.value;
  }

  hostConnected(): void {
    this._unsub = this._store.subscribe((state) => {
      const prev = this._rendered;
      this._rendered = keepIfEqual(prev, this._select(state));
      if (this._rendered !== prev) this._host.requestUpdate();
    });
  }

  // After an update, the last read is what the host rendered with — so a read
  // outside render (a peek, another store listener) can't hide a change.
  hostUpdated(): void {
    this._rendered = this._last;
  }

  hostDisconnected(): void {
    this._unsub?.();
  }
}

/**
 * Create a reactive controller that selects a slice of store state.
 *
 * Usage:
 * ```ts
 * private month = fromStore(this, store, (s) => s.selectedMonth);
 * render() { return html`${this.month.value}`; }
 * ```
 */
export function fromStore<S, A extends Action, T>(
  host: ReactiveControllerHost,
  store: StoreHandle<S, A>,
  select: (s: S) => T,
): StoreController<S, A, T> {
  return new StoreController(host, store, select);
}
