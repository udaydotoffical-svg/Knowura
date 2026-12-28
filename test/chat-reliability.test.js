const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
process.env.OWNER_TOKEN_SECRET = 'unit-test-owner';
process.env.AURA_SPACE_URL = 'https://test-aura.hf.space';
process.env.AURA_SPACE_TOKEN = 'test-only';
const { AURA, callSpace } = require('../functions/_lib/_aura');
const chat = require('../public/assets/ui/chat-transport');
const ask = require('../functions/ask-ai');
const api = require('../api/ask-ai');
const groq = 'openai/gpt-oss-20b';
const ownerToken = require('../functions/_lib/_ownerToken').sign('unit-test-owner');
const models = async () => [{ id: AURA }, { id: groq }, { id: 'other/model' }];
const req = text => ({ method: 'POST', headers: { host: 'knowura.test' },
    body: { ownerToken, messages: [{ role: 'user', content: text }] } });
function response() {
    return {
        chunks: [], setHeader() {}, status(status) { this.code = status; return this; },
        write(chunk) { this.chunks.push(JSON.parse(chunk)); },
        end(chunk) { this.result = JSON.parse(chunk).result; },
        send(body) { this.result = JSON.parse(body); }
    };
}

test('Unchecked or blocked requests cannot start a web search or inference', async () => {
    for (const verdict of [{ blocked: true }, { blocked: true, unchecked: true }]) {
        let calls = 0;
        const restore = ask._test.setDependenciesForTests({
            fetch: () => { calls++; }, getChatModels: models, safetyCheck: async () => verdict
        });
        try {
            const res = response();
            await api(req('search the web for volcanoes'), res);
            assert.equal(res.code, verdict.unchecked ? 503 : 422);
            assert.equal(calls, 0);
        } finally { restore(); }
    }
});

test('Space streams cumulative chunks once and reports context trimming', async () => {
    const chunks = [];
    const events = ['generating', 'generating', 'complete'].map((event, i) =>
        'event: ' + event + '\ndata: ' + JSON.stringify([{ text: i ? 'Hello 🌍' : 'Hello', trimmed: true }]) + '\n\n');
    const bytes = Buffer.from(events.join(''));
    const fetch = async (url, options) => options.method === 'POST'
        ? { ok: true, json: async () => ({ event_id: 'q1' }) }
        : { ok: true, body: Readable.from([...bytes].map(b => Buffer.from([b]))) };
    const res = await callSpace(fetch, { endpoint: 'https://example.hf.space/gradio_api/call/reply' },
        {}, Date.now() + 6000, undefined, chunk => chunks.push(chunk));
    assert.deepEqual(chunks, ['Hello', ' 🌍']);
    assert.equal((await res.json()).historyTrimmed, true);
});

test('Only completed turns and explicit preferences feed future chats', () => {
    const history = Array.from({length: 60}, (_, i) => ({ content: String(i), pending: i === 59 }));
    assert.equal(chat.context(history).length, 40);
    assert.equal(chat.context(history).at(-1).content, '58');
    assert.equal(chat.explicitFact('I am studying history'), '');
    assert.equal(chat.explicitFact('Remember that I like examples'), 'I like examples');
    assert.equal(chat.explicitFact('Remember my password is test'), '');
});

test('Truncated network streams never become completed replies', async () => {
    const response = new Response('{"delta":"partial"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } });
    await assert.rejects(chat.response(response, () => {}), /closed/);
});

test('Single-source answers are attributed without claiming corroboration', async t => {
    t.after(ask._test.setDependenciesForTests({ getChatModels: models, fetch: async (url, options) => {
        if (url.includes('tavily')) return { ok: true, json: async () => ({ results: [
            { url: 'https://example.com/notice', content: 'The museum opens at 10.' }
        ] }) };
        const content = JSON.parse(options.body).response_format
            ? JSON.stringify({ all_material_claims_supported: true, sources_do_not_conflict: true })
            : 'The museum opens at 10.';
        return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    }}));
    const request = req('Search for museum hours');
    request.body.model = groq;
    const res = response();
    await api(request, res);
    assert.equal(res.result.search.verified, false);
    assert.equal(res.result.search.checkedSources, 1);
    assert.match(res.result.choices[0].message.content, /example.com.*not independently confirmed/);
});

test('Quota failure switches to Groq once and keeps chat turns and keys separate', async t => {
    let jobs = 0, backupCalls = 0;
    t.after(ask._test.setDependenciesForTests({ getChatModels: models, fetch: async (url, options) => {
        if (url.includes('.hf.space')) {
            jobs++;
            return { ok: false, status: 429, text: async () => 'quota' };
        }
        backupCalls++;
        const body = JSON.parse(options.body);
        assert.equal(body.model, groq);
        assert.equal(body.messages.at(-1).content, 'Hello');
        assert.equal(body.stream, true);
        assert.doesNotMatch(options.headers.Authorization, /test-only/);
        return { ok: true, body: Readable.from(['data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n',
            'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']) };
    }}));
    for (const reason of ['quota','cooldown']) {
        const request = req('Hello');
        request.headers.accept = 'application/x-ndjson';
        const result = response();
        await api(request, result);
        assert.equal(result.result.model, groq);
        assert.equal(result.result.fallbackReason, reason);
        assert.deepEqual(result.chunks, [{delta:'Hi'}]);
        assert.equal(result.result.choices[0].message.content, 'Hi');
    }
    assert.equal(jobs, 1);
    assert.equal(backupCalls, 2);
});
