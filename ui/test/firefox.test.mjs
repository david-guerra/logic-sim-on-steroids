import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Builder, By, Key, until } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

const site = new URL("../../dist/site/", import.meta.url);
const prefix = "/logic-sim-on-steroids/";

async function openFirefox(t) {
  const options = new firefox.Options();
  if (process.env.FIREFOX_BINARY) options.setBinary(process.env.FIREFOX_BINARY);
  const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(options).build();
  t.after(() => driver.quit());
  await driver.manage().window().setRect({ width: 1240, height: 900 });
  return driver;
}

async function servePages(t) {
  const pages = new Map(await Promise.all(["index.html", "editor.html"].map(async (name) => [
    prefix + name,
    await readFile(new URL(name, site), "utf8"),
  ])));
  pages.set(prefix, pages.get(`${prefix}index.html`));
  const server = createServer((request, response) => {
    const html = pages.get(request.url);
    response.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}${prefix}`;
}

test("Firefox builds and simulates a half adder from the static Pages site", { timeout: 90_000 }, async (t) => {
  const url = await servePages(t);
  const driver = await openFirefox(t);
  await driver.get(url);
  await driver.findElement(By.linkText("Open circuit editor")).click();

  const find = (selector) => driver.findElement(By.css(selector));
  const click = async (selector) => (await find(selector)).click();
  const board = await find("#circuit");
  const point = (x, y) => driver.executeScript(`
    const svg = arguments[0];
    return new DOMPoint(arguments[1], arguments[2]).matrixTransform(svg.getScreenCTM()).toJSON();
  `, board, x, y).then(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
  async function place(kind, id, x, y) {
    await click(`[data-place="${kind}"]`);
    const name = await find("#component-id");
    await name.clear();
    await name.sendKeys(id);
    await driver.actions().move(await point(x, y)).click().perform();
  }
  const pin = (id, name) => `[data-component="${id}"] [data-pin="${name}"]`;
  async function wire(source, target, input) {
    await click(pin(source, "out"));
    await click(pin(target, input));
  }
  const value = async (id) => (await find(`[data-component="${id}"] .node-value`)).getText();
  const connections = [
    ["A", "xor", "a"], ["B", "xor", "b"], ["A", "and", "a"], ["B", "and", "b"],
    ["xor", "Sum", "in"], ["and", "Carry", "in"],
  ];
  const wireElement = (id, input) => `[data-wire-to="${id}.${input}"]`;

  await place("INPUT", "A", 70, 165);
  await place("INPUT", "B", 70, 330);
  await place("XOR", "xor", 380, 165);
  await place("AND", "and", 380, 330);
  await place("OUTPUT", "Sum", 735, 165);
  await place("OUTPUT", "Carry", 735, 330);
  assert.deepEqual(await Promise.all([value("A"), value("B")]), ["0", "0"]);
  assert.equal(await value("Sum"), "X");

  for (const [source, target, input] of connections) await wire(source, target, input);
  await wire("B", "xor", "a");
  assert.match(await (await find("#status")).getText(), /multiple drivers for xor\.a/);
  assert.equal((await driver.findElements(By.css("[data-wire-to]"))).length, 6);
  await board.sendKeys(Key.ESCAPE);

  const route = () => find(`${wireElement("Carry", "in")} .wire-line`).then((line) => line.getAttribute("d"));
  const original = await route();
  const start = await point(430, 330);
  const end = await point(470, 390);
  await driver.actions().move(start).press().move(end).release().perform();
  assert.notEqual(await route(), original);

  const toggle = async (id) => {
    await click(`[data-component="${id}"] .component-handle`);
    await click("#toggle-input");
  };
  for (const [change, sum, carry, levels] of [
    [null, "0", "0", "000000"], ["B", "1", "0", "010110"],
    ["A", "0", "1", "111101"], ["B", "1", "0", "101010"],
  ]) {
    if (change) await toggle(change);
    assert.deepEqual(await Promise.all([value("Sum"), value("Carry")]), [sum, carry]);
    const actual = await Promise.all(connections.map(async ([, id, input]) =>
      (await find(wireElement(id, input))).getAttribute("data-level")));
    assert.equal(actual.join(""), levels);
  }

  await driver.actions().move(await point(650, 165)).click().perform();
  await click("#remove-selection");
  assert.equal(await value("Sum"), "X");
  await wire("xor", "Sum", "in");
  assert.equal(await value("Sum"), "1");
  await click('[data-component="and"] .component-handle');
  await click("#remove-selection");
  assert.equal(await value("Carry"), "X");
  assert.equal((await driver.findElements(By.css("[data-wire-to]"))).length, 3);
  assert.equal(await value("A"), "1");
  await driver.findElement(By.linkText("MCP setup")).click();
  await driver.findElement(By.linkText("Open circuit editor"));
});

test("the bundled MCP viewer toggles inputs and steps the clock in Firefox", { timeout: 90_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "logic-sim-firefox-"));
  const archive = fileURLToPath(new URL("logic-sim-on-steroids.mcpb", site));
  const cli = fileURLToPath(new URL("./cli/cli.js", import.meta.resolve("@anthropic-ai/mcpb/cli")));
  const client = new Client({ name: "logic-sim-firefox-test", version: "1.0.0" });
  t.after(async () => {
    try {
      await client.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  execFileSync(process.execPath, [cli, "unpack", archive, directory]);
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [join(directory, "server", "stdio.mjs")], cwd: tmpdir(),
  }));
  const circuit = {
    components: [
      { id: "D", type: "INPUT", initial: 0 }, { id: "Clock", type: "CLOCK" },
      { id: "Latch", type: "DFF", initial: 0 }, { id: "Q", type: "OUTPUT" },
    ],
    wires: [
      ["D", "out", "Latch", "d"], ["Clock", "out", "Latch", "clk"], ["Latch", "q", "Q", "in"],
    ].map(([fromId, fromPin, toId, toPin]) => ({
      from: { component: fromId, pin: fromPin }, to: { component: toId, pin: toPin },
    })),
  };
  const { tools } = await client.listTools();
  const uri = tools.find(({ name }) => name === "show_circuit")._meta.ui.resourceUri;
  const { contents: [viewer] } = await client.readResource({ uri });
  const result = await client.callTool({ name: "show_circuit", arguments: { circuit } });
  assert.ok(!result.isError, JSON.stringify(result));
  const url = await servePages(t);
  const driver = await openFirefox(t);
  await driver.get(url);
  await driver.executeScript((html, netlist, toolResult) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.cssText = "width: 100%; height: 440px;";
    frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'">' + html;
    window.addEventListener("message", ({ source, data }) => {
      if (source !== frame.contentWindow) return;
      const send = (payload) => source.postMessage({ jsonrpc: "2.0", ...payload }, "*");
      if (data.method === "ui/initialize") {
        send({ id: data.id, result: {
          protocolVersion: data.params.protocolVersion,
          hostInfo: { name: "Firefox test host", version: "1.0.0" },
          hostCapabilities: {}, hostContext: {},
        } });
      } else if (data.method === "ui/notifications/initialized") {
        send({ method: "ui/notifications/tool-input", params: { arguments: { circuit: netlist } } });
        send({ method: "ui/notifications/tool-result", params: toolResult });
      }
    });
    document.body.replaceChildren(frame);
  }, viewer.text, circuit, result);

  await driver.switchTo().frame(await driver.findElement(By.css("iframe")));
  const view = await driver.findElement(By.id("view"));
  await driver.wait(until.elementIsVisible(view), 5_000);
  const input = await driver.findElement(By.css("#inputs button"));
  const step = await driver.findElement(By.id("step"));
  const output = await driver.findElement(By.css("#outputs strong"));
  assert.equal(await output.getText(), "0");
  await input.click();
  assert.equal(await input.getAttribute("aria-pressed"), "true");
  assert.equal(await output.getText(), "0");
  await step.click();
  assert.equal(await output.getText(), "1");
  await input.click();
  await step.click();
  assert.equal(await output.getText(), "1");
  await step.click();
  assert.equal(await output.getText(), "0");
});
