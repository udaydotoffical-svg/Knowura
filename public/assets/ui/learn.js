window.Learn = (() => {
    const tools = { canvas: 'Interactive Canvas', debate: 'Debate', explain: 'Explain like I’m…', galaxy: 'Knowledge Galaxy', wrapped: 'Knowura Wrapped' };
    Object.assign(tools, Studio.names, Lab.names);
    let current;
    const el = (tag, text, cls) => studyEl(tag, cls, text);
    function button(label, fn) {
        const b = el('button', label, 'btn-ui');
        b.type = 'button';
        b.onclick = fn;
        return b;
    }
    function row(...controls) {
        const wrap = el('div', undefined, 'study-actions');
        wrap.append(...controls);
        return wrap;
    }
    function field(label, value = '') {
        const input = el('textarea', undefined, 'review-field');
        input.rows = 2;
        input.maxLength = 2000;
        input.placeholder = label;
        input.setAttribute('aria-label', label);
        input.value = value.slice(0, input.maxLength);
        return input;
    }
    function select(label, items) {
        const input = el('select', undefined, 'review-field');
        input.setAttribute('aria-label', label);
        for (const item of items) input.add(new Option(item, item));
        return input;
    }
    function open(name, topic = '', context = '') {
        closeSidebarMobile();
        closeStudy();
        const body = document.getElementById('studyBody');
        const panel = current = el('div', undefined, 'learn-panel');
        document.getElementById('studyKind').textContent = 'Learn';
        document.getElementById('studyTitle').textContent = tools[name] || 'Learning tools';
        document.getElementById('studyOverlay').classList.add('open');
        setStudyProgress(0);
        body.append(panel);
        if (name) panel.append(button('← All tools', () => open()));
        if (name === 'canvas') canvas(panel, topic, context);
        else if (name === 'debate') debate(panel);
        else if (name === 'explain') explain(panel, topic, context);
        else if (name === 'galaxy') galaxy(panel);
        else if (name === 'wrapped') wrapped(panel);
        else if (Object.hasOwn(Studio.names, name)) Studio.render(name, panel, { el, button, field, row, select, answer, run });
        else if (Object.hasOwn(Lab.names, name)) Lab.render(name, panel, { el, button, field, row, select, answer, run });
        else for (const [key, label] of Object.entries(tools)) panel.append(button(label, () => open(key)));
        if (!name) panel.classList.add('tool-grid');
        body.scrollTop = 0;
    }

    function launchWidget() {
        const url = new URL(location.href);
        const tool = url.searchParams.get('learn');
        if (!Object.hasOwn(tools, tool) && tool !== 'review') return;
        url.searchParams.delete('learn');
        history.replaceState(null, '', url);
        if (tool === 'review') Review.open();
        else open(tool);
    }

    function replyActions(container, question, reply) {
        container.append(button('ELI5', () => open('explain', question, reply)),
            button('Canvas', () => open('canvas', question, reply)));
    }

    async function run(panel, control, output, task) {
        if (control.disabled) return;
        control.disabled = true;
        output.textContent = 'Thinking…';
        try {
            const result = await task();
            if (panel === current) output.textContent = result;
        } catch {
            output.textContent = 'Could not get a response. Try again.';
        } finally {
            control.disabled = false;
        }
    }
    async function answer(feature, messages) {
        const data = await requestLearningFeature(feature, messages);
        const text = data.choices[0].message.content?.trim();
        if (!text) throw new Error('Empty answer');
        return text;
    }
    function explain(panel, topic, context) {
        const input = field('What should I explain?', topic);
        const level = select('Explanation level', ['5', '10', '15']);
        const output = el('p', '', 'learn-output');
        output.setAttribute('role', 'status');
        const send = button('Explain', () => {
            if (!input.value.trim()) return input.focus();
            const content = input.value + (context && topic === input.value ? '\nPrevious answer: ' + context.slice(0, 3500) : '');
            run(panel, send, output, () => answer({ type: 'explain', level: Number(level.value) }, [{ role: 'user', content }]));
        });
        panel.append(input, el('strong', 'Explain like I’m…'), level, send, output);
    }

    function debate(panel) {
        const topic = field('Debate topic, e.g. Schools should start later');
        const position = select('Your position', ['I support this', 'I oppose this']);
        const argument = field('Make your case');
        const thread = el('div', undefined, 'learn-thread');
        const status = el('p', '', 'learn-output');
        status.setAttribute('role', 'status');
        const turns = [];
        const send = button('Submit argument', () => submit(false));
        const finish = button('Get feedback', () => submit(true));
        finish.disabled = true;
        const actions = row(send, finish);
        panel.append(topic, position, thread, argument, actions, status);
        async function submit(end) {
            if (!topic.value.trim()) return topic.focus();
            if (!end && !argument.value.trim()) return argument.focus();
            const point = argument.value.trim();
            const prefix = turns.length ? '' : topic.value + '\n' + position.value + '. ';
            const messages = [...turns, { role: 'user', content: end ? 'Give feedback on my arguments.' : prefix + point }];
            topic.disabled = position.disabled = argument.disabled = finish.disabled = true;
            await run(panel, send, status, async () => {
                const reply = await answer({ type: 'debate', finish: end }, messages);
                if (panel !== current) return '';
                if (end) {
                    actions.remove();
                    argument.remove();
                    panel.append(button('New debate', () => open('debate')));
                } else {
                    turns.push(messages.at(-1), { role: 'assistant', content: reply });
                    thread.append(el('p', 'You · ' + point));
                    argument.value = '';
                }
                thread.append(el('p', (end ? 'Feedback · ' : 'Knowura · ') + reply));
                thread.lastChild.scrollIntoView({ block: 'nearest' });
                return '';
            });
            topic.disabled = position.disabled = turns.length > 0;
            argument.disabled = false;
            finish.disabled = !turns.length;
        }
    }

    function canvas(panel, topic, context) {
        const input = field('What should I draw?', topic);
        const board = el('canvas');
        board.width = 960;
        board.height = 620;
        board.setAttribute('aria-label', 'Drawing board. Drag to annotate the diagram.');
        const ctx = board.getContext('2d');
        const status = el('p', '', 'learn-output');
        status.setAttribute('role', 'status');
        const previous = button('Previous', () => { step--; paint(); });
        const next = button('Next', () => { step++; paint(); });
        const caption = el('p', '', 'learn-output');
        const strokes = [];
        let nodes = [], step = 0, drawing;
        function paint() {
            ctx.clearRect(0, 0, board.width, board.height);
            const style = getComputedStyle(panel);
            const ink = style.getPropertyValue('--text');
            const accent = style.getPropertyValue('--cyan');
            ctx.lineWidth = 5;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = 'bold 35px sans-serif';
            nodes.forEach((node, index) => {
                const y = 24 + index * 150;
                ctx.strokeStyle = ctx.fillStyle = index === step ? accent : ink;
                ctx.strokeRect(70, y, 820, 96);
                const label = node.label;
                const split = label.length > 38 ? label.lastIndexOf(' ', 38) : -1;
                const lines = split > 0 ? [label.slice(0, split), label.slice(split + 1)] : [label];
                lines.forEach((line, i) => ctx.fillText(line, 480, y + 48 + 40 * (i - (lines.length - 1) / 2), 780));
                if (index < nodes.length - 1) ctx.fillText('↓', 480, y + 123);
            });
            previous.disabled = step <= 0;
            next.disabled = step >= nodes.length - 1;
            caption.textContent = nodes.length ? (step + 1) + ' / ' + nodes.length + ' · ' + nodes[step].detail : 'Draw directly on the board or generate a diagram.';
            ctx.strokeStyle = '#ff8047';
            ctx.lineCap = 'round';
            for (const stroke of strokes) {
                ctx.beginPath();
                for (const point of stroke) ctx.lineTo(...point);
                ctx.stroke();
            }
        }
        function point(event) {
            const rect = board.getBoundingClientRect();
            return [(event.clientX - rect.left) * board.width / rect.width, (event.clientY - rect.top) * board.height / rect.height];
        }
        board.onpointerdown = event => {
            if (!event.isPrimary) return;
            board.setPointerCapture(event.pointerId);
            drawing = [point(event)];
            strokes.push(drawing);
        };
        board.onpointermove = event => {
            if (!drawing || !event.isPrimary) return;
            drawing.push(point(event));
            paint();
        };
        board.onlostpointercapture = () => { drawing = null; };
        const generate = button('Draw diagram', () => {
            if (!input.value.trim()) return input.focus();
            run(panel, generate, status, async () => {
                const content = input.value + (topic === input.value && context ? '\n' + context.slice(0, 1800) : '');
                const result = await requestLearningFeature({ type: 'visual' }, [{ role: 'user', content }]);
                if (!result.visual?.nodes?.length) throw new Error('Missing diagram');
                nodes = result.visual.nodes.slice(0, 4);
                step = 0;
                paint();
                return '';
            });
        });
        const split = button('Split with chat', () => {
            const overlay = document.getElementById('studyOverlay');
            const enabled = overlay.classList.toggle('split-canvas');
            document.body.classList.toggle('canvas-open', enabled);
            overlay.setAttribute('aria-modal', String(!enabled));
            split.textContent = enabled ? 'Full canvas' : 'Split with chat';
        });
        panel.append(split, input, generate, status, board, caption, row(previous, next,
            button('Undo', () => { strokes.pop(); paint(); }),
            button('Clear ink', () => { strokes.length = 0; paint(); })));
        paint();
    }

    function historyChats(panel) {
        const chats = incognito ? [] : chatStore.chats.filter(c => c.messages?.length);
        if (!chats.length) panel.append(el('p', 'Start a saved chat to see your learning history here.'));
        return chats;
    }
    function groups(chats) {
        const map = new Map();
        for (const chat of chats) {
            const key = chat.subject?.trim() || 'Other topics';
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(chat);
        }
        return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
    }
    function galaxy(panel) {
        const topics = groups(historyChats(panel));
        if (!topics.length) return;
        const sky = el('canvas', undefined, 'galaxy');
        sky.width = 900;
        sky.height = 540;
        sky.setAttribute('aria-label', 'Drag to rotate. Select a subject below to open its chats.');
        const picker = select('Subject', topics.map(([name]) => name));
        const list = el('div', undefined, 'learn-panel');
        panel.append(sky, el('small', 'Drag to rotate · Tap a planet to explore'), picker, list);
        const ctx = sky.getContext('2d');
        let rotation = 0, planets = [], drag;
        function draw() {
            ctx.clearRect(0, 0, 900, 540);
            ctx.fillStyle = '#b9ccff';
            for (let i = 0; i < 140; i++) ctx.fillRect((i * 281) % 900, (i * i * 11) % 540, 2, 2);
            planets = topics.map(([name, chats], i) => {
                const angle = rotation + i * 2.4;
                const radius = 320 * Math.sqrt((i + 0.5) / topics.length);
                const z = Math.sin(angle) * radius;
                return { name, i, z, x: 450 + Math.cos(angle) * radius, y: 260 + z * 0.59,
                    size: (20 + Math.sqrt(chats.length) * 6) * (1 + z / 950) };
            }).sort((a, b) => a.z - b.z);
            for (const p of planets) {
                ctx.strokeStyle = '#97afff55';
                ctx.beginPath();
                ctx.moveTo(450, 260);
                ctx.lineTo(p.x, p.y);
                ctx.stroke();
            }
            for (const p of planets) {
                const color = ctx.createRadialGradient(p.x - p.size / 3, p.y - p.size / 3, 0, p.x, p.y, p.size);
                color.addColorStop(0, '#fff');
                color.addColorStop(0.45, 'hsl(' + (185 + p.i * 53) + ',90%,65%)');
                color.addColorStop(1, '#44368f');
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size, 0, 2 * Math.PI);
                ctx.fill();
                if (p.i === picker.selectedIndex) {
                    ctx.strokeStyle = '#fff';
                    ctx.lineWidth = 4;
                    ctx.stroke();
                }
            }
            const selected = planets.find(p => p.i === picker.selectedIndex);
            ctx.fillStyle = '#fff';
            ctx.textAlign = 'center';
            ctx.font = 'bold 32px sans-serif';
            ctx.fillText(selected.name, Math.max(200, Math.min(700, selected.x)), Math.min(528, selected.y + selected.size + 34), 390);
        }
        function show() {
            list.replaceChildren();
            for (const chat of topics[picker.selectedIndex][1]) {
                list.append(button(chat.title, () => { closeStudy(); switchChat(chat.id); }));
            }
            draw();
        }
        picker.onchange = show;
        sky.onpointerdown = e => {
            sky.setPointerCapture(e.pointerId);
            drag = { start: e.clientX, angle: rotation };
        };
        sky.onpointermove = e => {
            if (!drag) return;
            rotation = drag.angle + (e.clientX - drag.start) / 100;
            draw();
        };
        sky.onpointerup = e => {
            if (!drag || Math.abs(e.clientX - drag.start) > 5) return;
            const rect = sky.getBoundingClientRect();
            const x = (e.clientX - rect.left) * 900 / rect.width;
            const y = (e.clientY - rect.top) * 540 / rect.height;
            const hit = [...planets].reverse().find(p => Math.hypot(p.x - x, p.y - y) <= p.size + 14);
            if (hit) { picker.selectedIndex = hit.i; show(); }
        };
        sky.onlostpointercapture = () => { drag = null; };
        show();
    }

    function wrapped(panel) {
        const chats = historyChats(panel);
        if (!chats.length) return;
        const yearOf = chat => new Date(chat.createdAt || chat.updatedAt).getFullYear();
        const years = [...new Set(chats.map(yearOf).filter(Number.isFinite))].sort((a, b) => b - a);
        if (!years.length) return panel.append(el('p', 'These chats have no saved dates.'));
        const year = select('Year', years);
        const stats = el('div', undefined, 'learn-panel');
        panel.append(year, stats, el('small', 'Based on saved chats grouped by the year each chat started.'));
        year.onchange = () => {
            const saved = chats.filter(c => yearOf(c) === Number(year.value));
            const subjects = groups(saved);
            const prompts = saved.flatMap(c => c.messages).filter(m => m.type === 'user').length;
            stats.replaceChildren();
            for (const [value, label] of [[subjects[0][0], 'Most explored subject'], [prompts, 'Messages you sent'], [saved.length, 'Conversations'], [subjects.length, 'Subject groups']]) {
                const tile = el('div', undefined, 'learn-stat');
                tile.append(el('b', String(value)), label);
                stats.append(tile);
            }
            const longest = saved.sort((a, b) => b.messages.length - a.messages.length)[0];
            stats.append(el('strong', 'Your longest conversation'), button(longest.title, () => { closeStudy(); switchChat(longest.id); }));
        };
        year.onchange();
    }
    return { open, replyActions, launchWidget, cancel() { current = null; } };
})();
