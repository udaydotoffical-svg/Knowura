window.Lab = (() => {
    const names = { playground: 'AI Playground', lab: 'Virtual Science Lab', history: 'Time Machine', boss: 'Boss Battle', rooms: 'Quiz rooms' };
    let frame, poll;
    function stop() {
        cancelAnimationFrame(frame);
        clearInterval(poll);
    }
    function history(panel, { el, button, field, run, answer }) {
        const input = field('Choose a place and era');
        const story = el('div', '', 'learn-thread');
        const status = el('p', '', 'learn-output');
        const turns = [];
        const go = button('Travel', () => {
            const text = input.value.trim();
            if (!text) return input.focus();
            const messages = [...turns, { role: 'user', content: text }];
            run(panel, go, status, async () => {
                const reply = await answer({ type: 'history' }, messages);
                turns.push(messages.at(-1), { role: 'assistant', content: reply });
                story.append(el('p', text), el('p', reply));
                if (input.value.trim() === text) input.value = '';
                input.placeholder = 'What do you do next?';
                input.setAttribute('aria-label', input.placeholder);
                go.textContent = 'Continue';
                story.lastChild.scrollIntoView({ block: 'nearest' });
                return '';
            });
        });
        panel.append(el('small', 'Historical fiction · Your choices shape the next scene.'), story, input, go, status);
    }

    function simulation(panel, ui, playground) {
        const { el, button, select, field, run, answer } = ui;
        const experiments = [
            { title: 'Free fall', vars: [['Height (m)', 1, 100, 30], ['Gravity (m/s²)', 0.1, 30, 9.8]] },
            { title: 'Projectile motion', vars: [['Speed (m/s)', 1, 40, 22], ['Angle (°)', 1, 89, 45]] },
            { title: 'Series circuit', vars: [['Voltage (V)', 0, 12, 5], ['Resistance (Ω)', 100, 2000, 330]] }
        ];
        const mode = select('Experiment', experiments.map(e => e.title));
        const controls = el('div', '', 'learn-panel');
        const screen = el('canvas');
        screen.width = 720;
        screen.height = 360;
        screen.style.touchAction = 'auto';
        const ctx = screen.getContext('2d');
        const result = el('strong');
        const sliders = [];
        let start = 0;
        function plot(t = 0) {
            const [a, b] = sliders.map(s => Number(s.value));
            ctx.clearRect(0, 0, 720, 360);
            ctx.lineWidth = 5;
            ctx.strokeStyle = getComputedStyle(panel).getPropertyValue('--cyan');
            ctx.fillStyle = '#ff9847';
            ctx.beginPath();
            let duration = 0;
            if (mode.selectedIndex === 0) {
                duration = Math.sqrt(2 * a / b);
                const distance = Math.min(a, b * t * t / 2);
                ctx.moveTo(70, 326); ctx.lineTo(650, 326); ctx.stroke();
                ctx.beginPath(); ctx.arc(360, 26 + 280 * distance / a, 19, 0, Math.PI * 2); ctx.fill();
                result.textContent = 'Fall time ' + duration.toFixed(2) + ' s · Impact speed ' + (b * duration).toFixed(2) + ' m/s';
            } else if (mode.selectedIndex === 1) {
                const angle = b * Math.PI / 180;
                const vx = a * Math.cos(angle), vy = a * Math.sin(angle);
                duration = 2 * vy / 9.81;
                const scale = Math.min(650 / (vx * duration), 278 / (vy * vy / 19.62));
                const xy = time => [30 + scale * vx * time, 320 - scale * (vy * time - 4.905 * time * time)];
                for (let i = 0; i <= 100; i++) ctx.lineTo(...xy(i * duration / 100));
                ctx.stroke(); ctx.beginPath(); ctx.arc(...xy(Math.min(t, duration)), 15, 0, 2 * Math.PI); ctx.fill();
                result.textContent = 'Range ' + (duration * vx).toFixed(2) + ' m · Flight ' + duration.toFixed(2) + ' s';
            } else {
                ctx.moveTo(130, 145); ctx.lineTo(130, 78); ctx.lineTo(274, 78);
                for (let i = 0; i < 10; i++) ctx.lineTo(280 + i * 17, i % 2 ? 98 : 58);
                ctx.lineTo(450, 78); ctx.lineTo(590, 78); ctx.lineTo(590, 285);
                ctx.lineTo(130, 285); ctx.lineTo(130, 177);
                ctx.moveTo(80, 145); ctx.lineTo(180, 145); ctx.moveTo(101, 177); ctx.lineTo(159, 177); ctx.stroke();
                ctx.font = 'bold 30px sans-serif'; ctx.fillText(a + ' V', 200, 173); ctx.fillText(b + ' Ω', 303, 153);
                result.textContent = 'I = V / R · ' + (1000 * a / b).toFixed(2) + ' mA · ' + (1000 * a * a / b).toFixed(2) + ' mW';
            }
            return duration;
        }
        function reset(values = []) {
            cancelAnimationFrame(frame);
            controls.replaceChildren();
            sliders.length = 0;
            experiments[mode.selectedIndex].vars.forEach(([title, min, max, initial], i) => {
                const input = el('input');
                input.type = 'range'; input.min = min; input.max = max; input.step = min < 1 ? 0.1 : 1;
                input.value = Number.isFinite(values[i]) ? values[i] : initial;
                const label = el('label');
                const caption = el('span', title + ' · ' + input.value);
                label.append(caption, input);
                input.oninput = () => {
                    cancelAnimationFrame(frame);
                    caption.textContent = title + ' · ' + input.value;
                    plot();
                };
                controls.append(label);
                sliders.push(input);
            });
            play.hidden = mode.selectedIndex === 2;
            plot();
        }
        const play = button('Run simulation', () => {
            cancelAnimationFrame(frame);
            start = performance.now();
            function tick(now) {
                const elapsed = (now - start) / 1000;
                if (elapsed < plot(elapsed)) frame = requestAnimationFrame(tick);
            }
            frame = requestAnimationFrame(tick);
        });
        mode.onchange = () => reset();
        if (playground) {
            const prompt = field('Try “Drop a ball from 20 metres on the Moon”');
            const status = el('p', '', 'learn-output');
            const generate = button('Create experiment', () => {
                if (!prompt.value.trim()) return prompt.focus();
                run(panel, generate, status, async () => {
                    const data = await answer({ type: 'experiment' }, [{ role: 'user', content: prompt.value }]);
                    const spec = JSON.parse(data.replace(/^```(?:json)?\s*|\s*```$/g, ''));
                    if (!Number.isInteger(spec.mode) || !experiments[spec.mode] || !Array.isArray(spec.values)) throw new Error();
                    mode.selectedIndex = spec.mode;
                    reset(spec.values);
                    return String(spec.explanation || '');
                });
            });
            panel.append(prompt, generate, status);
        }
        panel.append(mode, screen, result, controls, play, el('small', 'Ideal models with automatic scaling. Motion excludes air resistance.'));
        reset();
    }

    async function makeQuiz(topic) {
        const data = await requestLearningFeature(null, [{ role: 'user', content: 'Create a 5-question interactive multiple choice quiz on ' + topic }]);
        if (data.study?.type !== 'quiz' || !data.study.questions.length) throw new Error();
        return data.study.questions.slice(0, 5);
    }
    function battle(panel, { el, field, button, run }) {
        const topic = field('Battle topic');
        const status = el('p');
        const start = button('Challenge the Comet Crab', () => {
            if (!topic.value.trim()) return topic.focus();
            run(panel, start, status, async () => {
                const questions = await makeQuiz(topic.value);
                const crab = el('div', '◖ ◉  ◉ ◗', 'comet-crab');
                const turn = el('div', '', 'learn-panel');
                const health = el('progress');
                health.max = questions.length;
                let hp = questions.length, lives = 3, i = 0;
                panel.replaceChildren(panel.firstChild, crab, health, turn);
                function round() {
                    health.value = hp;
                    turn.replaceChildren();
                    if (!hp || !lives) {
                        turn.append(el('strong', hp ? 'Out of shields. Try another round.' : 'You defeated the Comet Crab!'),
                            button('Play again', () => Learn.open('boss')));
                        if (!hp) markStudyDay();
                        return;
                    }
                    const q = questions[i++];
                    turn.append(el('strong', 'Shields ' + lives + ' · Crab health ' + hp), el('p', q.question));
                    q.options.forEach((label, index) => turn.append(button(label, () => {
                        const hit = index === q.answer;
                        if (hit) hp--;
                        else { lives--; questions.push(q); weakAdd(q); }
                        health.value = hp;
                        turn.replaceChildren(el('strong', hit ? 'Direct hit!' : 'Answer · ' + q.options[q.answer]),
                            el('p', q.explanation), button('Continue', round));
                    })));
                }
                round();
                return '';
            });
        });
        panel.append(topic, start, status);
    }

    function rooms(panel, { el, field, button, run }) {
        const topic = field('Quiz topic');
        const code = field('Room code');
        const status = el('p');
        const player = crypto.randomUUID();
        async function request(payload) {
            const res = await fetch('/.netlify/functions/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, player }) });
            if (!res.ok) throw new Error();
            return res.json();
        }
        async function join(room) {
            if (!panel.isConnected) return '';
            stop();
            const turn = el('div', '', 'learn-panel');
            const scores = el('div', '', 'learn-thread');
            panel.replaceChildren(panel.firstChild, el('strong', 'Room ' + room.code + ' · ' + room.me), turn, scores);
            let previous = -1;
            function show(state) {
                if (state.index < previous) return;
                scores.replaceChildren(...state.scores.map(s => el('p', s.name + ' · ' + s.score + ' / ' + state.total)));
                if (state.index === previous) return;
                previous = state.index;
                turn.replaceChildren();
                if (!state.question) {
                    turn.append(el('strong', 'Finished · Waiting for final scores'));
                    markStudyDay();
                    return;
                }
                turn.append(el('p', state.question.question));
                state.question.options.forEach((option, choice) => {
                    const pick = button(option, async () => {
                        const buttons = turn.querySelectorAll('button');
                        buttons.forEach(b => b.disabled = true);
                        try { show(await request({ code: room.code, choice, index: state.index })); }
                        catch { buttons.forEach(b => b.disabled = false); kwSay('Try submitting again'); }
                    });
                    turn.append(pick);
                });
            }
            show(room);
            const timer = setInterval(async () => {
                try { show(await request({ code: room.code })); }
                catch { clearInterval(timer); scores.textContent = 'Room unavailable or expired.'; }
            }, 6000);
            poll = timer;
            return '';
        }
        const create = button('Host a quiz', () => {
            if (!topic.value.trim()) return topic.focus();
            run(panel, create, status, async () => join(await request({ questions: await makeQuiz(topic.value) })));
        });
        const enter = button('Join room', () => run(panel, enter, status, async () => join(await request({ code: code.value.trim().toUpperCase() }))));
        panel.append(el('small', 'Share a code with friends. Rooms expire after 30 minutes.'), topic, create, code, enter, status);
    }
    function render(name, panel, ui) {
        if (name === 'boss') battle(panel, ui);
        else if (name === 'rooms') rooms(panel, ui);
        else if (name === 'history') history(panel, ui);
        else simulation(panel, ui, name === 'playground');
    }
    return { names, render, stop };
})();
