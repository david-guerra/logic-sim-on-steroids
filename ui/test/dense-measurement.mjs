import assert from "node:assert/strict";
import { Key } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

export async function measureDensePlayback(t, { driver, click, type, value, reopen }, sheet, workload) {
  const windowSize = { width: 1240, height: 900 };
  await reopen(workload.id);
  await driver.setContext(firefox.Context.CHROME);
  try {
    await driver.executeScript("window.browsingContext.topChromeWindow.gBrowser.selectedBrowser.browsingContext.fullZoom = 0.5;");
  } finally {
    await driver.setContext(firefox.Context.CONTENT);
  }
  const firefoxVersion = (await driver.getCapabilities()).get("browserVersion");

  async function reportViewport(netlist) {
    await driver.manage().window().setRect(windowSize);
    const viewport = await driver.executeScript(`
      const scroller = document.querySelector('#canvas-scroll');
      scroller.scrollTo({ left: 0, top: 0, behavior: 'instant' });
      const canvas = scroller.getBoundingClientRect();
      const visible = [...document.querySelectorAll('[data-component] .component-handle')].filter((handle) => {
        const { left, right, top, bottom } = handle.getBoundingClientRect();
        return left >= canvas.left && right <= canvas.right && top >= canvas.top && bottom <= canvas.bottom;
      }).length;
      return { width: innerWidth, height: innerHeight, canvasWidth: canvas.width, canvasHeight: canvas.height, visible,
        devicePixelRatio, outerWidth, outerHeight };
    `);
    assert.ok(viewport.visible > 0, "the canvas should show part of the sheet");
    t.diagnostic(JSON.stringify({ firefoxVersion, viewport, components: netlist.components.length, wires: netlist.wires.length }));
  }

  async function activationLatency(source, event, selector, text) {
    await driver.executeScript(`
      const [source, event, selector, text] = arguments;
      const trigger = document.querySelector(source);
      window.activationLatency = new Promise((resolve) => {
        const aborter = new AbortController();
        let observer;
        const timeout = setTimeout(() => { aborter.abort(); observer?.disconnect(); resolve(null); }, 2000);
        trigger.addEventListener(event, (activation) => {
          observer = new MutationObserver(() => {
            const target = document.querySelector(selector);
            if (!target || (text && target.textContent.trim() !== text)) return;
            observer.disconnect();
            clearTimeout(timeout);
            requestAnimationFrame(() => requestAnimationFrame((frame) => resolve(frame - activation.timeStamp)));
          });
          observer.observe(trigger.closest('#circuit') ?? trigger,
            { attributes: true, childList: true, characterData: true, subtree: true });
        }, { capture: true, once: true, signal: aborter.signal });
      });
    `, source, event, selector, text ?? null);
    if (event === "pointerdown") {
      const { x, y } = await driver.executeScript(`
        document.querySelector('#canvas-scroll').scrollTo({ left: 0, top: 0, behavior: 'instant' });
        const { left, top, width, height } = document.querySelector(arguments[0]).getBoundingClientRect();
        return { x: Math.round(left + width / 2), y: Math.round(top + height / 2) };
      `, source);
      await driver.actions().move({ x, y }).click().perform();
    } else {
      await click(source);
    }
    const latency = await driver.executeAsyncScript("window.activationLatency.then(arguments[0]);");
    assert.ok(Number.isFinite(latency) && latency >= 0, `measure ${source} feedback`);
    return latency;
  }

  const arm = '[data-component="Clock1"] [data-pin="out"]';
  const eligible = '[data-component="Join1"] [data-pin="bit6"][data-target="compatible"]';
  const play = "#clock-playback";
  async function startPlayback() {
    const { width, height } = await driver.manage().window().getRect();
    if (width !== windowSize.width || height !== windowSize.height) await driver.manage().window().setRect(windowSize);
    const before = await value("Result1");
    await click(play);
    await driver.wait(async () => await value("Result1") !== before, 3000, "playback should change the running sheet", 25);
  }

  await reportViewport(workload.netlist);
  const wireSamples = [];
  for (let sample = 0; sample < 30; sample++) {
    await startPlayback();
    wireSamples.push(await activationLatency(arm, "pointerdown", eligible));
    await type(Key.ESCAPE);
    await click(play);
  }

  await reopen(sheet.id);
  await reportViewport(sheet.netlist);
  const pauseSamples = [];
  for (let sample = 0; sample < 30; sample++) {
    await startPlayback();
    pauseSamples.push(await activationLatency(play, "click", play, "Play"));
  }

  await startPlayback();
  const panSamples = await driver.executeAsyncScript(`
    const done = arguments[0];
    const viewport = document.querySelector('#canvas-scroll');
    const intervals = [];
    let runs = 0;
    function pan() {
      if (runs === 6) return done(intervals);
      const destination = runs++ % 2 === 0 ? Math.min(640, viewport.scrollWidth - viewport.clientWidth) : 0;
      if (destination === viewport.scrollLeft) return done([]);
      let previousPosition = viewport.scrollLeft;
      let previousFrame;
      const deadline = performance.now() + 2000;
      function frame(now) {
        const position = viewport.scrollLeft;
        if (position !== previousPosition) {
          if (previousFrame !== undefined) intervals.push(now - previousFrame);
          previousFrame = now;
          previousPosition = position;
        }
        if (position === destination) return pan();
        if (now > deadline) return done([]);
        requestAnimationFrame(frame);
      }
      viewport.scrollTo({ left: destination, behavior: 'smooth' });
      requestAnimationFrame(frame);
    }
    pan();
  `);
  await click(play);
  for (const [name, samples] of Object.entries({ wire: wireSamples, pause: pauseSamples, pan: panSamples })) {
    assert.ok(samples.length >= 30 && samples.every((sample) => Number.isFinite(sample) && sample >= 0), name);
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
    t.diagnostic(`${name} p95 ${p95.toFixed(1)} ms (${samples.length} samples)`);
  }
}
