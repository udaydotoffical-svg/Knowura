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

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function callSpace(fetch, config, payload, deadline, pause = wait) {
    // Only resubmit after a rejected request or an explicitly failed Gradio job.
    // If the status of a queued job is unknown, never generate a duplicate.
    const result = await submitSpace(fetch, config, payload, deadline, pause);
    if (!result.retryable || deadline - Date.now() < 15000) return result;
    await pause(2200);
    return submitSpace(fetch, config, payload, deadline, pause);
}

function spaceError(status, retryable = false) {
    return { ok: false, status, retryable, json: async () => ({}) };
}

async function submitSpace(fetch, config, payload, deadline, pause) {
    const options = {
        headers: { ...config.headers, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
    };
    const start = await fetch(config.endpoint, {
        ...options, method: 'POST', body: JSON.stringify({ data: [JSON.stringify(payload)] })
    });
    if (!start.ok) {
        const reason = await start.text().catch(() => '');
        if (/quota|rate limit/i.test(reason)) return spaceError(429);
        return spaceError(start.status, [502, 503].includes(start.status));
    }
    const { event_id } = await start.json();
    if (!/^[a-z0-9_-]{1,100}$/i.test(event_id || '')) throw Error('Invalid event');
    const readEvent = () => fetch(config.endpoint + '/' + event_id, options);
    let stream = await readEvent().catch(() => null);
    if ((!stream || [502, 503, 504].includes(stream.status)) && deadline - Date.now() > 5000) {
        await pause(1000);
        stream = await readEvent();
    }
    if (!stream) return spaceError(503);
    if (!stream.ok) return stream;
    const events = (await stream.text()).split(/\r?\n\r?\n/);
    const complete = events.find(e => /^event: complete\s*$/m.test(e));
    const line = complete?.split(/\r?\n/).find(s => s.startsWith('data:'));
    if (!line) {
        const failure = events.find(e => /^event: error\s*$/m.test(e));
        if (/quota|rate limit/i.test(failure || '')) return spaceError(429);
        if (/shorten|too long|context length/i.test(failure || '')) return spaceError(400);
        return spaceError(503, Boolean(failure));
    }
    const [content] = JSON.parse(line.slice(5));
    if (typeof content !== 'string') throw Error('Invalid answer');
    const message = { role: 'assistant', content };
    if (payload.tools?.length) {
        const calls = [];
        message.content = content.replace(/<tool_call>([\s\S]*?)<\/tool_call>/g, (raw, json) => {
            let tool;
            try { tool = JSON.parse(json); } catch { return raw; }
            if (!payload.tools.some(t => t.function.name === tool?.name)) return raw;
            calls.push({ function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } });
            return '';
        }).trim();
        if (calls.length) message.tool_calls = calls;
    }
    return { ok: true, status: 200, json: async () => ({ choices: [{ message }] }) };
}

module.exports = { AURA, modalConfig, auraConfig, callSpace };
