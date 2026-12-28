// Parse event boundaries, including UTF-8 characters split between network chunks.
async function* events(response) {
    const decoder = new TextDecoder();
    let buffer = '';
    const chunks = response.body || [await response.text()];
    for await (const chunk of chunks) {
        buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop();
        for (const part of parts) if (part) yield part;
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer;
}

async function readCompletion(response, emit) {
    let content = '', finish = null;
    for await (const event of events(response)) {
        const line = event.split(/\r?\n/).find(l => l.startsWith('data:'));
        if (!line) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') break;
        const choice = JSON.parse(data).choices?.[0];
        if (choice?.finish_reason) finish = choice.finish_reason;
        const delta = choice?.delta?.content;
        if (typeof delta === 'string' && delta) {
            content += delta;
            emit(delta);
        }
    }
    if (!finish || !content.trim()) throw Error('Incomplete chat stream');
    return { choices: [{ message: { role: 'assistant', content }, finish_reason: finish }] };
}

module.exports = { events, readCompletion };
