/**
 * The inbox slice: which message is open, what is waiting out its Undo, and
 * the last failed write.
 */

import type { ActionOf, Reducer } from "@zaymonoid/katha";
import { MutationActionId, type QueriesAction } from "@zaymonoid/katha/query";
import { archiveMessages } from "./mutations.ts";

export interface InboxState {
  /**
   * The message the user opened. Archiving it leaves it here, so Undo opens
   * it again: read it through `selectOpenId`, which hides it while archived.
   */
  readonly openId: string | null;
  /** Archived here, but the server hasn't heard yet: Undo can still bring them back. */
  readonly archiving: readonly string[];
  /** Why the last write failed, until it expires. */
  readonly failure: string | null;
}

export type InboxAction =
  | { readonly id: "inbox/open"; readonly data: { readonly id: string } }
  | { readonly id: "inbox/close" }
  | { readonly id: "inbox/archive"; readonly data: { readonly id: string } }
  | { readonly id: "inbox/undoArchive" }
  | { readonly id: "inbox/failureExpired" };

/** The query actions this slice also responds to. */
type MutationAction = ActionOf<
  QueriesAction,
  typeof MutationActionId.started | typeof MutationActionId.error
>;

export const initialInboxState: InboxState = { openId: null, archiving: [], failure: null };

export const inboxReducer: Reducer<InboxState, InboxAction | MutationAction> = (state, action) => {
  switch (action.id) {
    case "inbox/open":
      return { ...state, openId: action.data.id };
    case "inbox/close":
      return state.openId === null ? undefined : { ...state, openId: null };
    case "inbox/archive":
      if (state.archiving.includes(action.data.id)) return undefined;
      return { ...state, archiving: [...state.archiving, action.data.id] };
    case "inbox/undoArchive":
      return { ...state, archiving: [] };
    case "inbox/failureExpired":
      return { ...state, failure: null };
    // The archive's overlay hides the messages from this step on, so the
    // Undo window closes in the same step: no frame shows them again.
    case MutationActionId.started: {
      if (action.data.name !== archiveMessages.name) return undefined;
      const sent = action.data.variables as readonly string[];
      return { ...state, archiving: state.archiving.filter((id) => !sent.includes(id)) };
    }
    case MutationActionId.error:
      return { ...state, failure: action.data.error };
    default:
      return undefined;
  }
};
