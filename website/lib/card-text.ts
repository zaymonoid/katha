/** The longest text that fits in the four lines a card has. See components/link-card.css. */
export const maxCardText = 160;

/** True for "Store handle" and "the root process", and for inflected terms such as "interrupts". */
export const isTerm = (text: string, term: string): boolean =>
  new RegExp(`^(the |an? )?${term}(s|ed)?$`, "i").test(text.trim());
