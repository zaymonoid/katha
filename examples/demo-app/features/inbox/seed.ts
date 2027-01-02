/** The fake server's mail when the demo starts. */

import type { FakeMail, FakeMailOptions } from "./api.ts";

const makeMail = (
  summary: Omit<FakeMail["summary"], "snippet" | "unread" | "starred"> & {
    readonly unread?: boolean;
    readonly starred?: boolean;
  },
  text: string,
): FakeMail => ({
  summary: {
    unread: false,
    starred: false,
    ...summary,
    snippet: text.split("\n")[0],
  },
  text,
});

export const seed: FakeMailOptions = {
  mail: [
    makeMail(
      { id: "m1", from: "Ada Park", receivedAt: "9:41", subject: "Launch checklist", unread: true },
      "Three things left before Thursday: the changelog, the migration guide, and someone to press the button.\n\nI can take the changelog if you take the guide.",
    ),
    makeMail(
      {
        id: "m2",
        from: "Mia Chen",
        receivedAt: "9:12",
        subject: "Q3 report (draft)",
        unread: true,
      },
      "Draft attached. The numbers in section two are still placeholders, so don't quote them yet.",
    ),
    makeMail(
      {
        id: "m3",
        from: "GitHub",
        receivedAt: "8:55",
        subject:
          "[katha] Devtools: the debugger, the query inspector, and a shell to host them (#20)",
        unread: true,
      },
      "You were asked to review Devtools: the debugger, the query inspector, and a shell that hosts them.",
    ),
    makeMail(
      {
        id: "m4",
        from: "Sam Okafor",
        receivedAt: "Yesterday",
        subject: "Lunch Friday?",
        starred: true,
      },
      "The noodle place reopened. 12:30?",
    ),
    makeMail(
      { id: "m5", from: "Billing", receivedAt: "Yesterday", subject: "Your receipt" },
      "Thanks for your payment of $12.00. No action needed.",
    ),
    makeMail(
      { id: "m6", from: "Lena Ruiz", receivedAt: "Mon", subject: "Design review notes" },
      "Mostly good. Two asks: tighten the empty states, and drop the captions nobody reads.",
    ),
    makeMail(
      {
        id: "m7",
        from: "Theo Brandt",
        receivedAt: "Sun",
        subject: "Photos from the trip",
        starred: true,
      },
      "Finally sorted them. The one of the ferry is the best by a mile.",
    ),
  ],
  timeOutOnce: ["m2"],
};
