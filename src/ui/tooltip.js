// Tooltips: shown when the pointer (or keyboard focus) rests on an element for
// DELAY_MS. Text comes from data-tip, from a title attribute (converted on first
// hover so the native tooltip doesn't also appear), or from a function
// registered for live content such as notes and pads.
import { on } from "../store.js";

const DELAY_MS = 1000;
const WARM_MS = 500; // right after one hides, the next shows at once
const GAP_PX = 8;
const MARGIN_PX = 4;

const tip = document.createElement("div");
tip.id = "tooltip";
tip.setAttribute("role", "tooltip");

const live = []; // [selector, (element) => text]
export const registerTip = (selector, textFor) => live.push([selector, textFor]);

let target = null; // element the pending or shown tooltip belongs to
let timer = 0;
let hiddenAt = -Infinity; // when a visible tooltip last went away (for warm mode)
let pointerDown = false;

const findTarget = (node) => {
    if (!(node instanceof Element)) return null;
    for (const [selector] of live) {
        const el = node.closest(selector);
        if (el) return el;
    }
    const el = node.closest("[data-tip], [title]");
    if (el?.hasAttribute("title")) {
        if (el.title) el.dataset.tip = el.title;
        el.removeAttribute("title");
    }
    return el?.dataset.tip ? el : null;
};

const textFor = (el) => {
    for (const [selector, fn] of live) if (el.matches(selector)) return fn(el);
    return el.dataset.tip;
};

const place = () => {
    const r = target.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let top = r.top - t.height - GAP_PX;
    if (top < MARGIN_PX) top = r.bottom + GAP_PX; // no room above: go below
    const left = Math.min(Math.max(r.left + r.width / 2 - t.width / 2, MARGIN_PX), innerWidth - t.width - MARGIN_PX);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
};

const show = () => {
    if (!target?.isConnected) return hide();
    const text = textFor(target);
    if (!text) return;
    tip.textContent = text;
    place();
    tip.classList.add("on");
    target.setAttribute("aria-describedby", tip.id);
};

// `cool`: a click or key press, so the next tooltip waits the full delay again.
const hide = ({ cool = false } = {}) => {
    clearTimeout(timer);
    if (tip.classList.contains("on")) {
        tip.classList.remove("on");
        hiddenAt = cool ? -Infinity : performance.now();
    }
    target?.removeAttribute("aria-describedby");
    target = null;
};

const schedule = (el) => {
    if (el === target) return;
    hide();
    if (!el) return;
    target = el;
    const warm = performance.now() - hiddenAt < WARM_MS;
    timer = setTimeout(show, warm ? 0 : DELAY_MS);
};

export const initTooltips = () => {
    document.body.append(tip);
    document.addEventListener("pointerover", (e) => {
        if (e.pointerType === "touch" || pointerDown) return;
        schedule(findTarget(e.target));
    });
    document.addEventListener("pointerout", (e) => {
        if (!e.relatedTarget) hide(); // left the window
    });
    document.addEventListener(
        "pointerdown",
        () => {
            pointerDown = true;
            hide({ cool: true });
        },
        true
    );
    const release = () => (pointerDown = false);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    document.addEventListener("keydown", () => hide({ cool: true }), true);
    // Keyboard focus (Tab) gets tooltips too; mouse focus doesn't.
    document.addEventListener("focusin", (e) => {
        if (e.target.matches?.(":focus-visible")) schedule(findTarget(e.target));
    });
    document.addEventListener("focusout", (e) => {
        if (target && findTarget(e.target) === target) hide();
    });
    window.addEventListener("scroll", () => hide(), true);
    window.addEventListener("wheel", () => hide(), { passive: true });
    window.addEventListener("blur", () => hide());
    // Re-rendered notes or pads: drop a tooltip whose element is gone.
    const dropIfGone = () => target && !target.isConnected && hide();
    on("notes", dropIfGone);
    on("samples", dropIfGone);
    on("libraries", dropIfGone);
};
