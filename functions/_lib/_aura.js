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

async function callSpace(fetch, config, payload, deadline) {
    const options = {
        headers: { ...config.headers, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now()))
    };
    const start = await fetch(config.endpoint, {
        ...options, method: 'POST', body: JSON.stringify({ data: [JSON.stringify(payload)] })
    });
    if (!start.ok) return start;
    const { event_id } = await start.json();
    if (!/^[a-z0-9_-]{1,100}$/i.test(event_id || '')) throw Error('Invalid event');
    const stream = await fetch(config.endpoint + '/' + event_id, options);
    if (!stream.ok) return stream;
    const events = (await stream.text()).split(/\r?\n\r?\n/);
    const complete = events.find(e => /^event: complete\s*$/m.test(e));
    const line = complete?.split(/\r?\n/).find(s => s.startsWith('data:'));
    if (!line) return { ok: false, status: 503, json: async () => ({}) };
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
