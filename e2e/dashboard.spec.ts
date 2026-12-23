import { expect, test as base, type Locator, type Page } from '@playwright/test';

// Every test also fails on an uncaught error or a blocked request in the page.
const test = base.extend({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        problems.push(message.text());
      }
    });
    // The day of the second recording, for the "Today" preset.
    await page.clock.setFixedTime(new Date(2020, 0, 7, 12));
    await use(page);
    expect(problems).toEqual([]);
  },
});

const panel = (page: Page, tab: string) => page.locator(`.tab-panel[data-tab="${tab}"]`);
const bars = (scope: Locator) => scope.locator('.bar-group:visible');
const words = (scope: Locator) => bars(scope).evaluateAll((all) => all.map((bar) => bar.getAttribute('data-word')));
const readout = (scope: Locator, field: string) => scope.locator(`[data-readout-field="${field}"]`);

test('the wheel turns to the next tab, and a reload comes back to it', async ({ page }) => {
  await page.goto('/');
  await expect(panel(page, 'Insights')).toBeVisible();
  const box = await page.locator('.wheel').boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.7, box!.y + 60);
  await expect(panel(page, 'Struggle')).toBeVisible();
  await expect(panel(page, 'Insights')).toBeHidden();
  await expect(page).toHaveURL(/tab=Struggle/);
  await page.reload();
  await expect(panel(page, 'Struggle')).toBeVisible();
});

test('filters and Top N choose which bars are shown, and are kept in the URL', async ({ page }) => {
  await page.goto('/');
  const insights = panel(page, 'Insights');
  await expect(bars(insights)).toHaveCount(10);
  expect((await words(insights))[0]).toBe('the');

  await insights.locator('[data-topn-button="25"]').click();
  await expect(bars(insights)).toHaveCount(14);
  await insights.locator('.hide-stopwords-checkbox').check();
  await insights.locator('.hide-singles-checkbox').check();
  expect(await words(insights)).not.toContain('the');
  expect(await words(insights)).not.toContain('a');

  await page.reload();
  await expect(insights.locator('.hide-stopwords-checkbox')).toBeChecked();
  expect(await words(insights)).not.toContain('the');

  await insights.locator('[data-mode-button="characters"]').click();
  expect((await words(insights))[0]).toBe('Space');
  await insights.locator('.hide-space-checkbox').check();
  expect(await words(insights)).not.toContain('Space');
});

test('hovering a bar describes it, and leaving the chart clears that', async ({ page }) => {
  await page.goto('/');
  const insights = panel(page, 'Insights');
  await bars(insights).first().hover();
  await expect(readout(insights, 'word')).toHaveText('"the"');
  await expect(readout(insights, 'rank')).toHaveText('#1 of 14 words typed');
  await expect(readout(insights, 'count')).toHaveText('29');
  await page.locator('h1').hover();
  await expect(readout(insights, 'word')).toHaveText('—');
});

test('the chart zooms, pans and resets with the mouse and the keyboard', async ({ page }) => {
  await page.goto('/');
  const insights = panel(page, 'Insights');
  const chart = insights.locator('.chart-svg');
  const status = insights.locator('.zoom-status');
  const box = (await chart.boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await page.mouse.move(middle.x, middle.y);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, -100);
  }
  await expect(status).toHaveText(/#\d+–\d+ of 10/);
  const zoomed = await status.textContent();

  await page.mouse.down();
  await page.mouse.move(middle.x - 300, middle.y, { steps: 5 });
  await page.mouse.up();
  await expect(status).not.toHaveText(zoomed!);

  await status.getByRole('button', { name: 'Reset' }).click();
  await expect(status).toHaveText('Scroll to zoom, drag to pan');

  await chart.focus();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await expect(status).toHaveText(/of 10/);
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Scroll to zoom, drag to pan');
});

