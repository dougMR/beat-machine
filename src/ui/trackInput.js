// Pointer interaction on the track: playhead scrubbing, marquee selection,
// clicking and dragging note icons.
import { state } from "../store.js";
import { effectiveFraction } from "../core/song.js";
import { clamp } from "../core/timing.js";
import * as actions from "../actions.js";
import { $ } from "./dom.js";
import { trackEl, playheadEl, iconsEl, rowY, previewDrag } from "./track.js";

const marqueeEl = $("#marquis");
const gutterEl = $("#playhead-gutter");

// Interaction mode: null | "playhead" | "icons" | "marquee"
let mode = null;
let dragStartX = 0;
let dragDelta = 0;
let marqueeStart = null;
// Track rect, measured once per gesture: reading it on every pointermove
// after style writes would force a synchronous layout each time.
let rect = null;

const beginGesture = (nextMode) => {
    mode = nextMode;
    rect = trackEl.getBoundingClientRect();
};

const pointInTrack = (event) => ({
    x: clamp(event.clientX - rect.left, 0, rect.width),
    y: clamp(event.clientY - rect.top, 0, rect.height),
});

// ---------- playhead ----------

const scrubTo = (event) => {
    const { x } = pointInTrack(event);
    actions.seek(clamp(x / rect.width, 0, 0.9999));
};

// ---------- marquee ----------

const marqueeBox = (a, b) => ({
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
});

const updateMarquee = (point) => {
    const box = marqueeBox(marqueeStart, point);
    Object.assign(marqueeEl.style, {
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.right - box.left}px`,
        height: `${box.bottom - box.top}px`,
    });
    const { width, height } = rect;
    const inside = state.notes.filter((note) => {
        const f = effectiveFraction(note);
        const y = rowY(note.sampleId);
        if (f >= 1 || y < 0) return false;
        const px = f * width;
        const py = y * height;
        return px >= box.left && px <= box.right && py >= box.top && py <= box.bottom;
    });
    actions.setSelection(inside.map((n) => n.id));
};

// ---------- wiring ----------

export const initTrackInput = () => {
    playheadEl.addEventListener("pointerdown", (event) => {
        beginGesture("playhead");
        event.stopPropagation();
    });
    gutterEl.addEventListener("pointerdown", (event) => {
        beginGesture("playhead");
        scrubTo(event);
    });

    iconsEl.addEventListener("pointerdown", (event) => {
        const icon = event.target.closest(".beat-icon");
        if (!icon) return;
        event.stopPropagation(); // no marquee
        if (icon.classList.contains("selected")) {
            beginGesture("icons");
            dragStartX = event.clientX;
            dragDelta = 0;
        }
    });
    iconsEl.addEventListener("pointerup", (event) => {
        const icon = event.target.closest(".beat-icon");
        if (icon && mode !== "icons" && (state.editing || state.recording)) {
            actions.selectNote(Number(icon.dataset.id));
        }
    });

    trackEl.addEventListener("pointerdown", (event) => {
        if (mode || !state.editing) return;
        beginGesture("marquee");
        const point = pointInTrack(event);
        marqueeStart = point;
        marqueeEl.classList.add("on");
        updateMarquee(point);
        trackEl.setPointerCapture?.(event.pointerId);
    });

    document.addEventListener("pointermove", (event) => {
        if (mode === "playhead") {
            scrubTo(event);
        } else if (mode === "icons") {
            dragDelta = (event.clientX - dragStartX) / rect.width;
            previewDrag(dragDelta);
        } else if (mode === "marquee") {
            updateMarquee(pointInTrack(event));
        }
    });

    const endGesture = (event) => {
        if (mode === "icons") {
            // Like the original: releasing commits the move and deselects.
            // A cancelled drag (pointercancel) is dropped instead.
            if (event.type === "pointerup") actions.moveSelected(dragDelta);
            else previewDrag(0); // snap icons back
        } else if (mode === "marquee") {
            marqueeEl.classList.remove("on");
            trackEl.releasePointerCapture?.(event.pointerId);
        }
        mode = null;
        rect = null;
    };
    document.addEventListener("pointerup", endGesture);
    document.addEventListener("pointercancel", endGesture);
};
