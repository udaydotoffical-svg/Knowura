// ─── MAIN ASK FUNCTION ────────────────────────────────────────────────────

function looksSearchWorthy(text) {
    const explicitTriggers = ["search for", "search the web", "look up", "google", "find information on", "can you search"];
    const contextTriggers = [
        "latest", "current", "today", "recent", "news", "who is", "what is the price",
        "when did", "how much does", "right now", "this year", "2025", "2026", "score", "weather"
    ];
    const lower = text.toLowerCase();
    if (explicitTriggers.some(t => lower.includes(t))) return true;
    if (/\b(electric current|current density|stock solution|weathering|price elasticity)\b/.test(lower)) return false;
    return contextTriggers.some(t => new RegExp('\\b' + t + '\\b').test(lower));
}

// ─── ULTRA THINK MODE ───────────────────────────────────────────────────

function parseThinkCommand(text) {
    const lower = text.toLowerCase();
    // Deliberately explicit phrases only — "think harder"/"deep think" were removed
    // because people say those in normal conversation and it kept switching on by itself.
    const on = ["activate thinking mode", "enable thinking mode", "turn on thinking mode", "activate ultra mode", "enable ultra mode", "turn on ultra mode", "ultra think mode"];
    const off = ["deactivate thinking mode", "disable thinking mode", "turn off thinking mode", "disable ultra mode", "exit thinking mode", "turn off ultra mode", "normal mode"];
    if (off.some(p => lower.includes(p))) return false;
    if (on.some(p => lower.includes(p))) return true;
    return null;
}

function toggleUltraMode() {
    setUltraThinkMode(!ultraThinkMode);
}

// Central place ultraThinkMode ever actually changes, so the one-time activation
// flash (gif + red aura) fires exactly once per off→on transition, from any trigger
// (menu toggle, voice toggle, or the typed/spoken "activate thinking mode" command).
function setUltraThinkMode(value) {
    const turningOn = value && !ultraThinkMode;
    ultraThinkMode = value;
    syncUltraToggles();
    if (turningOn && document.getElementById('livePanel')?.classList.contains('open')) {
        flashOrbOnce(ORB_GIFS.ultra, 1500);
    }
}

function syncUltraToggles() {
    syncEffortUI();
    document.querySelectorAll('.ultra-toggle').forEach(el => el.classList.toggle('active', ultraThinkMode));
    document.getElementById('promptBar')?.classList.toggle('ultra', ultraThinkMode);
    const wrap = document.getElementById('orbWrap');
    const badge = document.getElementById('ultraBadge');
    if (wrap) wrap.classList.toggle('ultra', ultraThinkMode);
    if (badge) badge.style.display = ultraThinkMode ? 'inline-block' : 'none';
}

// ─── MAIN ASK FUNCTION ────────────────────────────────────────────────────
// `providedText` lets Live Voice mode feed a transcript through the same
// pipeline as typed chat. `opts.speak` triggers a spoken reply afterward.

