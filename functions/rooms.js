const crypto = require('node:crypto');
const { guard, json, readJson } = require('./_lib/_util');
const { requestLimit } = require('./_lib/_limits');
const { redisPipeline } = require('./_lib/_pipeline');
const { sanitizeStudy } = require('./_lib/_study');

// Join and advance atomically. Only the next unanswered index can change the score.
const advance = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local room = cjson.decode(raw)
local mine
for _, p in ipairs(room.players) do
    if p.id == ARGV[1] then mine = p end
end
local changed = false
if not mine then
    if #room.players >= 16 then return nil end
    mine = {id=ARGV[1], name='Player ' .. (#room.players + 1), score=0, index=0}
    table.insert(room.players, mine)
    changed = true
end
local q = room.questions[mine.index + 1]
local choice = tonumber(ARGV[3])
if q and mine.index == tonumber(ARGV[2]) and choice >= 0 and choice < #q.options then
    if choice == q.answer then mine.score = mine.score + 1 end
    mine.index = mine.index + 1
    changed = true
end
if changed then redis.call('SET', KEYS[1], cjson.encode(room), 'KEEPTTL') end
return cjson.encode(room)`;

exports.handler = async event => {
    const early = guard(event);
    if (early) return early;
    const { body, error } = readJson(event, 16384, { allowEmpty: false });
    if (error) return error;
    if (typeof body.player !== 'string' || !/^[0-9a-f-]{36}$/.test(body.player)) return json(400, {});
    try {
        const hosting = Array.isArray(body.questions);
        const limited = await requestLimit(event, hosting ? 'room-start' : 'room-play', hosting ? 20 : 1800, 600000, 'Try again later');
        if (limited) return limited;
        let code = body.code;
        const commands = [];
        if (hosting) {
            const quiz = sanitizeStudy('create_quiz', { questions: body.questions.slice(0, 5).map(q => ({
                question: q?.question, options: q?.options, answer_index: q?.answer
            })) });
            if (!quiz) return json(400, {});
            code = crypto.randomBytes(5).toString('hex').toUpperCase();
            commands.push(['SET', 'kw:room:' + code, JSON.stringify({ questions: quiz.questions, players: [] }), 'EX', 1800, 'NX']);
        }
        if (typeof code !== 'string' || !/^[A-F0-9]{10}$/.test(code)) return json(400, {});
        const index = Number.isInteger(body.index) ? body.index : -1;
        const choice = Number.isInteger(body.choice) ? body.choice : -1;
        commands.push(['EVAL', advance, 1, 'kw:room:' + code, body.player, index, choice]);
        const results = await redisPipeline(commands);
        if (!results.at(-1)) return json(404, {});
        const room = JSON.parse(results.at(-1));
        const me = room.players.find(p => p.id === body.player);
        const next = room.questions[me.index];
        const scores = room.players.map(({ name, score }) => ({ name, score })).sort((a, b) => b.score - a.score);
        return json(200, { code, me: me.name, index: me.index, total: room.questions.length, scores,
            question: next ? { question: next.question, options: next.options } : null });
    } catch { return json(503, {}); }
};
