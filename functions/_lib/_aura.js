const { events } = require('./_chatStream');
const AURA = 'knowura-aura-1';

function modalConfig() {
    const url = process.env.MODAL_VLLM_URL?.trim();
    const key = process.env.MODAL_PROXY_KEY?.trim();
    const secret = process.env.MODAL_PROXY_SECRET?.trim();
    if (!key || !secret || !/^https:\/\/[a-z0-9-]+\.modal\.run\/?$/i.test(url)) return null;
    return {
        endpoint: url.replace(/\/$/, '') + '/v1/chat/completions',
        headers: { 'Modal-Key': key, 'Modal-Secret': secret }
    };
}


function auraConfig() {
    const url = process.env.AURA_SPACE_URL?.trim();
    const token = process.env.AURA_SPACE_TOKEN?.trim();
    if (!url && !token) return modalConfig();
    if (!token || !/^https:\/\/[a-z0-9-]+\.hf\.space\/?$/i.test(url)) return null;
    return {
        space: true,
        endpoint: url.replace(/\/$/, '') + '/gradio_api/call/reply',
        headers: { Authorization: 'Bearer ' + token }
    };
}

let retryAt = 0;
function recordFailure(status) {
    retryAt = Date.now() + (status === 429 ? 120000 : 30000);
}
function cooldown() { return Math.max(0, retryAt - Date.now()); }

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function callSpace(fetch, config, payload, deadline, pause = wait, emit) {
    // Only resubmit after a rejected request or an explicitly failed Gradio job.
    // If the status of a queued job is unknown, never generate a duplicate.
    let sent = false;
    const onDelta = emit && (delta => { sent = true; emit(delta); });
    const result = await submitSpace(fetch, config, payload, deadline, pause, onDelta);
    if (sent) return result;
    if (!result.retryable || deadline - Date.now() < 15000) return result;
    await pause(2200);
    return submitSpace(fetch, config, payload, deadline, pause, emit);
}

function spaceError(status, retryable = false) {
    return { ok: false, status, retryable, json: async () => ({}) };
}

async function submitSpace(fetch, config, payload, deadline, pause, emit) {
    const options = {
        headers: { ...config.headers, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
    };
    const endpoint = emit ? config.endpoint.replace(/\/reply$/, '/stream_reply') : config.endpoint;
    const start = await fetch(endpoint, {
        ...options, method: 'POST', body: JSON.stringify({ data: [JSON.stringify(payload)] })
    });
    if (!start.ok) {
        const reason = await start.text().catch(() => '');
        if (/quota|rate limit/i.test(reason)) return spaceError(429);
        return spaceError(start.status, [502, 503].includes(start.status));
    }
    const { event_id } = await start.json();
    if (!/^[a-z0-9_-]{1,100}$/i.test(event_id || '')) throw Error('Invalid event');
    const readEvent = () => fetch(endpoint + '/' + event_id, options);
    let stream = await readEvent().catch(() => null);
    if ((!stream || [502, 503, 504].includes(stream.status)) && deadline - Date.now() > 5000) {
        await pause(1000);
        stream = await readEvent();
    }
    if (!stream) return spaceError(503);
    if (!stream.ok) return stream;
    let result, previous = '';
    for await (const event of events(stream)) {
        if (/^event: (?:error|log|warning)\s*$/m.test(event) && /quota exceeded|exceeded.*quota|rate limit/i.test(event)) return spaceError(429);
        if (/^event: error\s*$/m.test(event)) {
            if (/quota|rate limit/i.test(event)) return spaceError(429);
            if (/shorten|too long|context length/i.test(event)) return spaceError(400);
            return spaceError(503, true);
        }
        if (!/^event: (generating|complete)\s*$/m.test(event)) continue;
        const line = event.split(/\r?\n/).find(s => s.startsWith('data:'));
        if (!line) continue;
        const [value] = JSON.parse(line.slice(5));
        const text = typeof value === 'string' ? value : value?.text;
        if (emit && text && text.startsWith(previous) && text.length > previous.length) {
            emit(text.slice(previous.length));
            previous = text;
        }
        if (/^event: complete\s*$/m.test(event)) { result = value; break; }
    }
    if (result?.error === 'context') return spaceError(400);
    const content = typeof result === 'string' ? result : result?.text;
    if (typeof content !== 'string' || !content.trim()) return spaceError(503);
    const message = { role: 'assistant', content };
    if (payload.tools?.length) {
        const calls = [];
        message.content = content.replace(/<tool_call>([\s\S]*?)<\/tool_call>/g, (raw, json) => {
            let tool;
            try { tool = JSON.parse(json); } catch { return raw; }
            if (!payload.tools.some(t => t.function.name === tool?.name)) return raw;
            if (typeof tool.arguments === 'string') {
                try { tool.arguments = JSON.parse(tool.arguments); } catch { return raw; }
            }
            if (!tool.arguments || typeof tool.arguments !== 'object' || Array.isArray(tool.arguments)) return raw;
            calls.push({ function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } });
            return '';
        }).trim();
        if (calls.length) message.tool_calls = calls;
    }
    if (/<\/?tool_call>/.test(message.content)) return spaceError(502);
    return { ok: true, status: 200, json: async () => ({
        choices: [{ message, finish_reason: result?.truncated ? 'length' : 'stop' }],
        historyTrimmed: Boolean(result?.trimmed)
    }) };
}

module.exports = { AURA, modalConfig, auraConfig, callSpace, cooldown, recordFailure };
