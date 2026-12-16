// The solid-modeling examples (the manifold and manifold-raylib spices): each
// runs from its own file in examples/, prints what a native run of the same
// file prints, and draws its solid into the pane.
//
// The solids are lit, so their pixels have no one colour to look for; what
// is checked is that enough of the pane is not the background any more.
//
// Needs an engine with Manifold linked in (scripts/engine.lock's
// MANIFOLD_REF): web/public/engine as scripts/fetch-engine.sh builds it.
// Locally an engine without it skips; in CI it fails.
import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

const HAVE_ENGINE = existsSync(new URL('../public/engine/turmeric-jit.wasm', import.meta.url));
test.skip(!HAVE_ENGINE && !process.env.CI, 'web/public/engine is not built; run scripts/fetch-engine.sh');

const consoleEl = (page) => page.locator('#console');
const example = (name) => readFileSync(new URL(`../../examples/${name}.tur`, import.meta.url), 'utf8');
const SPICES = ['arcade', 'manifold', 'manifold-raylib', 'math', 'raylib'];
const BACKGROUND = [32, 34, 40];

async function open(page) {
    // Keep the WebGL drawing buffer between frames, so a frame can be read
    // back (raylib.spec.js says why it is done here).
    await page.addInitScript(() => {
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, attrs) {
            if (type === 'webgl2' || type === 'webgl')
                attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
            return orig.call(this, type, attrs);
        };
    });
    await page.goto('/');
    await page.waitForFunction(() => !!window.arcade);
}

// Runs an example and waits for the engine to boot with the manifold spices
// mounted (skipping when the engine does not offer them) and for raylib's
// window.
async function runExample(page, name) {
    await open(page);
    await page.evaluate((s) => window.arcade.run(s), example(name));
    await page.waitForFunction(() => !!window.arcade.lastBoot, null, { timeout: 45_000 });
    const boot = await page.evaluate(() => window.arcade.lastBoot);
    expect(boot.ok, boot.error).toBe(true);
    const offered = boot.offered || [];
    const missing = SPICES.filter((s) => !offered.includes(s));
    const why = `the engine does not offer ${missing.join(', ')} (offered: ${offered.join(', ') || 'none'})`;
    if (process.env.CI) expect(missing, why).toEqual([]);
    test.skip(missing.length > 0, why);
    expect([...boot.spices].sort()).toEqual(SPICES);
    await expect(consoleEl(page)).toContainText('Device initialized successfully', { timeout: 60_000 });
}

const canvas = (page) => page.frameLocator('#screen-host iframe').locator('#canvas');

// How many of the frame's pixels are not the background.
async function drawn(page) {
    return canvas(page).evaluate((c, bg) => {
        const gl = c.getContext('webgl2');
        if (!gl) return -1;
        const px = new Uint8Array(c.width * c.height * 4);
        gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let n = 0;
        for (let i = 0; i < px.length; i += 4)
            if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 24) n++;
        return n;
    }, BACKGROUND);
}

const noErrors = async (page) => expect(await consoleEl(page).locator('.err').count()).toBe(0);

test('manifold-csg: the booleans give what they give natively, and the solid draws', async ({ page }) => {
    await runExample(page, '13-manifold-csg');
    // `tur --enable=script-deps run 13-manifold-csg.tur` prints these.
    await expect(consoleEl(page)).toContainText('3.63197', { timeout: 60_000 });
    await expect(consoleEl(page)).toContainText('5');
    await expect.poll(() => drawn(page), { timeout: 15_000 }).toBeGreaterThan(8000);
    await noErrors(page);
});

// A key press the program sees: the canvas has focus inside the iframe, and
// the key is held for a few frames, since raylib samples keys once a frame.
async function press(page, key) {
    await canvas(page).click({ position: { x: 470, y: 260 } });
    await page.keyboard.down(key);
    await page.waitForTimeout(150);
    await page.keyboard.up(key);
}

test('manifold-twist: a key builds a new solid, with the volume a native run gives', async ({ page }) => {
    await runExample(page, '14-manifold-twist');
    // Native: the five-sided column turned 90 degrees, then six sides.
    await expect(consoleEl(page)).toContainText('4.71211', { timeout: 60_000 });
    await expect.poll(() => drawn(page), { timeout: 15_000 }).toBeGreaterThan(4000);
    await press(page, 'ArrowRight');
    await expect(consoleEl(page)).toContainText('5.13693', { timeout: 15_000 });
    await expect.poll(() => drawn(page), { timeout: 15_000 }).toBeGreaterThan(4000);
    await noErrors(page);
});

test('manifold-gyroid: manifold calls a Turmeric function for every grid point', async ({ page }) => {
    const t0 = Date.now();
    await runExample(page, '15-manifold-gyroid');
    // Native: the same level set, clipped, is 57228 triangles.
    await expect(consoleEl(page)).toContainText('57228', { timeout: 60_000 });
    console.log(`gyroid: booted and meshed in ${Date.now() - t0} ms on the page`);
    await expect.poll(() => drawn(page), { timeout: 15_000 }).toBeGreaterThan(8000);
    await noErrors(page);
});
