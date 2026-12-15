// Scheduler heartbeat. Worker timers aren't throttled like main-thread timers
// in background tabs, and keep firing while the main thread is busy rendering.
let timer = null;

self.onmessage = ({ data }) => {
    clearInterval(timer);
    timer = data.intervalMs ? setInterval(() => self.postMessage(0), data.intervalMs) : null;
};
