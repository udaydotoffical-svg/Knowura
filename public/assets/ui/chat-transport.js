// Shared by the main chat and the regression tests. Older hosts still send JSON.
(function (root) {
    async function response(res, onText) {
        if (!res.headers?.get('content-type')?.includes('application/x-ndjson')) return res.json();
        const reader = res.body.getReader(), decoder = new TextDecoder();
        let pending = '', answer = '';
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                pending += decoder.decode(value, { stream: true });
                const lines = pending.split('\n');
                pending = lines.pop();
                for (const line of lines) {
                    if (!line.trim()) continue;
                    const item = JSON.parse(line);
                    if (item.result) {
                        if (item.status >= 400) throw Object.assign(new Error(item.result.error), { retryable: true, userFacing: true });
                        return item.result;
                    }
                    if (typeof item.delta === 'string') onText(answer += item.delta);
                }
            }
            throw Object.assign(new Error('The connection closed before the reply finished.'), { retryable: true, userFacing: true });
        } finally { reader.releaseLock(); }
    }

    function context(messages, max = 40) {
        const turns = messages.filter(m => !m.pending).slice(-max);
        let remaining = 96000;
        for (let i = turns.length - 1; i >= 0; i--) {
            remaining -= typeof turns[i].content === 'string' ? turns[i].content.length : JSON.stringify(turns[i].content).length;
            if (remaining < 0 && i < turns.length - 1) return turns.slice(i + 1);
        }
        return turns;
    }

    // Store only a direct statement supplied by the learner, never model guesses.
    function explicitFact(text) {
        const match = /^(?:please\s+)?remember(?: that)?[,:]?\s+(.{3,180})$/i.exec(text.trim());
        if (!match || !/^(?:i |i'm |my )/i.test(match[1]) || /@|https?:|\d{5}|address|password|phone|secret|api key/i.test(match[1])) return '';
        return match[1].trim();
    }

    const api = { response, context, explicitFact };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.KnowuraChat = api;
})(globalThis);
