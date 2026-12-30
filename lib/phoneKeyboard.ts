/** Fired when the part of the page in view changes while a phone's keyboard is up (components/PhoneKeyboard.tsx). */
export const KEYBOARD_MOVE = "sp:keyboard-move";

const NO_KEYS = /^(?:checkbox|radio|range|button|submit|reset|file|color|image|hidden)$/;
/** A field that brings up the keyboard. */
export const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NO_KEYS.test(el.type) && !el.readOnly && !el.disabled);