test('a date range changes the bars without a reload, and Back returns to the last one', async ({ page }) => {
  await page.goto('/');
  const insights = panel(page, 'Insights');
  await page.evaluate(() => Object.assign(window, { isSamePage: true }));

  await insights.getByRole('button', { name: 'Today' }).click();
  await expect(bars(insights)).toHaveCount(3);
  await expect(page).toHaveURL(/from=2020-01-07&to=2020-01-07/);
  await expect(insights.locator('.range-from-input')).toHaveValue('2020-01-07');
  await expect(insights.getByRole('button', { name: 'Today' })).toHaveClass(/active/);

  await page.goBack();
  await expect(bars(insights)).toHaveCount(10);
  await expect(insights.getByRole('button', { name: 'All time' })).toHaveClass(/active/);
  await page.goForward();
  await expect(bars(insights)).toHaveCount(3);

  await insights.locator('.range-to-input').fill('2019-01-01');
  await insights.locator('.range-from-input').fill('2019-01-01');
  await insights.getByRole('button', { name: 'View all time' }).click();
  await expect(bars(insights)).toHaveCount(10);
  expect(await page.evaluate(() => 'isSamePage' in window)).toBe(true);
});

test('the Struggle tab describes a word and can leave out single letters', async ({ page }) => {
  await page.goto('/?tab=Struggle');
  const struggle = panel(page, 'Struggle');
  await bars(struggle).first().hover();
  await expect(readout(struggle, 'rank')).toHaveText('#1 hardest');
  await expect(readout(struggle, 'medianGap')).toHaveText('100 ms');
  await struggle.locator('.hide-struggle-singles-checkbox').check();
  expect(await words(struggle)).not.toContain('a');
});

test('programs sort by use or by last use', async ({ page }) => {
  await page.goto('/?tab=Programs');
  const names = panel(page, 'Programs').locator('.program-row');
  await expect(names.first()).toContainText('Code');
  await panel(page, 'Programs').locator('[data-sort-button="recent"]').click();
  await expect(names.first()).toContainText('slack');
});

test('a session opens to its windows, hiding the empty ones until asked', async ({ page }) => {
  await page.goto('/?tab=Sessions');
  const session = panel(page, 'Sessions').locator('.session-file').last();
  await session.locator('summary').click();
  await expect(session.getByText('notes.md').first()).toBeVisible();
  await expect(session.getByText('Downloads')).toBeHidden();
  await session.locator('.hide-empty-spans-checkbox').uncheck();
  await expect(session.getByText('Downloads')).toBeVisible();
});

test('the graph names a hovered word, zooms, and filters', async ({ page }) => {
  await page.goto('/?tab=Graph');
  const graph = panel(page, 'Graph');
  await graph.locator('.graph-satellite:visible .graph-dot').first().hover();
  const tip = page.locator('.graph-tip.show');
  await expect(tip).toHaveText(/^[a-z]+$/);

  await page.mouse.wheel(0, -100);
  await expect(page.locator('.graph-tip.show')).toHaveCount(0);
  await expect(graph.locator('.graph-svg:visible .graph-viewport')).toHaveAttribute('transform', /scale\(1\.1\)/);

  await graph.locator('.hide-graph-stopwords-checkbox').check();
  await expect(graph.locator('[data-graph-scene="graph-no-stopwords"]')).toBeVisible();
  await expect(graph.locator('[data-graph-scene="graph"]')).toBeHidden();
});

test('a theme is remembered', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-theme-button="paper"]').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
  await expect(page.locator('[data-theme-button="paper"]')).toHaveAttribute('aria-pressed', 'true');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('tapping a bar describes it without moving the chart', async ({ page }) => {
    await page.goto('/');
    const insights = panel(page, 'Insights');
    const chart = insights.locator('.chart-svg');
    const before = await chart.boundingBox();
    await bars(insights).first().tap();
    await expect(readout(insights, 'word')).toHaveText('"the"');
    expect(await chart.boundingBox()).toEqual(before);
  });
});
