const test = require('node:test');
const assert = require('node:assert/strict');
Object.assign(process.env, {
    OWNER_TOKEN_SECRET: 'test-owner',
    MODAL_VLLM_URL: 'https://test--aura.modal.run/',
    MODAL_PROXY_KEY: 'test-key',
    MODAL_PROXY_SECRET: 'test-secret',
    GROQ_API_KEY: 'test-groq'
});
const { AURA, modalConfig } = require('../functions/_lib/_aura');
const { DEFAULT_MODEL } = require('../functions/_lib/_models');
const { _test } = require('../functions/ask-ai');
const handler = require('../api/ask-ai');
const ownerToken = require('../functions/_lib/_ownerToken').sign('test-owner');

test('Vercel sends Aura and Groq requests to separate authenticated endpoints', async t => {
    const calls = [];
    const groq = 'openai/gpt-oss-20b';
    t.after(_test.setDependenciesForTests({
        getChatModels: async () => [{ id: AURA }, { id: groq }],
        fetch: async (url, options) => {
            calls.push({ url, ...options, payload: JSON.parse(options.body) });
            return { ok: true, json: async () => ({ choices: [{ message: { content: 'Hello' } }] }) };
        }
    }));
    async function ask(model, kind) {
        const res = {
            setHeader() {}, status(code) { this.code = code; return this; },
            send(body) { this.body = JSON.parse(body); }
        };
        await handler({ method: 'POST', headers: { host: 'knowura.test' }, body: {
            ownerToken, model, kind, messages: [{ role: 'user', content: 'Hello' }]
        } }, res);
        return res;
    }
    assert.equal(DEFAULT_MODEL, AURA);
    const result = await ask();
    assert.equal(result.code, 200);
    assert.equal(result.body.model, AURA);
    assert.equal(result.body.choices[0].message.content, 'Hello');
    assert.equal(calls[0].url, 'https://test--aura.modal.run/v1/chat/completions');
    assert.equal(calls[0].headers['Modal-Key'], 'test-key');
    assert.equal(calls[0].headers['Modal-Secret'], 'test-secret');
    assert.equal(calls[0].headers.Authorization, undefined);
    assert.equal(calls[0].payload.model, AURA);
    assert.equal(calls[0].redirect, 'error');
    assert.equal((await ask(groq)).code, 200);
    assert.equal(calls[1].headers.Authorization, 'Bearer test-groq');
    assert.equal(calls[1].headers['Modal-Secret'], undefined);
    assert.equal(_test.chooseVerificationModel([{id:AURA}], groq), null);
    assert.equal((await ask(undefined, 'aux')).body.model, groq);
    assert.equal(calls[2].headers['Modal-Secret'], undefined);
    process.env.MODAL_VLLM_URL = 'https://test.modal.run.example.com';
    assert.equal(modalConfig(), null);
    assert.equal((await ask(AURA)).code, 503);
    assert.equal(calls.length, 3);
});

test('Aura replaces the old automatic default and the menu remembers a Groq selection', async () => {
    const html = require('node:fs').readFileSync(require.resolve('../public/index.html'), 'utf8');
    const picker = html.slice(html.indexOf('let DEFAULT_MODEL_ID'), html.indexOf('function syncModelSelectors()'));
    const groq = 'openai/gpt-oss-20b';
    const models = [{ id: AURA }, { id: groq }, { id: 'openai/gpt-oss-120b' }];
    const menu = {};
    const settings = { modelChoice: groq };
    const ui = require('node:vm').runInNewContext(picker + '\n({loadModels, setModelChoice})', {
        settings, AbortSignal, escapeHtml: s => s, document: { querySelectorAll: () => [menu] },
        saveSettings() {}, syncModelSelectors() {}, renderAssistantModelSelect() {},
        fetch: async () => ({ ok: true, json: async () => ({ defaultModel: AURA, models }) })
    });
    await ui.loadModels();
    assert.equal(settings.modelChoice, AURA);
    for (const { id } of models) assert.ok(menu.innerHTML.includes('data-id="' + id + '"'));
    ui.setModelChoice(groq);
    await ui.loadModels();
    assert.equal(settings.modelChoice, groq);
});

