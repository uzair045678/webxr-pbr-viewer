import { expect, test } from '@playwright/test';

// The dev server holds one shared model in memory; clear it so tests stay isolated.
test.beforeEach(async ({ request }) => {
  await request.delete('/__model');
});

/**
 * Runs against the forced WebGL2 backend so the assertions don't depend on whether the
 * headless GPU stack exposes WebGPU. The WebGPU path is checked by hand and by the badge.
 */
test('loads the product, opens its spec panel and switches variants', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?backend=webgl');

  await expect(page.locator('.hud__backend')).toHaveText('backend: WebGL2');

  const canvas = page.locator('#app');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.height).toBeGreaterThan(0);

  // The model is framed at the centre of the canvas, so a click there hits it.
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);

  const panel = page.locator('.spec');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('DH-01-HELMET');
  await expect(panel).toContainText('220 × 240 × 260 mm');

  await page.getByRole('button', { name: 'Polished gold' }).click();
  await expect(page.getByRole('button', { name: 'Polished gold' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Brushed aluminium' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(panel).toContainText('Finish: Polished gold');

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();

  expect(errors).toEqual([]);
});

test('shows a live stats overlay', async ({ page }) => {
  await page.goto('/?backend=webgl');
  await expect(page.locator('.stats')).toContainText('fps');
  await expect(page.locator('.stats')).toContainText('draws');
});

test('loads a picked .glb and rejects a .gltf with a reason', async ({ page }) => {
  await page.goto('/?backend=webgl');

  const picker = page.locator('.source input[type=file]');
  await picker.setInputFiles('public/models/DamagedHelmet.glb');

  await expect(page.locator('.source__status')).toContainText('DamagedHelmet.glb');
  await expect(page.locator('.source__error')).toBeHidden();
  // A dropped model has no SKU or dimensions, so the specs button must disappear.
  await expect(page.getByRole('button', { name: 'Product specs' })).toHaveCount(0);

  await picker.setInputFiles('tests/fixtures/external-resources.gltf');

  await expect(page.locator('.source__error')).toContainText('is not a .glb');
  // The previous model stays on screen instead of leaving a blank canvas.
  await expect(page.locator('.source__status')).toContainText('DamagedHelmet.glb');
});

test('shows the phone screen on ?ui=ar: one card, no desktop chrome', async ({ page }) => {
  await page.goto('/?ui=ar&backend=webgl');

  const prompt = page.locator('.arprompt');
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Enter AR' })).toBeVisible();
  await expect(prompt).toContainText('Damaged Helmet');
  // The in-session Move button exists but must stay hidden until a session starts.
  await expect(page.locator('.ar-move')).toBeHidden();

  // The desktop controls must be gone from the phone screen.
  await expect(page.locator('.source')).toHaveCount(0);
  await expect(page.locator('.hud')).toHaveCount(0);
  await expect(page.locator('.stats')).toBeHidden();
  await expect(page.locator('.share')).toHaveCount(0);

  // No AR hardware here, so the click must report that instead of doing nothing.
  await prompt.getByRole('button', { name: 'Enter AR' }).click();
  await expect(page.locator('.arprompt__error')).toBeVisible();
});

test('only offers AR where the device reports support', async ({ page }) => {
  await page.goto('/?backend=webgl');

  // navigator.xr existing is not the same thing as AR working — the app gates on the
  // session type being supported, so the button must follow isSessionSupported().
  const supported = await page.evaluate(async () =>
    navigator.xr ? await navigator.xr.isSessionSupported('immersive-ar') : false,
  );

  await expect(page.getByRole('button', { name: 'Enter AR' })).toHaveCount(supported ? 1 : 0);
});

test('hands a shared model to the phone through the dev endpoint', async ({ request }) => {
  const payload = Buffer.from('glTF-binary payload for the round-trip test');

  const post = await request.post('/__model', {
    data: payload,
    headers: {
      'content-type': 'model/gltf-binary',
      'x-model-name': 'tiny.glb',
    },
  });
  expect(post.status()).toBe(200);
  expect(await post.json()).toMatchObject({ name: 'tiny.glb', bytes: payload.length });

  const get = await request.get('/__model');
  expect(get.status()).toBe(200);
  expect(get.headers()['content-type']).toBe('model/gltf-binary');
  expect(get.headers()['x-model-name']).toBe('tiny.glb');
  expect((await get.body()).equals(payload)).toBe(true);

  await request.delete('/__model');
  expect((await request.get('/__model')).status()).toBe(204);
});

test('opens a file chooser from the model bar', async ({ page }) => {
  await page.goto('/?backend=webgl');
  // Wait for the app to finish booting so the click cannot race the UI being mounted.
  await expect(page.locator('.source__status')).not.toBeEmpty();

  const chooserPromise = page.waitForEvent('filechooser', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Load a .glb model' }).click();
  const chooser = await chooserPromise;

  // Regression guard: a stuck modal state in the browser makes this click do nothing at all.
  expect(chooser).toBeTruthy();
  await chooser.setFiles('public/models/DamagedHelmet.glb');
  await expect(page.locator('.source__status')).toContainText('DamagedHelmet.glb');
});

test('shares the loaded model and renders a QR for the phone', async ({ page, request }) => {
  await page.goto('/?backend=webgl');

  await page
    .locator('.source input[type=file]')
    .setInputFiles('public/models/DamagedHelmet.glb');
  await expect(page.locator('.source__status')).toContainText('DamagedHelmet.glb');

  await page.getByRole('button', { name: 'Share for AR' }).click();

  const panel = page.locator('.share');
  await expect(panel).toBeVisible();
  // The panel must not ask for the file again — it shares what is already on screen.
  await expect(panel.locator('input[type=file]')).toHaveCount(0);
  // And there is no Share button: the code appears as soon as the panel opens.
  await expect(panel.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);

  await expect(page.locator('.share__status')).toContainText('DamagedHelmet.glb');

  const canvas = page.locator('.share__qr canvas');
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.width)).toBeGreaterThan(100);
  await expect(page.locator('.share__link')).toHaveValue(/\/$/);

  // The phone fetches the same bytes from the dev server.
  const shared = await request.get('/__model');
  expect(shared.status()).toBe(200);
  expect((await shared.body()).length).toBeGreaterThan(1_000_000);
});

test('shares the demo model and re-draws the QR when the URL changes', async ({ page }) => {
  await page.goto('/?backend=webgl');

  await page.getByRole('button', { name: 'Share for AR' }).click();

  await expect(page.locator('.share__status')).toContainText('DamagedHelmet.glb');
  await expect(page.locator('.share__qr canvas')).toBeVisible();
  await expect(page.locator('.share__link')).toHaveValue('http://127.0.0.1:4173/');

  // Pasting the tunnel address must re-point the code, without another upload.
  const url = page.locator('.share input[type=url]');
  await url.fill('https://example-tunnel.test');
  await url.press('Enter');

  await expect(page.locator('.share__link')).toHaveValue('https://example-tunnel.test/');
  await expect(page.locator('.share__qr canvas')).toBeVisible();
});
