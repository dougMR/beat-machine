// Small DOM helpers shared by UI modules.

export const $ = (selector, root = document) => root.querySelector(selector);

export const el = (tag, { className, text, attrs } = {}) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
};

// Add a class that the element's CSS transitions *to*, then remove it when
// the transition ends so it fades back. One transitionend listener per element.
const flashing = new WeakSet();
export const flash = (node, className = "on") => {
    if (!node) return;
    if (!flashing.has(node)) {
        flashing.add(node);
        node.addEventListener("transitionend", () => node.classList.remove(className));
    }
    node.classList.add(className);
};

// Phone-sized layout (style.css uses the same media query).
export const COMPACT_QUERY = "(max-width: 700px), (max-height: 500px)";

// Drop focus from a form control so keyboard shortcuts keep working.
export const blurActive = () => document.activeElement?.blur();
