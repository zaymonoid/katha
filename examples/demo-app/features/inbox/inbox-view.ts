/**
 * `<demo-app>`'s view: it renders `selectInboxView` and dispatches requests.
 * No Effect types here.
 */

import { fromStore } from "@zaymonoid/katha/lit";
import { css, html, LitElement, nothing } from "lit";
import { store } from "../../store/store.ts";
import type { MessageSummary } from "./api.ts";
import { setStarred } from "./mutations.ts";
import { bodyQuery } from "./queries.ts";
import { type InboxView, selectInboxView } from "./select.ts";

const starIcon = (
  on: boolean,
) => html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
  <path
    d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z"
    fill=${on ? "currentColor" : "none"}
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linejoin="round"
  />
</svg>`;

const starButton = (m: MessageSummary) => html`<button
  class="star ${m.starred ? "on" : ""}"
  aria-label=${m.starred ? "Unstar" : "Star"}
  aria-pressed=${m.starred}
  @click=${() => store.dispatch(setStarred.makeAction({ id: m.id, starred: !m.starred }))}
>${starIcon(m.starred)}</button>`;

const open = (id: string) => store.dispatch({ id: "inbox/open", data: { id } });
const close = () => store.dispatch({ id: "inbox/close" });

export const makeInboxApp = (title: string) =>
  class InboxApp extends LitElement {
    static styles = styles;

    private view = fromStore(this, store, selectInboxView);
    /** Whether focus was inside before this update. */
    private hadFocus = false;
    /** The message last open, and its row: where focus returns when it closes. */
    private lastOpen: { readonly id: string; readonly index: number } | null = null;

    override connectedCallback() {
      super.connectedCallback();
      this.addEventListener("keydown", (e) => {
        if (e.key === "Escape") close();
      });
    }

    render() {
      const view = this.view.value;
      return html`
        <header>
          <h1>Inbox ${view.unreadCount ? html`<span class="count">${view.unreadCount}</span>` : ""}</h1>
          <span class="title">katha ${title}</span>
        </header>
        <div class="app ${view.open ? "reading" : ""}">
          <section class="list" aria-label="Messages">
            ${
              view.messages === null
                ? renderLoadingList()
                : view.messages.length === 0
                  ? html`<p class="empty">All caught up</p>`
                  : html`<ul>${view.messages.map((m) => renderRow(m, m.id === view.open?.message.id))}</ul>`
            }
          </section>
          <article class="pane">
            ${
              view.open
                ? renderOpen(view.open)
                : view.messages?.length
                  ? html`<p class="empty">No message selected</p>`
                  : nothing
            }
          </article>
          ${renderToasts(view)}
        </div>
      `;
    }

    protected override willUpdate() {
      this.hadFocus =
        this.renderRoot instanceof ShadowRoot && this.renderRoot.activeElement !== null;
    }

    // The element focus was on can go: the Archive or Undo button, or the
    // list or reading view the narrow layout hides. Move focus to what
    // replaced it rather than drop it to the page.
    protected override updated() {
      const root = this.renderRoot as ShadowRoot;
      const { messages, open } = this.view.value;
      const active = root.activeElement as HTMLElement | null;
      if (this.hadFocus && !active?.checkVisibility()) {
        const target = open
          ? root.querySelector<HTMLElement>(".pane h2")
          : (this.rowFor(this.lastOpen?.id) ??
            this.rowFor(messages?.[Math.min(this.lastOpen?.index ?? 0, messages.length - 1)]?.id));
        target?.focus();
      }
      if (open && messages) {
        this.lastOpen = {
          id: open.message.id,
          index: messages.findIndex((m) => m.id === open.message.id),
        };
      }
    }

    private rowFor(id: string | undefined) {
      if (id === undefined) return null;
      const row = this.renderRoot.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`);
      return row?.checkVisibility() ? row : null;
    }
  };

const renderLoadingList = () => html`<ul aria-busy="true" aria-label="Loading messages">
  ${Array.from({ length: 6 }, () => html`<li class="skeleton" aria-hidden="true"><span></span><span></span><span></span></li>`)}
</ul>`;

const renderToasts = ({ undoable, failure }: InboxView) => html`<div class="toasts">
  <div role="status">
    ${
      undoable > 0
        ? html`<div class="toast">
            ${undoable === 1 ? "Archived" : `${undoable} archived`}
            <button class="link" @click=${() => store.dispatch({ id: "inbox/undoArchive" })}>Undo</button>
          </div>`
        : nothing
    }
  </div>
  <div role="alert">${failure ? html`<div class="toast failure">${failure}</div>` : nothing}</div>
</div>`;

const renderRow = (m: MessageSummary, selected: boolean) => html`<li
  class=${[m.unread && "unread", selected && "selected"].filter(Boolean).join(" ")}
>
  <button class="row" data-id=${m.id} aria-current=${selected ? "true" : nothing} @click=${() => open(m.id)}>
    <span class="line">
      <span class="from">${m.from}</span>
      <span class="at">${m.receivedAt}</span>
    </span>
    <span class="subject">${m.subject}</span>
    <span class="snippet">${m.snippet}</span>
  </button>
  ${starButton(m)}
</li>`;

