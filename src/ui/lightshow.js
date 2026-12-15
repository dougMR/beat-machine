// Background color flashes in time with the track.
// state.lightshow: -1 off, 0 every note, 4/8/16 every quarter/8th/16th.
import { state, on } from "../store.js";
import { $ } from "./dom.js";

const main = $(".mega-drum-machine main");

const randomHex = () => "#" + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0");
const randomPct = (max = 100) => Math.round(Math.random() * max);

const splash = () => {
    const inner = randomPct(60);
    main.style.setProperty("--beforeBG", randomHex());
    main.style.setProperty("--beforeBG-outer", randomHex());
    main.style.setProperty("--h-pct", `${randomPct()}%`);
    main.style.setProperty("--v-pct", `${randomPct()}%`);
    main.style.setProperty("--inner-pct", `${inner}%`);
    main.style.setProperty("--outer-pct", `${inner + 10 + randomPct(100 - inner)}%`);
};

const clear = () => {
    main.style.setProperty("--beforeBG", "transparent");
    main.style.setProperty("--beforeBG-outer", "transparent");
};

// 16ths per flash for each grid setting
const GRID_STEP = { 4: 4, 8: 2, 16: 1 };

export const initLightshow = () => {
    on("grid", ({ sixteenth }) => {
        const step = GRID_STEP[state.lightshow];
        if (step && !state.recording && sixteenth % step === 0) splash();
    });
    on("hit", ({ noteId }) => {
        if (state.lightshow === 0 && noteId !== undefined && !state.recording) splash();
    });
    on("modes", () => {
        if (!state.playing || state.lightshow === -1) clear();
    });
};
