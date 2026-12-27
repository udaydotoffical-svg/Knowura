window.Studio = (() => {
    const names = { notebook: 'AI Notebook', research: 'Deep Research', guide: 'Study guides', memory: 'Memory manager', customize: 'Personalize' };
    const key = () => 'kw_notebooks:' + (userSub || 'guest');
    const books = () => incognito ? [] : kwStore.get(key(), []);
    let index = new Map();
    function orderedChats() {
        index = new Map();
        for (const book of books()) {
            for (const id of book.ids) index.set(id, { name: book.name, pin: book.pins.includes(id) });
        }
        return [...chatStore.chats].sort((a, b) =>
            Number(!!index.get(b.id)?.pin) - Number(!!index.get(a.id)?.pin) || b.updatedAt - a.updatedAt);
    }
    function label(chat) {
        const meta = index.get(chat.id);
        return meta ? (meta.pin ? '★ ' : '') + meta.name + ' · ' + chat.title : chat.title;
    }
    function bodyText(chat) {
        return chat.messages.map(m => {
            const doc = new DOMParser().parseFromString(safeHtml(m.text), 'text/html');
            doc.querySelectorAll('.reasoning,script,style').forEach(node => node.remove());
            return doc.body.textContent.trim();
        }).join('\n');
    }
    function download(name, text) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
        link.download = name + '.md';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    function notebook(panel, ui) {
        const { el, button, field, select, row, run, answer } = ui;
        const library = books();
        const name = field('New subject folder');
        const area = el('div', '', 'learn-panel');
        const picker = select('Notebook', library.map(b => b.name));
        function save() {
            try { localStorage.setItem(key(), JSON.stringify(library)); }
            catch { showAlert('Storage is full. Try shorter notes.'); return false; }
            renderChatList();
            return true;
        }
        function renderBook() {
            area.replaceChildren();
            const book = library[picker.selectedIndex];
            if (!book) return;
            const notes = field('Notes and PDF text', '');
            notes.maxLength = 50000;
            notes.rows = 6;
            notes.value = book.notes;
            const pdf = el('input');
            pdf.type = 'file';
            pdf.accept = 'application/pdf,text/plain';
            pdf.setAttribute('aria-label', 'Import PDF or text');
            const info = el('small', 'Stored on this device. Save after importing.');
            pdf.onchange = async () => {
                const file = pdf.files[0];
                if (!file) return;
                try {
                    const item = await KnowuraAttach.process(file);
                    if (!item.text) throw new Error();
                    const combined = notes.value + '\n# ' + file.name + '\n' + item.text;
                    notes.value = combined.slice(0, notes.maxLength);
                    info.textContent = combined.length > notes.maxLength || item.truncated ? 'Import truncated. Check the notes before saving.' : 'Imported. Save to keep these notes.';
                } catch { info.textContent = 'Choose a readable text PDF or text file.'; }
            };
            const chats = chatStore.chats.filter(chat => chat.messages.length);
            const chatPicker = select('Conversation', chats.map(c => c.title));
            const linked = el('div', '', 'learn-panel');
            function refresh() {
                linked.replaceChildren();
                for (const c of chats.filter(c => book.ids.includes(c.id))) {
                    linked.append(row(button(c.title, () => { closeStudy(); switchChat(c.id); }),
                        button(book.pins.includes(c.id) ? 'Unpin' : 'Pin', () => {
                            book.pins = book.pins.includes(c.id) ? book.pins.filter(id => id !== c.id) : [...book.pins, c.id];
                            save(); refresh();
                        }), button('Remove', () => {
                            book.ids = book.ids.filter(id => id !== c.id);
                            book.pins = book.pins.filter(id => id !== c.id);
                            save(); refresh();
                        })));
                }
            }
            area.append(notes, pdf, info, row(button('Save notes', () => {
                book.notes = notes.value;
                if (save()) info.textContent = 'Saved on this device.';
            }), button('Delete folder', async () => {
                if (!await showConfirm('Delete the notebook and its notes? Conversations stay in chat history.')) return;
                library.splice(library.indexOf(book), 1);
                if (save()) Learn.open('notebook');
            })));
            if (chats.length) area.append(chatPicker, button('Move chat to folder', () => {
                const id = chats[chatPicker.selectedIndex].id;
                for (const other of library) {
                    other.ids = other.ids.filter(value => value !== id);
                    other.pins = other.pins.filter(value => value !== id);
                }
                book.ids.push(id);
                save(); refresh();
            }), linked);
            refresh();
            const question = field('Ask about these notes and linked chats');
            const output = el('p', '', 'learn-output');
            const askBook = button('Ask notebook', () => {
                if (!question.value.trim()) return question.focus();
                const text = [notes.value, ...chats.filter(c => book.ids.includes(c.id)).map(c => '# ' + c.title + '\n' + bodyText(c))].join('\n');
                if (!text.trim()) { output.textContent = 'Add notes or a chat first.'; return; }
                run(panel, askBook, output, () => answer({ type: 'notebook' }, [{ role: 'user', content: question.value + '\n\n[Attached notebook]\n' + text.slice(0, 60000) }]));
            });
            area.append(question, askBook, output);
        }
        picker.onchange = renderBook;
        const create = button('Create folder', () => {
            const title = name.value.trim().slice(0, 50);
            if (!title) return name.focus();
            if (!library.some(b => b.name === title)) {
                library.push({ name: title, notes: '', ids: [], pins: [] });
                if (!save()) return;
                picker.add(new Option(title, title));
            }
            name.value = '';
            picker.hidden = false;
            picker.value = title;
            renderBook();
        });
        picker.hidden = !library.length;
        panel.append(name, create, picker, area);
        renderBook();
    }

    function memory(panel, { el, field, button }) {
        if (!settings.memoryEnabled) return panel.append(el('p', 'Enable memory in Settings to manage saved facts.'));
        const mem = getMemory();
        const summary = field('Conversation summary');
        summary.maxLength = 8000;
        summary.value = mem.summary;
        const facts = el('div', '', 'learn-panel');
        const status = el('small', '');
        const add = value => {
            const entry = el('div', '', 'review-row');
            entry.append(field('Remembered fact', value), button('Remove', () => entry.remove()));
            facts.append(entry);
        };
        mem.facts.forEach(add);
        panel.append(el('strong', 'Summary'), summary, el('strong', 'Facts'), facts, button('Add fact', () => add('')), button('Save memory', () => {
            const updated = { summary: summary.value.trim(), facts: [...facts.querySelectorAll('textarea')].map(t => t.value.trim()).filter(Boolean) };
            if (isCloudUser()) { cloudMemory = updated; scheduleCloudSave(); }
            else {
                localStorage.setItem('knowura_facts', JSON.stringify(updated.facts));
                localStorage.setItem('knowura_summary', updated.summary);
            }
            updateBadge();
            status.textContent = 'Memory updated.';
        }), status);
    }

    function report(panel, { el, field, button, run }, research) {
        const input = field(research ? 'Research question' : 'Topic or notes');
        input.maxLength = research ? 300 : 20000;
        if (!research && getActiveChat()) input.value = bodyText(getActiveChat()).slice(-20000);
        const output = el('div', '', 'learn-output');
        const links = el('div', '', 'learn-panel');
        let documentText;
        const exportFile = button('Download Markdown', () => download(research ? 'research' : 'study-guide', documentText));
        exportFile.hidden = true;
        const submit = button(research ? 'Research' : 'Build guide', () => {
            if (!input.value.trim()) return input.focus();
            exportFile.hidden = true;
            links.replaceChildren();
            run(panel, submit, output, async () => {
                const content = input.value.trim();
                const result = await requestLearningFeature({ type: research ? 'research' : 'guide' }, [{ role: 'user', content }]);
                const text = result.choices[0].message.content;
                if (research && !result.search?.verified) return text;
                documentText = text;
                for (const [i, source] of (result.sources || []).entries()) {
                    if (!/^https?:\/\//i.test(source.url)) continue;
                    const link = el('a', '[' + (i + 1) + '] ' + source.title);
                    link.href = source.url;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    links.append(link);
                    documentText += '\n\n' + link.textContent + ' ' + source.url;
                }
                exportFile.hidden = false;
                return text;
            });
        });
        panel.append(input, submit, output, links, exportFile);
    }

    function apply() {
        const root = document.documentElement;
        if (/^#[\da-f]{6}$/i.test(settings.accent || '')) root.style.setProperty('--cyan', settings.accent);
        else root.style.removeProperty('--cyan');
        root.dataset.sky = settings.sky || '';
        root.classList.toggle('sphere-mode', !!settings.sphere);
    }
    async function weather(city) {
        const response = await fetch('/.netlify/functions/weather', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ city })
        });
        const result = await response.json();
        if (!response.ok || !result.sky) throw new Error();
        if (settings.city !== city) return;
        settings.sky = result.sky;
        settings.weatherTime = Date.now();
        settings.weatherPlace = result.place;
        saveSettings();
        apply();
    }
    function customize(panel, { el, button, select, field }) {
        const role = select('AI personality', ['Default', 'Professor', 'Friendly tutor', 'Scientist', 'Interviewer']);
        role.value = settings.personality || 'Default';
        role.onchange = () => { settings.personality = role.value; saveSettings(); };
        const color = el('input');
        color.type = 'color';
        color.setAttribute('aria-label', 'Accent color');
        color.value = settings.accent || '#22e5ff';
        color.onchange = () => { settings.accent = color.value; saveSettings(); apply(); };
        const city = field('City for live weather', settings.city || '');
        const info = el('small', settings.weatherPlace || 'Your city is sent to Open-Meteo for weather.');
        const credit = el('a', 'Weather by Open-Meteo');
        credit.href = 'https://open-meteo.com/';
        credit.target = '_blank';
        credit.rel = 'noopener';
        panel.append(el('strong', 'Chat personality'), role, el('strong', 'Accent color'), color,
            button('Reset accent', () => { delete settings.accent; color.value = '#22e5ff'; saveSettings(); apply(); }),
            button('Switch voice orb', orb), el('strong', 'Weather background'), city, info,
            button('Use city', async () => {
                const next = city.value.trim().slice(0, 80);
                if (!next) return city.focus();
                settings.city = next;
                try { await weather(next); info.textContent = settings.weatherPlace + ' · ' + settings.sky; }
                catch { info.textContent = 'Could not load weather. Check the city and retry.'; }
            }), button('Turn off weather', () => {
                settings.city = settings.sky = settings.weatherPlace = city.value = '';
                info.textContent = 'Weather off';
                saveSettings(); apply();
            }), credit);
    }
    function orb() {
        settings.sphere = !settings.sphere;
        saveSettings();
        apply();
        kwSay(settings.sphere ? 'Interactive orb' : 'Classic avatar');
    }
    function restore() {
        apply();
        if (settings.city && Date.now() - (settings.weatherTime || 0) > 1800000) weather(settings.city).catch(() => {});
        const wrap = document.getElementById('orbWrap');
        if (!wrap.querySelector('.voice-sphere')) {
            const sphere = document.createElement('div');
            sphere.className = 'voice-sphere';
            for (let i = 0; i < 16; i++) {
                const ring = document.createElement('i');
                ring.style.transform = 'rotateY(' + i * 11.25 + 'deg)';
                sphere.append(ring);
            }
            sphere.onpointermove = e => {
                const box = wrap.getBoundingClientRect();
                sphere.style.transform = 'rotateX(' + (e.clientY - box.top - box.height / 2) + 'deg) rotateY(' + (e.clientX - box.left - box.width / 2) + 'deg)';
            };
            wrap.append(sphere);
        }
        receiveShare();
    }
    async function receiveShare() {
        const url = new URL(location.href);
        const id = url.searchParams.get('shared');
        if (!id || !/^[a-f0-9-]{36}$/.test(id)) return;
        url.searchParams.delete('shared');
        history.replaceState(null, '', url);
        try {
            const cache = await caches.open('kw-inbox');
            const path = '/share/' + id;
            const response = await cache.match(path);
            if (!response) throw new Error();
            await cache.delete(path);
            if (Date.now() - Number(response.headers.get('saved')) > 600000) throw new Error();
            const form = await response.formData();
            initAttachments();
            const input = document.getElementById('userInput');
            input.value = [input.value, form.get('title'), form.get('text'), form.get('url')].filter(Boolean).join('\n');
            await attachCtl.add(form.getAll('files'));
            updateSendBtnUI();
        } catch { showAlert('Could not import shared items. Try sharing again.'); }
    }
    function close() {
        document.body.classList.remove('canvas-open');
        const overlay = document.getElementById('studyOverlay');
        overlay.classList.remove('split-canvas');
        overlay.setAttribute('aria-modal', 'true');
        Lab.stop();
    }
    function render(name, panel, ui) {
        if (incognito && ['memory', 'notebook'].includes(name)) return panel.append(ui.el('p', 'Leave incognito to access saved data.'));
        if (name === 'notebook') notebook(panel, ui);
        else if (name === 'memory') memory(panel, ui);
        else if (name === 'customize') customize(panel, ui);
        else report(panel, ui, name === 'research');
    }
    return { names, render, orderedChats, label, close, restore, orb };
})();
