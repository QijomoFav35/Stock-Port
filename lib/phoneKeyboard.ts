/**
 * Fired once each time a phone's keyboard has come to rest at a new height (components/PhoneKeyboard.tsx). Never while
 * the view is moving. Don't scroll the page in answer to it, or to any event of visualViewport: an iPhone puts the page
 * back where it wants it, and the two shake the screen without end (Dec 30, 2026).
 */
export const KEYBOARD_REST = "sp:keyboard-rest";

const NO_KEYS = /^(?:checkbox|radio|range|button|submit|reset|file|color|image|hidden)$/;
/** A field that brings up the keyboard. */
export const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NO_KEYS.test(el.type) && !el.readOnly && !el.disabled);
