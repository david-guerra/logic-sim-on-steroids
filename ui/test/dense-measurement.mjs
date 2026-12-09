import assert from "node:assert/strict";
import { Key } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

export async function measureDensePlayback(t, { driver, click, type, value, reopen }, sheet, workload) {
  const windowSize = { width: 1240, height: 900 };
  await reopen(workload.id);
  async function inBrowserChrome(work) {
    await driver.setContext(firefox.Context.CHROME);
    try {
      return await work();
    } finally {
      await driver.setContext(firefox.Context.CONTENT);
    }
  }
  await inBrowserChrome(() => driver.executeScript(
    "window.browsingContext.topChromeWindow.gBrowser.selectedBrowser.browsingContext.fullZoom = 0.5;",
  ));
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
      window.activationLatency = new Promise((resolve) => {
        const aborter = new AbortController();
        let activated = false;
        let frame;
        const timeout = setTimeout(() => {
          aborter.abort();
          cancelAnimationFrame(frame);
          resolve({
            activated,
            text: document.querySelector(selector)?.textContent.trim(),
            wiring: document.querySelector('#circuit').hasAttribute('data-wiring'),
            status: document.querySelector('#status').textContent.trim(),
          });
        }, 3000);
        document.addEventListener(event, (activation) => {
          if (!activation.target.closest(source)) return;
          activated = true;
          aborter.abort();
          function waitForFeedback() {
            const target = document.querySelector(selector);
            if (!target || (text && target.textContent.trim() !== text)) {
              frame = requestAnimationFrame(waitForFeedback);
              return;
            }
            frame = requestAnimationFrame(() => {
              clearTimeout(timeout);
              resolve(performance.now() - activation.timeStamp);
            });
          }
          frame = requestAnimationFrame(waitForFeedback);
        }, { capture: true, signal: aborter.signal });
      });
    `, source, event, selector, text ?? null);
    if (event === "pointerdown") {
      const { x, y } = await driver.executeScript(`
        document.querySelector('#canvas-scroll').scrollTo({ left: 0, top: 0, behavior: 'instant' });
        const { left, top, width, height } = document.querySelector(arguments[0]).getBoundingClientRect();
        return { x: Math.round(left + width / 2), y: Math.round(top + height / 2) };
      `, source);
      await driver.actions().move({ x, y }).press().perform();
    } else {
      await click(source);
    }
    const latency = await driver.executeAsyncScript("window.activationLatency.then(arguments[0]);");
    if (event === "pointerdown") await driver.actions().release().perform();
    assert.ok(Number.isFinite(latency) && latency >= 0, `measure ${source} feedback, got ${JSON.stringify(latency)}`);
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

  const zoomUpdates = 120;
  await driver.executeScript(`
    const updates = arguments[0];
    window.zoomIntervals = new Promise((resolve) => {
      const intervals = [];
      const deadline = performance.now() + 8000;
      let scale = visualViewport.scale;
      let previousFrame;
      function frame(now) {
        if (visualViewport.scale !== scale) {
          if (previousFrame !== undefined) intervals.push(now - previousFrame);
          previousFrame = now;
          scale = visualViewport.scale;
        }
        if (intervals.length === updates - 1 || now > deadline) return resolve(intervals);
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  `, zoomUpdates);
  // Drive Firefox's continuous visual zoom from the content process while keeping page zoom fixed.
  await inBrowserChrome(() => driver.executeScript(`
    const browser = window.browsingContext.topChromeWindow.gBrowser.selectedBrowser;
    browser.messageManager.loadFrameScript('data:application/javascript,' + encodeURIComponent(arguments[0]), false);
  `, `
    let step = 0;
    function zoom() {
      const phase = ++step % 24;
      content.windowUtils.setResolutionAndScaleTo(1 + Math.min(phase, 24 - phase) * 0.025);
      if (step < ${zoomUpdates}) content.requestAnimationFrame(zoom);
    }
    content.requestAnimationFrame(zoom);
  `));
  const zoomSamples = await driver.executeAsyncScript("window.zoomIntervals.then(arguments[0]);");
  await click(play);
  assert.equal(zoomSamples.length, zoomUpdates - 1, "measure every zoom frame interval");
  const results = {};
  for (const [name, samples] of Object.entries({ wire: wireSamples, pause: pauseSamples, pan: panSamples, zoom: zoomSamples })) {
    assert.ok(samples.length >= 30 && samples.every((sample) => Number.isFinite(sample) && sample >= 0), name);
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1];
    t.diagnostic(`${name} p95 ${p95.toFixed(1)} ms (${samples.length} samples)`);
    results[name] = p95;
  }
  return results;
}
