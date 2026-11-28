import { expect, test } from '@playwright/test';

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

test('only offers AR where the device reports support', async ({ page }) => {
  await page.goto('/?backend=webgl');

  // navigator.xr existing is not the same thing as AR working — the app gates on the
  // session type being supported, so the button must follow isSessionSupported().
  const supported = await page.evaluate(async () =>
    navigator.xr ? await navigator.xr.isSessionSupported('immersive-ar') : false,
  );

  await expect(page.getByRole('button', { name: 'Enter AR' })).toHaveCount(supported ? 1 : 0);
});
