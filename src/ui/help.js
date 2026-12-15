// Walk-through (mega-walkthrough, loaded as a classic script) and key-help panel.
import { $ } from "./dom.js";

// One entry per [data-mega-step] element, in step order.
const WALKTHROUGH = [
    ["Help", "Select (?) icon for help walk-through. <br><br> Select [?] icon for keyboard commands."],
    ["Drum Pad", "Each sample corresponds to a key on the keyboard.  Try it out!"],
    ["Beat Light", "Press Spacebar to play.  This light flashes on the beat while the track is playing or recording."],
    ["Record Light", "Press 'R' to toggle recording.  Press sample keys while recording to add notes to the track."],
    ["Cut Light", "Press 'X' (or backspace) to remove selected notes."],
    ["Quantize Light", "Press 'Q' to toggle quantize mode, snapping notes to the closest beat."],
    ["Edit Light", "Press 'E' to toggle Edit mode.  In edit mode, you can select, move and delete notes."],
    ["Tempo", "Drag slider to set beats-per-minute."],
    ["Measures", "Drag slider to set number of measures in your track."],
    ["Track", "Recorded notes are displayed here. Select, move and cut notes."],
    ["Sample Libraries", "Select a library to set Drum Pad samples."],
    ["Samples À La Carte", "Open a list of samples to choose from."],
    ["Quantize Precision", "Set quantize granularity - closest fraction of a beat to snap to."],
    ["Lightshow", "Choose a lightshow to accompany your track."],
    ["Copy Track", "Copy the track's code to clipboard."],
    ["Build Track From Code", "Paste track code in the field to the left, and press this button."],
    ["Copy / Paste", "Use these buttons or 'C' and 'V' keys to copy / paste notes.  <br><br> Notes are pasted at the position of the playhead."],
    ["Select Preset Beat", "Some beats to choose from."],
];

export const initHelp = () => {
    const walkthrough = window.megaWalkthrough;
    if (walkthrough) {
        walkthrough.setCopy(WALKTHROUGH);
        walkthrough.start(); // positions the placard
        walkthrough.hide();
        $("#help-icon").addEventListener("pointerdown", walkthrough.toggle);
        window.addEventListener("keydown", (event) => {
            if (event.code === "Slash") walkthrough.toggle();
            else if (event.code === "Escape") walkthrough.hide();
        });
    }

    const keysPanel = $("#keys-help-panel");
    const toggleKeys = () => keysPanel.classList.toggle("hidden");
    $("#key-help-icon").addEventListener("pointerdown", toggleKeys);
    $(".close", keysPanel).addEventListener("pointerdown", toggleKeys);
};