test('Private Space sends one queued request and reads the final Gradio event', async () => {
    const { auraConfig, callSpace } = require('../functions/_lib/_aura');
    process.env.AURA_SPACE_URL = 'https://example-aura.hf.space/';
    process.env.AURA_SPACE_TOKEN = 'test-only';
    const config = auraConfig();
    const calls = [];
    const payload = { messages: [{ role: 'user', content: 'Explain gravity.' }] };
    const result = await callSpace(async (url, options) => {
        calls.push(url);
        assert.equal(options.headers.Authorization, 'Bearer test-only');
        assert.equal(options.redirect, 'error');
        if (options.method === 'POST') {
            assert.deepEqual(JSON.parse(JSON.parse(options.body).data[0]), payload);
            return { ok: true, json: async () => ({ event_id: 'abc' }) };
        }
        return { ok: true, text: async () => 'event: heartbeat\ndata: null\n\nevent: complete\ndata: ["A force."]\n\n' };
    }, config, payload, Date.now() + 5000);
    assert.deepEqual(calls, [config.endpoint, config.endpoint + '/abc']);
    assert.equal((await result.json()).choices[0].message.content, 'A force.');
    process.env.AURA_SPACE_URL = 'https://example.hf.space.invalid';
    assert.equal(auraConfig(), null);
    delete process.env.AURA_SPACE_URL;
    delete process.env.AURA_SPACE_TOKEN;
});

test('Aura retries temporary failures once, reuses queued jobs and respects quota', async () => {
    const { callSpace } = require('../functions/_lib/_aura');
    const queued = { ok: true, json: async () => ({ event_id: 'job' }) };
    const event = text => ({ ok: true, text: async () => text });
    const success = event('event: complete\ndata: ["56"]\n\n');
    const busy = { ok: false, status: 503, text: async () => 'busy' };
    async function run(responses, expected) {
        const methods = [];
        const result = await callSpace(async (_, options) => {
            methods.push(options.method || 'GET');
            return responses.shift();
        }, { endpoint: 'https://example.hf.space/gradio_api/call/reply' }, {}, Date.now() + 60000, async () => {});
        assert.deepEqual(methods, expected.split(' '));
        return result.status;
    }
    assert.equal(await run([busy, queued, success], 'POST POST GET'), 200);
    assert.equal(await run([queued, busy, success], 'POST GET GET'), 200);
    assert.equal(await run([queued, event('event: error\ndata: null'), queued, success], 'POST GET POST GET'), 200);
    assert.equal(await run([busy, busy], 'POST POST'), 503);
    assert.equal(await run([queued, event('event: error\ndata: "quota exceeded"')], 'POST GET'), 429);
    assert.equal(await run([queued, event('event: heartbeat\ndata: null')], 'POST GET'), 503);
});

test('Math follow-ups stay in chat while current results still use search', () => {
    assert.equal(_test.needsSearch('Double that result. Respond with the number only.'), false);
    assert.equal(_test.needsSearch('Look up the latest election results'), true);
});

test('Search retains distinct publishers beyond the first four results', () => {
    const results = Array.from({ length: 5 }, (_, i) => ({ url: 'https://example.org/' + i, content: 'First publisher' }));
    results.push({ url: 'https://example.com/article', content: 'Second publisher' });
    const { sources, evidence } = _test.sanitizeSearchResults(results);
    assert.equal(sources.length, 4);
    assert.equal(_test.distinctSourceDomains(evidence).length, 2);
    assert.deepEqual(sources.map(s => s.url), evidence.map(e => e.url));
});

test('A missing search verdict gets a second checker, a negative verdict is final', async t => {
    const groq = 'openai/gpt-oss-20b';
    let verdict;
    const checks = [];
    t.after(_test.setDependenciesForTests({
        getChatModels: async () => [groq, 'openai/gpt-oss-120b', 'qwen/qwen3'].map(id => ({ id })),
        fetch: async (url, options) => {
            const payload = JSON.parse(options.body);
            if (url.includes('tavily.com')) return { ok: true, json: async () => ({
                results: ['example.org', 'example.com'].map(host => ({ url: 'https://' + host, content: 'The answer is 42.' }))
            }) };
            let content = 'The answer is 42.';
            if (payload.response_format) {
                checks.push(payload.model);
                content = checks.length === 1 ? verdict : JSON.stringify({ all_material_claims_supported: true, sources_do_not_conflict: true });
            }
            return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
        }
    }));
    const run = async () => JSON.parse((await require('../functions/ask-ai').handler({
        httpMethod: 'POST', headers: { host: 'knowura.test' },
        body: JSON.stringify({ ownerToken, model: groq, messages: [{ role: 'user', content: 'Search for the answer' }] })
    })).body);
    verdict = 'truncated';
    assert.equal((await run()).search.verified, true);
    assert.equal(new Set(checks).size, 2);
    checks.length = 0;
    verdict = JSON.stringify({ all_material_claims_supported: false, sources_do_not_conflict: true });
    assert.equal((await run()).search.verified, false);
    assert.equal(checks.length, 1);
});
