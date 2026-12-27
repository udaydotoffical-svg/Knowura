// Wraps a Netlify Function handler — async (event, context) => ({statusCode,
// headers, body}) — into Vercel's Node.js (req, res) shape, so every function
// in this folder can be reused verbatim on both platforms with zero
// duplicated logic. Not itself a route (no exports.handler) — see api/*.js.
//
// Storage is handled separately by _store.js, which picks Netlify Blobs or a
// private Vercel Blob store at runtime — the two deployments do NOT share data.

function toVercelHandler(netlifyHandler) {
    return async (req, res) => {
        const event = {
            httpMethod: req.method,
            headers: req.headers,
            // Netlify functions always JSON.parse(event.body) themselves —
            // Vercel's Node runtime pre-parses JSON bodies into req.body, so
            // re-stringify to hand back the raw-string shape they expect.
            body: req.body === undefined || req.body === null
                ? ""
                : (typeof req.body === "string" ? req.body : JSON.stringify(req.body))
        };

        let started = false;
        const context = {};
        if (req.headers?.accept === 'application/x-ndjson' && typeof res.write === 'function') {
            context.emit = delta => {
                if (res.destroyed) return;
                if (!started) {
                    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
                    res.setHeader('Cache-Control', 'no-store, no-transform');
                    res.setHeader('X-Content-Type-Options', 'nosniff');
                    started = true;
                }
                res.write(JSON.stringify({ delta }) + '\n');
            };
        }
        const result = await netlifyHandler(event, context);
        if (started) {
            if (!res.destroyed) res.end(JSON.stringify({ status: result.statusCode, result: JSON.parse(result.body) }) + '\n');
            return;
        }

        if (result.headers) {
            for (const [key, value] of Object.entries(result.headers)) {
                res.setHeader(key, value);
            }
        }
        res.status(result.statusCode || 200).send(result.body ?? "");
    };
}

module.exports = { toVercelHandler };
