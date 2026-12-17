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

// The AudioContext can only start after a user gesture. iOS doesn't count a
// finger's pointerdown as one (only pointerup / touchend / click), so listen for
// all of them and stop once audio is actually running.
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"];
const unlockAudio = async () => {
    await engine.resume().catch(() => {});
    if (engine.isRunning()) for (const type of UNLOCK_EVENTS) window.removeEventListener(type, unlockAudio, true);
};
for (const type of UNLOCK_EVENTS) window.addEventListener(type, unlockAudio, true);
// iOS: play even with the ringer switch on silent (Safari 16.4+).
if (navigator.audioSession) navigator.audioSession.type = "playback";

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
