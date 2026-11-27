import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const output = resolve(".artifacts");
const baseURL = process.env.TXT2HAND_URL || "http://127.0.0.1:5182";
await mkdir(output, { recursive: true });
let server;
let browser;
try {
  if (!process.env.TXT2HAND_URL) {
    server = spawn(
      process.execPath,
      [
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--port",
        "5182",
        "--strictPort",
        "--bypass-lock",
      ],
      { stdio: "pipe" },
    );
    let logs = "";
    server.stdout.on("data", (data) => {
      logs += data;
    });
    server.stderr.on("data", (data) => {
      logs += data;
    });
    for (let attempt = 0; attempt < 80; attempt++) {
      if (server.exitCode !== null) throw new Error(logs);
      if (
        await fetch(baseURL)
          .then((response) => response.ok)
          .catch(() => false)
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  browser = await chromium.launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : "chromium"),
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1440 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const settled = () =>
    page.waitForFunction(
      () =>
        document.querySelector("#preview-status")?.textContent === "预览已更新",
    );
  const drawSettled = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  const range = async (selector, value) => {
    await page.locator(selector).evaluate((input, next) => {
      input.value = String(next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await drawSettled();
  };
  const number = async (selector, value) => {
    await page.locator(selector).fill(String(value));
    await drawSettled();
  };
  const samples = () =>
    page.locator(".demo-final-stroke").evaluateAll((nodes) =>
      nodes.map((path) => {
        const numbers = (command) =>
          command.match(/[+-]?(?:\d*\.\d+|\d+\.?\d*)/g).map(Number);
        const commands = path.getAttribute("d").match(/[MLCQZ][^MLCQZ]*/g);
        const firstCap = commands.findIndex((command) => command[0] === "Q");
        let start, end;
        if (firstCap === -1) {
          start = numbers(commands[0]);
          end = numbers(commands[1]);
        } else {
          const lower = commands
            .slice(firstCap + 2)
            .filter((command) => command[0] === "C");
          const upperStart = numbers(commands[0]);
          const lowerStart = numbers(lower.at(-1)).slice(-2);
          const upperEnd = numbers(commands[firstCap - 1]).slice(-2);
          const lowerEnd = numbers(commands[firstCap + 1]).slice(-2);
          start = upperStart.map(
            (value, index) => (value + lowerStart[index]) / 2,
          );
          end = upperEnd.map((value, index) => (value + lowerEnd[index]) / 2);
        }
        const card = path.closest("article");
        return {
          angle: Number(card.querySelector(".demo-sample-angle").dataset.angle),
          actualAngle:
            (-Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI,
          d: path.getAttribute("d"),
          referenceY1: Number(
            card.querySelector(".demo-angle-reference").getAttribute("y1"),
          ),
          referenceY2: Number(
            card.querySelector(".demo-angle-reference").getAttribute("y2"),
          ),
        };
      }),
    );
  const assertAngles = async (low, high) => {
    const rows = await samples();
    assert.equal(rows.length, 8);
    for (const row of rows) {
      assert.ok(row.angle >= low - 1e-8 && row.angle <= high + 1e-8);
      assert.ok(
        Math.abs(row.actualAngle - row.angle) < 0.001,
        "The visible curve's endpoint angle must match its label.",
      );
      if (low > 0) assert.ok(row.referenceY2 < row.referenceY1);
      if (high < 0) assert.ok(row.referenceY2 > row.referenceY1);
    }
  };

  await page.goto(`${baseURL}/#stroke-demo`);
  await page.waitForSelector("#stroke-demo[open]");
  await settled();
  await drawSettled();
  assert.equal((await samples()).length, 8, "Deep links open the actual demo.");
  const original = await page.locator("#markdown").inputValue();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator("#stroke-demo").evaluate((dialog) => dialog.open),
    false,
  );
  assert.equal(
    await page.locator("#markdown").inputValue(),
    original,
    "Demo must preserve the user's document.",
  );

  await page
    .locator("#markdown")
    .fill(
      "# 线条设置验证\n\n正文内容保持可读。\n\n---\n\n> 引用中的边线\n\n| 内容 | 数值 |\n|---|---|\n| 第一行 | 42 |",
    );
  await settled();
  const canvas = () =>
    page.locator("#paper-mount canvas").evaluate((node) => node.toDataURL());
  const first = await canvas();
  await range("#stroke-amplitude", 7);
  await settled();
  const stronger = await canvas();
  assert.notEqual(
    stronger,
    first,
    "Amplitude must affect actual document ink.",
  );
  await number("#stroke-angle-min", 6);
  await number("#stroke-angle-max", 12);
  await settled();
  assert.notEqual(
    await canvas(),
    stronger,
    "Angle bounds must affect actual document ink.",
  );
  await number("#stroke-angle-min", -3.5);
  await number("#stroke-angle-max", 7.5);
  await range("#stroke-amplitude", 5.5);
  await settled();
  await page.reload();
  await settled();
  assert.equal(await page.locator("#stroke-amplitude").inputValue(), "5.5");
  assert.equal(await page.locator("#stroke-angle-min").inputValue(), "-3.5");
  assert.equal(await page.locator("#stroke-angle-max").inputValue(), "7.5");

  const lower = page.locator("#stroke-angle-min");
  await lower.click();
  await lower.press("ControlOrMeta+A");
  await lower.pressSequentially("-3.5", { delay: 70 });
  await lower.press("Tab");
  assert.equal(
    await lower.inputValue(),
    "-3.5",
    "Typing a signed decimal must not lose its sign or decimal point.",
  );
  await page.locator("#open-stroke-demo").click();
  await drawSettled();
  const demoLower = page.locator("#demo-angle-min");
  await demoLower.click();
  await demoLower.press("ControlOrMeta+A");
  await demoLower.pressSequentially("-3.5", { delay: 70 });
  await demoLower.press("Tab");
  assert.equal(await demoLower.inputValue(), "-3.5");
  assert.equal(await lower.inputValue(), "-3.5");

  await number("#demo-angle-min", 10);
  assert.equal(
    await page.locator("#demo-angle-max").inputValue(),
    "10",
    "Crossing the upper bound must adjust that bound.",
  );
  await number("#demo-angle-max", -4);
  assert.equal(
    await demoLower.inputValue(),
    "-4",
    "Crossing the lower bound must adjust that bound.",
  );
  await number("#demo-angle-min", 4.5);
  await assertAngles(4.5, 4.5);
  await number("#demo-angle-min", 2);
  await number("#demo-angle-max", 5);
  await assertAngles(2, 5);
  await number("#demo-angle-min", -7);
  await number("#demo-angle-max", -2);
  await assertAngles(-7, -2);
  await range("#demo-variation", 0);
  await assertAngles(0, 0);
  assert.match(await page.locator("#demo-state").textContent(), /0%.*0°/);
  assert.ok((await samples()).every((row) => !row.d.includes("C")));
  assert.equal(await page.locator("#variation").inputValue(), "0");

  await range("#demo-variation", 100);
  await range("#demo-amplitude", 8);
  await page.locator("#demo-sample-set").selectOption("pressure");
  await number("#demo-angle-min", 15);
  await assertAngles(15, 15);
  const noClipping = () =>
    page.locator(".demo-final-stroke").evaluateAll((paths) =>
      paths.every((path) => {
        const bounds = path.getBBox();
        return (
          bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= 760 &&
          bounds.y + bounds.height <= 230
        );
      }),
    );
  assert.ok(
    await noClipping(),
    "Maximum amplitude and positive tilt must fit the fixed plotting scale.",
  );
  await number("#demo-angle-min", -15);
  await number("#demo-angle-max", -15);
  await assertAngles(-15, -15);
  assert.ok(
    await noClipping(),
    "Maximum amplitude and negative tilt must fit without cropping.",
  );

  await page.locator("#demo-sample-set").selectOption("mixed");
  await range("#demo-amplitude", 5);
  await range("#demo-variation", 75);
  await number("#demo-angle-min", -3);
  await number("#demo-angle-max", 5);
  const beforeResample = await samples();
  const previousSeed = await page.locator("#demo-seed").textContent();
  await page.locator("#demo-resample").click();
  await drawSettled();
  assert.notEqual(await page.locator("#demo-seed").textContent(), previousSeed);
  assert.notDeepEqual(
    (await samples()).map((row) => row.d),
    beforeResample.map((row) => row.d),
  );
  await page.keyboard.press("Escape");
  await page.locator("summary").click();
  await page.locator("#seed").fill("42");
  await page.locator("#seed").press("Tab");
  await page.evaluate(() => {
    location.hash = "stroke-demo";
  });
  await page.waitForSelector("#stroke-demo[open]");
  await drawSettled();
  await assertAngles(-3, 5);
  assert.equal(await page.locator("#demo-seed").textContent(), "42");
  await page.screenshot({
    path: resolve(output, "stroke-demo-desktop.png"),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".stroke-demo-scroll").evaluate((node) => {
    node.scrollTop = 0;
  });
  await drawSettled();
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector("#stroke-demo").scrollWidth <=
          document.querySelector("#stroke-demo").clientWidth,
    ),
  );
  await page.screenshot({
    path: resolve(output, "stroke-demo-mobile.png"),
    fullPage: true,
  });
  await page.locator(".stroke-demo-scroll").evaluate((node) => {
    node.scrollTop = 420;
  });
  await page.screenshot({
    path: resolve(output, "stroke-demo-mobile-samples.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  assert.ok(
    (await page
      .locator("#open-stroke-demo")
      .evaluate((button) => document.activeElement === button)) ||
      !(await page.locator("#stroke-demo").evaluate((dialog) => dialog.open)),
  );
  await page.setViewportSize({ width: 1440, height: 1440 });
  await page.evaluate(() => {
    location.hash = "stroke-symbols";
  });
  await page.waitForSelector("#stroke-demo[open]");
  await drawSettled();
  assert.equal(await page.locator("#demo-sample-set").inputValue(), "symbols");
  assert.equal(await page.locator(".stroke-demo-card[data-symbol]").count(), 8);
  const symbolPaths = () =>
    page
      .locator(".demo-final-stroke")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d")));
  const before = await symbolPaths();
  const equals = page.locator(
    '.stroke-demo-card[data-symbol="="] .demo-final-stroke',
  );
  assert.equal(await equals.count(), 2);
  const angles = await equals.evaluateAll((nodes) =>
    nodes.map((node) => Number(node.dataset.angle)),
  );
  assert.notEqual(
    angles[0],
    angles[1],
    "The two equals strokes must have independent angles.",
  );
  await page.locator(".stroke-demo-scroll").evaluate((node) => {
    node.scrollTop = 0;
  });
  await page.screenshot({
    path: resolve(output, "symbol-strokes-demo.png"),
    fullPage: true,
  });
  await range("#demo-variation", 0);
  assert.ok(
    await page
      .locator(".demo-final-stroke")
      .evaluateAll((nodes) =>
        nodes.every(
          (node) =>
            Number(node.dataset.angle) === 0 &&
            !node.getAttribute("d").includes("C"),
        ),
      ),
  );
  await range("#demo-variation", 75);
  assert.deepEqual(
    await symbolPaths(),
    before,
    "Returning to an intensity must restore the same symbol strokes.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector("#stroke-demo").scrollWidth <=
          document.querySelector("#stroke-demo").clientWidth,
    ),
  );
  await page.screenshot({
    path: resolve(output, "symbol-strokes-mobile.png"),
    fullPage: true,
  });
  await page.locator("#demo-sample-set").selectOption("mixed");
  await drawSettled();
  assert.equal(await page.locator(".stroke-demo-card[data-symbol]").count(), 0);
  assert.equal(await page.locator(".demo-final-stroke").count(), 8);
  assert.deepEqual(errors, [], "No unhandled browser errors.");
  console.log(
    `Stroke UI checks passed: signed typing, angle directions and fixed interval, real document changes, persistence, two-way sync, zero mode, 8 samples, seed refresh, deep links, keyboard close, extreme bounds, mobile. Screenshots: ${output}`,
  );
} finally {
  await browser?.close();
  server?.kill();
}