const renderOpen = ({ message, body }: NonNullable<InboxView["open"]>) => html`
  <div class="actions">
    <button class="back" @click=${close}>← Inbox</button>
    ${starButton(message)}
    <button @click=${() => store.dispatch({ id: "inbox/archive", data: { id: message.id } })}>Archive</button>
  </div>
  <h2 tabindex="-1">${message.subject}</h2>
  <div class="meta">${message.from} · ${message.receivedAt}</div>
  ${
    body?.status === "error"
      ? html`<p class="failed">
          Couldn't load this message: ${body.error}
          <button
            class="link"
            @click=${() => store.dispatch(bodyQuery.makeInvalidateAction({ key: message.id }))}
          >Retry</button>
        </p>`
      : body?.data === undefined
        ? html`<div class="skeleton" aria-busy="true" aria-label="Loading message"><span></span><span></span><span></span></div>`
        : body.data.text.split("\n\n").map((p) => html`<p>${p}</p>`)
  }
`;

const styles = css`
  :host {
    display: block; container-type: inline-size; max-width: 1040px; margin: 0 auto;
    padding: 32px 24px 50vh;
    font: 14px/1.5 system-ui, -apple-system, sans-serif; color: #18181b;
  }
  button { font: inherit; color: inherit; cursor: pointer; }
  :focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; border-radius: 4px; }
  h2:focus { outline: none; }

  header { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
  h1 { font-size: 20px; font-weight: 600; margin: 0; display: flex; align-items: center; gap: 8px; }
  .count {
    font-size: 12px; font-weight: 500; color: #fff; background: #18181b;
    border-radius: 999px; padding: 0 8px; line-height: 20px;
  }
  .title { font-size: 12px; color: #a1a1aa; }

  /* A fixed height, so the frame doesn't move as the inbox loads; the list scrolls. */
  .app {
    position: relative; display: grid; grid-template-columns: minmax(260px, 360px) minmax(0, 1fr);
    height: min(640px, calc(100dvh - 104px)); min-height: 360px;
    background: #fff; border: 1px solid #e4e4e7; border-radius: 12px; overflow: hidden;
  }
  .list { border-right: 1px solid #e4e4e7; overflow-y: auto; }
  .list ul { list-style: none; margin: 0; padding: 0 0 56px; }
  .list li { position: relative; border-bottom: 1px solid #f4f4f5; }
  .row {
    display: grid; width: 100%; padding: 12px 16px; border: none; background: none;
    text-align: left; border-radius: 0;
  }
  .row:hover { background: #fafafa; }
  li.selected .row { background: #f4f4f5; }
  .list li .star { position: absolute; right: 12px; bottom: 16px; }
  .line { display: flex; justify-content: space-between; gap: 8px; min-width: 0; }
  .from { font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .at { font-size: 12px; color: #a1a1aa; flex: none; }
  .subject, .snippet {
    overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-right: 28px;
  }
  .subject { color: #3f3f46; }
  .snippet { color: #a1a1aa; font-size: 13px; }
  li.unread .from, li.unread .subject { font-weight: 600; color: #18181b; }
  li.unread .from::before {
    content: ""; display: inline-block; width: 6px; height: 6px; margin: 0 6px 2px 0;
    border-radius: 50%; background: #2563eb;
  }

  .skeleton { display: grid; gap: 8px; }
  .list .skeleton { padding: 15px 16px; }
  .skeleton span { height: 12px; border-radius: 4px; background: #f4f4f5; }
  .skeleton span:nth-child(1) { width: 40%; }
  .skeleton span:nth-child(2) { width: 75%; }
  .skeleton span:nth-child(3) { width: 90%; }
  .pane .skeleton { max-width: 60ch; }
  .pane .skeleton span:nth-child(1) { width: 100%; }

  .toasts {
    position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%);
    display: grid; gap: 8px; width: max-content; max-width: calc(100% - 32px);
    pointer-events: none;
  }
  .toasts > :empty { display: none; }
  .toast {
    display: flex; align-items: center; gap: 16px; padding: 8px 16px; border-radius: 8px;
    font-size: 13px; background: #18181b; color: #fafafa; box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
    pointer-events: auto;
  }
  .toast.failure { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
  .toast .link { color: #93c5fd; }

  .pane { padding: 24px 32px; overflow-y: auto; }
  .pane h2 { font-size: 18px; font-weight: 600; margin: 0 0 4px; overflow-wrap: anywhere; }
  .meta { font-size: 13px; color: #71717a; margin-bottom: 20px; }
  .pane p { margin: 0 0 12px; max-width: 60ch; }
  .actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-bottom: 8px; }
  .actions button:not(.star) {
    padding: 4px 12px; border: 1px solid #e4e4e7; border-radius: 6px; background: #fff;
  }
  .actions button:not(.star):hover { background: #f4f4f5; }
  .back { display: none; margin-right: auto; }

  .star { border: none; background: none; padding: 4px; color: #d4d4d8; display: flex; border-radius: 4px; }
  .star:hover { color: #a1a1aa; }
  .star.on { color: #eab308; }
  .link { border: none; background: none; padding: 0; color: #2563eb; text-decoration: underline; }
  .empty { color: #a1a1aa; padding: 16px; margin: 0; }
  .pane > .empty { height: 100%; display: grid; place-items: center; padding: 0; }
  .failed { color: #b91c1c; }

  /* Phones: one column, the list or the message, with a way back. */
  @container (max-width: 640px) {
    .app { grid-template-columns: minmax(0, 1fr); height: calc(100dvh - 96px); }
    .list { border-right: none; }
    .app.reading .list, .app:not(.reading) .pane { display: none; }
    .back { display: block; }
    .pane { padding: 16px 20px; }
  }
  @media (max-width: 480px) {
    :host { padding: 16px 12px 50vh; }
  }
`;
