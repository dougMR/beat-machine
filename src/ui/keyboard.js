// Keyboard shortcuts. KeyboardEvent.code is layout-independent (QWERTY positions).
import * as actions from "../actions.js";
import { sampleForKeyCode } from "./pads.js";

const held = new Set();

const COMMANDS = {
    Space: actions.togglePlay,
    KeyR: actions.toggleRecording,
    KeyX: actions.cut,
    Backspace: actions.cut,
    KeyQ: actions.toggleQuantize,
    KeyE: actions.toggleEditing,
    KeyC: actions.copy,
    KeyV: actions.paste,
    Digit0: actions.rewind,
    Numpad0: actions.rewind,
};

const NON_TEXT_INPUTS = new Set(["range", "checkbox", "radio", "button", "submit"]);
const isTyping = (target) =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
        target.tagName === "TEXTAREA" ||
        (target.tagName === "INPUT" && !NON_TEXT_INPUTS.has(target.type)));

export const initKeyboard = () => {
    window.addEventListener("keydown", (event) => {
        // Leave browser shortcuts (Cmd/Ctrl+C etc.) and text fields alone
        if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
        if (isTyping(event.target)) return;
        held.add(event.code);

        // Q+L: lock quantized positions into the notes
        if (event.code === "KeyL" && held.has("KeyQ")) {
            actions.lockQuantized();
            return;
        }
        const command = COMMANDS[event.code];
        if (command) {
            event.preventDefault(); // Space would scroll / click a focused button
            command();
            return;
        }
        const sampleId = sampleForKeyCode(event.code);
        if (sampleId !== undefined) actions.triggerSample(sampleId);
    });
    window.addEventListener("keyup", (event) => held.delete(event.code));
    window.addEventListener("blur", () => held.clear());
};