async function ask(providedText, opts = {}) {
    if (currentAskController) return;
    const voiceAttempt = opts.fromVoice ? callAttempt : null;
    const input = document.getElementById('userInput');
    const text = (providedText !== undefined ? providedText : input.value).trim();
    const atts = opts.retry?.atts || ((providedText === undefined && attachCtl) ? attachCtl.ready() : []);
    if (!text && !atts.length) return;
    if (providedText === undefined && attachCtl?.busy()) { window.KnowuraAttach?.toast('Still reading your files, one moment...'); return; }

    // Typed wake word (only meaningful when it's set to work in chat too, and only for typed messages)
    if (providedText === undefined && settings.wakeWord === 'both' && /hey knowura/i.test(text)) {
        input.value = '';
        updateSendBtnUI();
        openLivePanel();
        return;
    }

    const cmd = parseThinkCommand(text);
    if (cmd !== null && cmd !== ultraThinkMode) {
        setUltraThinkMode(cmd);
    }

    if (limitBlocked('message')) { showLimit(limitState); return; } // still counting down: don't send a doomed request
    finishTyping();
    if (performance.now() - lastSendHaptic > 400) haptic('send'); // Enter key / suggestion chips (the send button already buzzed on touch)
    clearReplyTools();
    if (opts.retry) opts.retry.bubble.remove();
    else addBubble((atts.length ? KnowuraAttach.bubbleHTML(atts) : '') + userBubbleHTML(text), 'user', true);
    if (providedText === undefined) { input.value = ''; attachCtl?.take(); updateSendBtnUI(); }
    // Captured now (not later) so a background chat-title generation always
    // targets the chat this message actually landed in, even if the user
    // switches chats before the AI reply comes back.
    const chatIdForTitle = chatStore.activeChatId;

    const savedTurn = getActiveChat()?.messages.at(-1);
    const pendingTurn = opts.retry?.turn || { role: "user", content: atts.length ? KnowuraAttach.build(text, atts).content : text };
    const priorTurns = conversationMessages;
    const isCurrent = () => chatStore.activeChatId === chatIdForTitle && conversationMessages === priorTurns && currentAskController === controller;

    const willSearch = looksSearchWorthy(text);
    const ultraAtSend = ultraThinkMode;
    const thinkStart = performance.now();
    const thinking = addBubble(
        thinkRowHTML({ label: willSearch ? 'Searching the web' : 'Thinking', state: willSearch ? 'searching' : 'composing', ultra: ultraAtSend }),
        'ai', false
    );
    let searchStageTimer = null;
    let thinkTimer = null;
    const timerEl = thinking.querySelector('.think-timer');
    const orbEl = thinking.querySelector('.think-orb');
    mountThinkOrb(orbEl, willSearch ? 'searching' : 'composing');
    thinkTimer = setInterval(() => {
        if (timerEl) timerEl.textContent = fmtThink(Math.floor((performance.now() - thinkStart) / 100));
    }, 100);
    if (willSearch) {
        searchStageTimer = setTimeout(() => {
            const labelEl = thinking.querySelector('.think-label');
            if (labelEl) labelEl.textContent = 'Thinking';
            mountThinkOrb(orbEl, 'composing');
        }, 2500);
    }
    if (opts.fromVoice) {
        setOrbState('thinking');
        setLiveStatus(ultraThinkMode ? 'Ultra thinking…' : 'Thinking…');
        window.KnowuraLiveAvatar?.resetResponseText?.();
    }

    const controller = new AbortController();
    currentAskController = controller;
    setPromptBusy(true);
    const memory = getMemory();
    let streamed = false;
    const contextTurns = KnowuraChat.context(conversationMessages);
    const requestedModel = opts.retry?.model || settings.modelChoice || (availableModels.length ? DEFAULT_MODEL_ID : undefined);

    try {
        if (settings.memoryEnabled) memory.summary = await maybeSummarize() || '';
        if (!isCurrent()) return;
        const res = await fetch("/.netlify/functions/ask-ai", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
            body: JSON.stringify({
                messages: messagesForServer([...contextTurns, pendingTurn]),
                memory,
                ownerToken: ownerToken,
                token: userToken,
                ultraThink: ultraThinkMode,
                model: requestedModel,
                preferBackup: requestedModel === "knowura-aura-1" && Date.now() < auraRetryAt,
                effort: settings.effortLevel,
                studyMode: !!settings.studyMode
            }),
            signal: controller.signal
        });

        if (!res.ok) {
            // surface the server's own reason (rate limit, upstream model error, …)
            const errBody = await res.json().catch(() => null);
            const err = new Error(errBody?.error || `Server error (${res.status})`);
            err.userFacing = true;
            err.retryable = res.status >= 500 || res.status === 429;
            if (errBody?.retryModel === 'openai/gpt-oss-20b') err.retryModel = errBody.retryModel;
            if (errBody?.limitReached) { err.limit = errBody; }
            if (errBody?.blocked) { err.blocked = true; err.unchecked = !!errBody.unchecked; }
            throw err;
        }

        const data = await KnowuraChat.response(res, text => {
            if (!isCurrent() || controller.signal.aborted) return;
            if (searchStageTimer) clearTimeout(searchStageTimer);
            streamed = true;
            thinking.style.whiteSpace = 'pre-wrap';
            thinking.textContent = text;
            const box = document.getElementById('chat-box');
            if (box.scrollHeight - box.scrollTop - box.clientHeight < 130) box.scrollTop = box.scrollHeight;
        });
        if (!isCurrent() || controller.signal.aborted) return;
        thinking.style.whiteSpace = '';
        noteCooldown(data.retryAfterMs);
        pbSyncModel();

        if (searchStageTimer) clearTimeout(searchStageTimer);

        if (data?.choices?.[0]) {
            // Groq's OSS models return reasoning separately (message.reasoning);
            // Qwen instead wraps it inline as a leading <think>...</think> block
            // right inside message.content — strip that out here so it never
            // shows up as raw, un-rendered chain-of-thought text in the reply.
            const rawReply = data.choices[0].message.content;
            const inlineThink = /^\s*<think>([\s\S]*?)<\/think>\s*/i.exec(rawReply || '');
            const reply = inlineThink ? rawReply.slice(inlineThink[0].length) : rawReply;
            const reasoning = data.choices[0].message?.reasoning || (inlineThink ? inlineThink[1].trim() : '');
            const notes = [];
            if (data.fallbackReason) notes.push('Aura busy · Groq backup');
            if (data.model) notes.push(modelLabel(data.model).replace(' · Groq backup', ''));
            if (data.search?.shortened) notes.push('Only supported details shown');
            if (data.historyTrimmed || priorTurns.length > contextTurns.length) notes.push('Older context shortened');
            if (data.choices[0].finish_reason === 'length') notes.push('Length limit reached · ask to continue');
            let html = notes.length ? '<small class="reply-origin">' + escapeHtml(notes.join(' · ')) + '</small>' : '';
            const elapsedDs = Math.floor((performance.now() - thinkStart) / 100);
            const summary = thinkDoneHTML('Thought for', elapsedDs, ultraAtSend) + REASONING_CHEV;
            const body = reasoning ? renderMarkdown(reasoning.length > 6000 ? reasoning.slice(0, 6000) + '\n\n…' : reasoning) : '<p class="reasoning-empty">No thought process was returned for this reply.</p>';
            html += `<details class="reasoning${ultraAtSend ? ' ultra' : ''}"><summary>${summary}</summary>${body}</details>`;
            html += renderMarkdown(reply);
            const backendSearch = data.search && typeof data.search === 'object' ? data.search : {};
            const searchInfo = { ...backendSearch, attempted: backendSearch.attempted === true };
            html += sourcePanelHTML(data.sources, searchInfo);
            if (data.study) html += studyChipHTML(data.study);
            noteUsage(data.usage);
            thinking.innerHTML = html;
            if (savedTurn) delete savedTurn.pending;
            saveActiveChat(thinking.innerHTML, 'ai', { sources: data.sources, search: searchInfo });
            if (data.study && !opts.fromVoice) setTimeout(() => openStudy(data.study), 900); // pop it on screen
            if (opts.fromVoice) window.KnowuraLiveAvatar?.responseTextChunk?.(reply);
            if (!streamed) typeReveal(thinking, { haptics: !opts.fromVoice }); // spoken replies pulse on received text, not while the voice plays

            // First exchange of a chat — quietly generate a real title in the
            // background instead of leaving the instant truncated-message one.
            const titledChat = chatStore.chats.find(c => c.id === chatIdForTitle);
            if (titledChat && titledChat.messages.length === 2) {
                generateChatTitle(chatIdForTitle, text, reply);
            }

            // Add AI reply to conversation window
            conversationMessages.push(pendingTurn, { role: "assistant", content: reply });
            if (conversationMessages.length > 60) conversationMessages.splice(0, conversationMessages.length - 60);

            // Run memory updates in background (non-blocking) — skip entirely if opted out
            if (settings.memoryEnabled) {
                extractFacts(text).catch(() => kwSay("Could not save memory"));
            }

            if (!opts.fromVoice) addReplyTools(thinking, text, reply, atts.length > 0);
            if (opts.fromVoice && (voiceAttempt !== callAttempt || !callActive)) return reply;
            if (opts.speak && data.study) speakReply(Review.beginVoice(data.study));
            else if (opts.speak) speakReply(reply);
            return reply;
        } else {
            throw new Error("Empty response");
        }

    } catch (e) {
        if (searchStageTimer) clearTimeout(searchStageTimer);
        if (!isCurrent() || controller.signal.aborted || e.name === 'AbortError') { thinking.remove(); return; }
        thinking.style.whiteSpace = '';
        if (e.limit) {
            if (opts.retry) {
                thinking.remove();
                renderActiveChat();
                showLimit(e.limit);
                return;
            }
            // Not answered: take the message back out of the chat (and into the box) so nothing is lost, and show the pop-up.
            thinking.remove();
            [...document.querySelectorAll('#chat-box .msg.user')].pop()?.remove();
            const ch = getActiveChat();
            if (ch?.messages.length && ch.messages[ch.messages.length - 1].type === 'user') { ch.messages.pop(); saveChatStore(); }
            if (providedText === undefined) { input.value = text; attachCtl?.restore(atts); updateSendBtnUI(); }
            showLimit(e.limit);
            if (opts.fromVoice) endCall();
            return;
        }
        if (e.blocked) {
            // A message the safety check refused is not kept: not in the model's context, the chat, or the saved copy.
            [...document.querySelectorAll('#chat-box .msg.user')].pop()?.remove();
            const ch = getActiveChat();
            if (ch?.messages.length && ch.messages[ch.messages.length - 1].type === 'user') { ch.messages.pop(); saveChatStore(); }
            if (providedText === undefined) { input.value = text; if (e.unchecked) attachCtl?.restore(atts); updateSendBtnUI(); }
        }
        haptic('error');
        console.error(e);
        const reason = e.userFacing ? escapeHtml(e.message) : 'Couldn\'t reach Knowura. Check your connection and try again.';
        thinking.innerHTML = `<span class="typing" style="color:var(--owner);"><svg class="icon"><use href="#icon-alert"/></svg> ${reason}</span>`;
        if (!e.blocked && !opts.fromVoice && savedTurn?.pending) {
            const actions = document.createElement('div');
            actions.className = 'reply-enhancements';
            const addRetry = (label, model) => {
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.textContent = label;
                retry.onclick = () => {
                    if (currentAskController || chatStore.activeChatId !== chatIdForTitle ||
                        getActiveChat()?.messages.at(-1) !== savedTurn) return;
                    ask(text, { retry: { atts, bubble: thinking, model, turn: pendingTurn } });
                };
                actions.append(retry);
            };
            if (e.retryModel) addRetry('Use Groq for this reply', e.retryModel);
            addRetry('Retry with selected model');
            thinking.after(actions);
        }
        if (opts.fromVoice) {
            if (typeof callActive !== 'undefined' && callActive) {
                setLiveStatus('Something went wrong');
                enterListeningState();
            } else {
                setOrbState('idle');
            }
        }
    } finally {
        clearInterval(thinkTimer);
        if (currentAskController === controller) {
            currentAskController = null;
            setPromptBusy(false);
        }
    }
}
