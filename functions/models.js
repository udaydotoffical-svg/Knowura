const { cooldown } = require('./_lib/_aura');
// Serve the configured Aura model alongside the live Groq chat catalog.
const { getChatModels, DEFAULT_MODEL } = require('./_lib/_models');
const { json, guard, readJson, rateLimit, tooMany } = require('./_lib/_util');

exports.handler = async (event) => {
    const early = guard(event, ["GET", "POST"]);
    if (early) return early;
    try {
        const { error: badBody } = readJson(event, 1024); // these routes take no body — refuse anything large or malformed
        if (badBody) return badBody;
        const wait = rateLimit(event, "models", 60, 60 * 1000);
        if (wait) return tooMany(wait);
        const models = await getChatModels();
        // Revalidate after a deployment so an old menu cannot hide a newly enabled provider.
        return json(200, { models, defaultModel: DEFAULT_MODEL, retryAfterMs: cooldown() }, { "Cache-Control": "no-cache" });
    } catch (error) {
        return json(500, { error: "Couldn't load models." });
    }
};
