// Run with node test/learn.browser.js after installing Playwright and Chromium.
const { chromium, firefox } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');

const root = path.resolve(__dirname, '../public');
const types = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' };
async function mock(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname !== 'knowura.test') return route.abort();
    if (url.pathname === '/.netlify/functions/ask-ai') {
        const { feature } = req.postDataJSON();
        if (feature?.type === 'experiment') return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({
            mode: 0, values: [20, 1.6], explanation: 'Lunar gravity'
        }) } }] } });
        if (!feature) return route.fulfill({ json: { choices: [{ message: { content: 'Quiz' } }],
            study: { type: 'quiz', questions: [{ question: 'Two plus two?', options: ['Three', 'Four'], answer: 1 }] } } });
        const content = feature.finish ? 'Strong opening' : feature.level ? 'Level ' + feature.level : 'Counterpoint';
        const nodes = [{ label: 'Light', detail: 'Sunlight' }, { label: 'Energy', detail: 'Stored sugar' }];
        return route.fulfill({ json: { choices: [{ message: { content } }], visual: { type: 'concept-map', nodes } } });
    }
    if (url.pathname.startsWith('/.netlify/')) return route.fulfill({ json: {} });
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep)) return route.abort();
    try {
        return await route.fulfill({ body: await fs.readFile(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
    } catch {
        return route.fulfill({ status: 404 });
    }
}

async function exercise(browser, width) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    page.setDefaultTimeout(7000);
    await page.route('**/*', mock);
    await page.addInitScript(() => {
        localStorage.setItem('knowura_intro_seen_v1', '1');
        localStorage.setItem('knowura_cookie_ack', '1');
        const chat = { id: 'bio', title: 'Plant cells', subject: 'Biology', createdAt: Date.now(),
            updatedAt: Date.now(), messages: [{ type: 'user', text: 'What is a plant?' }] };
        localStorage.setItem('knowura_guest_chats', JSON.stringify({ chats: [chat], activeChatId: 'bio' }));
    });
    await page.goto('https://knowura.test/?learn=canvas', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => enterApp('Guest'));
    async function capture(name) {
        if (!process.env.SCREENSHOTS) return;
        await page.screenshot({ path: 'screenshots/' + width + '-' + name + '.png', animations: 'disabled' });
    }
    const panel = page.locator('#studyBody');
    const click = name => panel.getByRole('button', { name, exact: true }).click();
    const tool = async name => {
        await click('← All tools');
        await click(name);
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    };
    await panel.getByLabel('What should I draw?').fill('Photosynthesis');
    await click('Draw diagram');
    await click('Next');
    await panel.getByText(/Stored sugar/).waitFor();
    const board = await panel.locator('canvas').boundingBox();
    await page.mouse.move(board.x + 20, board.y + 20);
    await page.mouse.down();
    await page.mouse.move(board.x + 60, board.y + 60);
    await page.mouse.up();
    await click('Undo');
    await capture('canvas');
    await tool('Debate');
    await panel.getByLabel(/^Debate topic/).fill('Longer school holidays');
    await panel.getByLabel('Make your case').fill('Students need more time to rest.');
    await click('Submit argument');
    await panel.getByText(/Counterpoint/).waitFor();
    await click('Get feedback');
    await panel.getByText(/Strong opening/).waitFor();
    await capture('debate');
    await tool('Explain like I’m…');
    await panel.getByLabel('What should I explain?').fill('Gravity');
    for (const level of ['5', '10', '15']) {
        await panel.getByLabel('Explanation level').selectOption(level);
        await click('Explain');
        await panel.getByText('Level ' + level).waitFor();
    }
    await capture('explain');
    await tool('Knowledge Galaxy');
    await panel.getByRole('button', { name: 'Plant cells' }).waitFor();
    await capture('galaxy');
    await tool('AI Playground');
    await panel.getByRole('textbox').fill('Drop a rock on the Moon');
    await click('Create experiment');
    await panel.getByText('Lunar gravity').waitFor();
    await panel.getByText(/Fall time 5.00/).waitFor();
    await capture('playground');
    await tool('Virtual Science Lab');
    await panel.getByLabel('Experiment', { exact: true }).selectOption('Series circuit');
    await panel.getByText(/15.15 mA/).waitFor();
    await tool('Boss Battle');
    await panel.getByLabel('Battle topic').fill('Math');
    await click('Challenge the Comet Crab');
    await click('Four');
    await click('Continue');
    await panel.getByText('You defeated the Comet Crab!').waitFor();
    await tool('Time Machine');
    await panel.getByRole('textbox').fill('Ancient Rome');
    await click('Travel');
    await panel.getByText('Counterpoint').waitFor();
    await tool('AI Notebook');
    await panel.getByLabel('New subject folder').fill('Plants');
    await click('Create folder');
    await click('Move chat to folder');
    await click('Pin');
    await panel.getByLabel('Notes and PDF text').fill('Cells');
    await click('Save notes');
    await tool('Memory manager');
    await click('Add fact');
    await panel.getByLabel('Remembered fact').last().fill('Learning botany');
    await click('Save memory');
    await tool('Personalize');
    await panel.getByLabel('AI personality').selectOption('Professor');
    await tool('Study guides');
    await panel.getByRole('textbox').fill('Plant cells');
    await click('Build guide');
    await panel.getByText('Download Markdown').waitFor();
    await tool('Knowura Wrapped');
    await panel.getByText('Biology', { exact: true }).waitFor();
    await capture('wrapped');
    await click('Plant cells');
    await page.locator('#studyOverlay').waitFor({ state: 'hidden' });
    await page.close();
    console.log('Passed at width', width);
}

async function main() {
    const engine = process.env.PW_BROWSER === 'firefox' ? firefox : chromium;
    const browser = await engine.launch({ headless: true, executablePath: process.env.PW_EXECUTABLE || undefined });
    try {
        for (const width of [390, 1365]) await exercise(browser, width);
    } finally {
        await browser.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
