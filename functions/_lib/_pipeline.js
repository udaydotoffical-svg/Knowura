function redisConfig() {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}
async function redisPipeline(commands) {
    const config = redisConfig();
    if (!config) throw new Error('Storage is not configured');
    const response = await fetch(`${config.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands),
        signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) throw new Error(`Redis request failed (${response.status})`);
    const values = await response.json();
    if (!Array.isArray(values) || values.some((value) => value?.error)) throw new Error('Redis returned an invalid response');
    return values.map((value) => value.result);
}
module.exports = { redisPipeline };
