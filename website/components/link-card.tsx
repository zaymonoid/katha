"use client";
import { PreviewCard } from "@base-ui/react/preview-card";
import Link from "fumadocs-core/link";
import { type ComponentProps, useEffect, useRef } from "react";
import type { LinkCard } from "@/lib/link-card";

/** Connects every link to the one card in the page, so the card moves between links at once. */
const handle = PreviewCard.createHandle<LinkCard>();
const close = () => handle.close();

/** Moving focus can scroll the page. A scroll this soon after opening does not close the card. */
const focusScroll = 100;

const describe = ({ title, heading, text }: LinkCard): string =>
  `${heading ? `${title}, ${heading}` : title}: ${text}`.replaceAll("`", "");

/** A link that shows a card on hover and on keyboard focus. Screen readers get a description. */
export function CardLink({ card, ...link }: ComponentProps<typeof Link> & { card: LinkCard }) {
  return (
    <PreviewCard.Trigger
      handle={handle}
      payload={card}
      delay={300}
      closeDelay={200}
      onClick={close}
      aria-description={describe(card)}
      render={<Link {...link} />}
    />
  );
}

/** The card. The page needs one, outside the content. */
export function LinkCardRoot() {
  const opened = useRef({ trigger: undefined as Element | undefined, at: 0 });

  useEffect(() => {
    const closeOnScroll = ({ target, timeStamp }: Event) => {
      const { trigger, at } = opened.current;
      if (trigger === undefined || timeStamp - at < focusScroll) return;
      if (target instanceof Node && target.contains(trigger)) close();
    };
    document.addEventListener("scroll", closeOnScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", closeOnScroll, { capture: true });
  }, []);

  return (
    <PreviewCard.Root
      handle={handle}
      onOpenChange={(open, { trigger }) => {
        opened.current = { trigger: open ? trigger : undefined, at: performance.now() };
      }}
    >
      {({ payload }) => (
        <PreviewCard.Portal>
          <PreviewCard.Positioner
            className="link-card-positioner"
            align="start"
            sideOffset={8}
            collisionPadding={8}
          >
            {/* Links have the same text as their description. */}
            <PreviewCard.Popup className="link-card" aria-hidden="true">
              <PreviewCard.Arrow className="link-card-stem" />
              {payload && <CardText {...payload} />}
            </PreviewCard.Popup>
          </PreviewCard.Positioner>
        </PreviewCard.Portal>
      )}
    </PreviewCard.Root>
  );
}

function CardText({ title, heading, text }: LinkCard) {
  return (
    <>
      <p className="link-card-title">{withCode(title)}</p>
      {heading && <p className="link-card-heading">{withCode(heading)}</p>}
      <p>{withCode(text)}</p>
    </>
  );
}

/** Glossary entries and headings can contain code between backticks. */
const withCode = (text: string) =>
  // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a text never move.
  text.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));
