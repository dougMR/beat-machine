// Entry point. Layers (each only imports from the ones above it):
//   store -> data -> core -> audio/storage -> actions (actions.js, userSamples.js) -> ui -> main
import * as engine from "./audio/engine.js";
import { loadLibrary } from "./core/samples.js";
import { allSamples, TICK, DEFAULT_LIBRARY } from "./data/libraries.js";
import { initPads } from "./ui/pads.js";
import { initTrack } from "./ui/track.js";
import { initTrackInput } from "./ui/trackInput.js";
import { initControls } from "./ui/controls.js";
import { initNoteVolume } from "./ui/noteVolume.js";
import { initSamplePanel } from "./ui/samplePanel.js";
import { initUserSamplesPanel } from "./ui/userSamplesPanel.js";
import { restoreUserSamples } from "./userSamples.js";
import { initLightshow } from "./ui/lightshow.js";
import { initKeyboard } from "./ui/keyboard.js";
import { initHelp } from "./ui/help.js";
import { initTooltips } from "./ui/tooltip.js";

engine.load([...allSamples(), TICK]);

// The AudioContext can only start after a user gesture.
const unlockAudio = () => engine.resume();
window.addEventListener("pointerdown", unlockAudio, { once: true, capture: true });
window.addEventListener("keydown", unlockAudio, { once: true, capture: true });

initPads();
initTrack();
initTrackInput();
initControls();
initNoteVolume();
initSamplePanel();
initUserSamplesPanel();
initLightshow();
initKeyboard();
initHelp();
initTooltips();

loadLibrary(DEFAULT_LIBRARY);
restoreUserSamples(); // saved user samples, decoded in the background
