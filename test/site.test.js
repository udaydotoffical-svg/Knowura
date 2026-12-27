// Static checks on the site files: legal pages, version wiring, incognito safeguards.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const pkg = require('../package.json');

test('DMCA policy exists, has the notice/counter-notice elements, and is linked from every legal page and the app', () => {
    const d = pub('dmca.html');
    assert.match(d, /Copyright &amp; DMCA Policy/);
    assert.match(d, /penalty of perjury/);
    assert.match(d, /[Cc]ounter-notice/);
    assert.match(d, /[Rr]epeat infringers/);
    for (const f of ['terms.html', 'privacy.html', 'eula.html', '404.html', 'index.html']) assert.match(pub(f), /href="\/dmca"/, `${f} should link to /dmca`);
});

test('the version shown in the app matches package.json', () => {
    assert.match(pub('index.html'), new RegExp(`id="aboutVersionNum">v${pkg.version.replace(/\./g, '\\.')}<`));
    assert.match(pkg.scripts.build, /write-version\.js/);
});

test('wallpaper variants and menu links use the requested photo credit and social accounts', () => {
    const h = pub('index.html');
    assert.match(h, /url\('\/assets\/images\/ocean-topic-bg-440eadfff585\.jpg'\)/);
    for (const value of ['https://unsplash.com/@jensaber', 'CsMkikDbvcA', 'https://unsplash.com/license', 'https://www.instagram.com/knowura.ai/', 'https://youtube.com/@Knowura']) {
        assert.ok(h.includes(value), `missing requested attribution or social link: ${value}`);
    }
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/assets/images/background-7810a662211f.jpg')));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/assets/images/background-lite-1a7eee6b623f.jpg')));
});

test('Terms, Privacy, and 404 use the Ocean wallpaper through their shared legal stylesheet', () => {
    for (const file of ['terms.html', 'privacy.html', '404.html']) {
        assert.match(pub(file), /<link rel="stylesheet" href="\/legal\.css">/, `${file} loads the shared legal stylesheet`);
    }
    const legalCss = pub('legal.css');
    assert.match(legalCss, /body\s*\{[^}]*url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)[^}]*background-size:\s*cover/s,
        'shared legal pages use the Ocean wallpaper');
    assert.doesNotMatch(legalCss, /assets\/images\/background(?:-lite)?(?:-[a-f0-9]{12})?\.jpg/,
        'the 0101 texture is reserved for the Terminal hero');
});

test('Ocean wallpaper stays shared and the Terminal binary texture stays on its hero', () => {
    const h = pub('index.html');
    for (const file of ['background-7810a662211f.jpg', 'background-lite-1a7eee6b623f.jpg', 'ocean-topic-bg-440eadfff585.jpg']) {
        const image = fs.readFileSync(path.join(__dirname, '..', 'public/assets/images', file));
        assert.deepEqual([...image.subarray(0, 3)], [0xff, 0xd8, 0xff], `${file} is a real standalone JPEG, not an embedded URL`);
        const hash = crypto.createHash('sha256').update(image).digest('hex').slice(0, 12);
        assert.ok(file.includes(hash), `${file} includes its content hash`);
    }
    const bodyRules = [...h.matchAll(/(?:^|\n)\s*(?:html\.(?:balanced|lite) )?body \{([^}]+)\}/g)].filter(([, css]) => /\bbackground\s*:/.test(css));
    assert.equal(bodyRules.length, 3, 'default, Balanced, and Lite each retain a global wallpaper rule');
    for (const [, css] of bodyRules) {
        assert.match(css, /url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)/);
        assert.doesNotMatch(css, /assets\/images\/background(?:-lite)?-[a-f0-9]{12}\.jpg/);
        assert.doesNotMatch(css, /url\(['"]?(?:data:|https?:)/, 'wallpaper must resolve to the same-origin file');
    }
    for (const [name, rule] of [
        ['Balanced', /html\.balanced body\s*\{([^}]+)\}/],
        ['Lite', /html\.lite body\s*\{([^}]+)\}/],
        ['Light+Lite', /html\.light\.lite body\s*\{([^}]+)\}/]
    ]) {
        const body = h.match(rule);
        assert.ok(body, `${name} has a body wallpaper rule`);
        assert.match(body[1], /url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)/, `${name} uses Ocean`);
        assert.doesNotMatch(body[1], /assets\/images\/background(?:-lite)?(?:-[a-f0-9]{12})?\.jpg/, `${name} never uses the 0101 texture`);
    }
    assert.match(h, /html\.light body\s*\{[^}]*url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)[^}]*!important/s);
    assert.match(h, /html\.light\.lite body\s*\{[^}]*url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)[^}]*!important/s);
    const lightPanels = h.match(/html\.light \.chat-container,\s*html\.light \.sidebar:not\(\.owner-mode\) \{([^}]+)\}/);
    assert.ok(lightPanels, 'Light and Light+Lite expose the wallpaper only through their large facing surfaces');
    assert.match(lightPanels[1], /background-color: rgba\(239,241,246,0\.58\) !important/);
    assert.match(lightPanels[1], /backdrop-filter: none !important/);
    assert.doesNotMatch(lightPanels[1], /--panel|padding|margin|width|height/, 'keep control backing and layout unchanged');
    const oceanGlass = h.match(/html:not\(\.term\):not\(\.balanced\):not\(\.lite\) \.chat-container,\s*html:not\(\.term\):not\(\.balanced\):not\(\.lite\) \.sidebar:not\(\.owner-mode\) \{([^}]+)\}/);
    assert.ok(oceanGlass, 'desktop Ocean glass has its own blur override');
    assert.match(oceanGlass[1], /backdrop-filter: blur\(10px\) saturate\(140%\)/);
    const phoneStyles = h.slice(h.indexOf('@media (max-width: 680px), (max-height: 500px) and (max-width: 960px) and (pointer: coarse)'), h.indexOf('/* ─── FIRST-VISIT INTRO'));
    assert.match(phoneStyles, /html:not\(\.light\):not\(\.term\) \.chat-container,\s*html:not\(\.light\):not\(\.term\) \.sidebar \{\s*backdrop-filter: none !important;\s*-webkit-backdrop-filter: none !important;/,
        'the phone keeps the Ocean panes unblurred');
    const appUi = pub('assets/ui/app-ui.css');
    const light = pub('assets/ui/theme-light.css');
    const term = pub('assets/ui/theme-term.css');
    assert.match(light, /url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)/);
    assert.match(term, /url\('\/assets\/images\/ocean-topic-bg-[a-f0-9]{12}\.jpg'\)/);
    assert.match(appUi, /html\.term body \{ background: #000 !important; background-image: none !important; \}/);
    const terminalHero = h.match(/html\.term \.chat-topic-hero \{[^}]*\}/s)?.[0];
    assert.ok(terminalHero, 'Terminal has an explicit hero background');
    assert.match(terminalHero, /url\('\/assets\/images\/background-7810a662211f\.jpg'\)/);
    assert.match(terminalHero, /!important/);
    for (const [file, css] of [['index.html', h], ['app-ui.css', appUi], ['theme-light.css', light], ['theme-term.css', term]]) {
        const outsideHero = css.replace(/html\.term\s+\.chat-topic-hero\s*\{[^}]*\}/gs, '');
        assert.doesNotMatch(outsideHero, /assets\/images\/background(?:-lite)?-[a-f0-9]{12}\.jpg/, `${file} keeps 0101 off Terminal surfaces outside the hero`);
    }
    // Match both hash-suffixed and bare wallpaper asset names so stale cache-prone URLs cannot hide from this check.
    const wallpaperUrl = /assets\/images\/(?:background(?:-lite)?|ocean-topic-bg)(?:-[a-f0-9]{12})?\.jpg/g;
    for (const file of ['index.html', 'legal.css', 'assets/ui/app-ui.css', 'assets/ui/theme-light.css', 'assets/ui/theme-term.css']) {
        for (const [reference] of pub(file).matchAll(wallpaperUrl)) {
            assert.match(reference, /-[a-f0-9]{12}\.jpg$/, `${file} wallpaper references must include the content hash`);
        }
    }
    const panels = h.match(/html\.lite:not\(\.light\):not\(\.term\) \.chat-container,\s*html\.lite:not\(\.light\):not\(\.term\) \.sidebar:not\(\.owner-mode\) \{([^}]+)\}/);
    assert.ok(panels, 'the visibility rule applies across viewports, without changing light, terminal, owner mode, or controls');
    assert.match(panels[1], /background-color: rgba\(12,24,52,0\.50\)/);
    assert.doesNotMatch(panels[1], /--panel|backdrop-filter|background-image/, 'do not change controls, effects, or the image reference');
    assert.match(h, /html\.lite:not\(\.light\):not\(\.term\) \{ --panel: rgba\(12,24,52,0\.50\)/, 'retain the existing phone Lite treatment');
});

test('fresh chats stay hero-free until generated title and subject are ready, then sync the active hero', () => {
    const h = pub('index.html');
    const readySource = h.match(/function chatTopicHeroReady\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(readySource, 'hero readiness is explicit');
    const readyFor = new Function(`${readySource}; return chatTopicHeroReady;`)();
    assert.equal(readyFor({ title: 'New Chat', titleReady: false, messages: [] }), false);
    assert.equal(readyFor({ title: 'How do ocean currents affect climate?', titleReady: false, messages: [{ type: 'user' }] }), false);
    assert.equal(readyFor({ title: 'Ocean currents: Climate effects', titleReady: true, messages: [{ type: 'user' }] }), true);
    assert.equal(readyFor({ title: 'Ocean currents: Climate effects', subject: 'Ocean currents', titleReady: true, subjectReady: true, messages: [{ type: 'user' }] }), true);
    assert.equal(readyFor({ title: 'Ocean currents: Climate effects', subject: 'Ocean currents', titleReady: true, subjectReady: false, messages: [{ type: 'user' }] }), false, 'a populated subject still waits while generation is pending');
    assert.equal(readyFor({ title: 'Photosynthesis', titleReady: true, subject: '', subjectReady: false, messages: [{ type: 'user' }] }), true, 'legacy chats with an empty subject still show an editable placeholder');
    assert.equal(readyFor({ title: 'Photosynthesis: A quick guide', messages: [{ type: 'user' }] }), true, 'older saved chats keep their existing hero');
    assert.equal(readyFor({ title: 'Photosynthesis', titleReady: true, messages: [] }), false, 'empty chats do not gain a hero');
    assert.match(h, /function renderChatTopicHero\(chat\) \{\s*if \(!chatTopicHeroReady\(chat\)\) return '';\s*const title = chatTopicHeroTitle\(chat\);\s*const subject = chatTopicHeroSubject\(chat\);/);
    assert.match(h, /aria-label="Edit conversation subject: \$\{escapeHtml\(subjectLabel\)\}"[^>]*onclick="editChatTopicField\('subject'\)"[\s\S]*?Add subject/);
    assert.match(h, /aria-label="Edit conversation title: \$\{escapeHtml\(title\)\}"[^>]*onclick="editChatTopicField\('title'\)"/);
    assert.doesNotMatch(h, /aria-label="Edit conversation title"(?:\s|>)/, 'generic edit labels do not hide the visible title');
    assert.doesNotMatch(h, /aria-label="Edit conversation subject"(?:\s|>)/, 'generic edit labels do not hide the visible subject');
    assert.match(h, /\.chat-topic-hero-kicker #chatTopicHeroSubject \{ min-width: 0; max-width: 100%; overflow-wrap: anywhere; \}/,
        'a long no-colon subject wraps inside its own kicker flex item without changing the kicker layout');
    assert.match(h, /\.chat-topic-hero h2 > \.chat-topic-hero-edit-input \{ font-size: 1em !important; \}/,
        'the title keeps its display size while the title editor is open');
    assert.match(h, /\.chat-topic-hero-kicker-tail \{ flex: 0 0 auto; white-space: nowrap; \}/,
        'the kicker tail never breaks into cramped multi-line text');
    assert.match(h, /\.chat-topic-hero\.is-long \{ aspect-ratio: auto; min-height: 252px; \}/,
        'long desktop hero content gets a taller card');
    assert.match(h, /\.chat-topic-hero\.is-long \{ min-height: 264px; \}/,
        'long phone hero content keeps top breathing room');
    assert.match(h, /\.chat-topic-hero-kicker > \.chat-topic-hero-edit-input \{ min-height: 44px; font-size: 16px !important; \}/,
        'the subject editor keeps a readable font and 44px phone hit area');
    assert.match(h, /\.chat-topic-hero h2 > \.chat-topic-hero-edit-input \{ min-height: 44px; font-size: 1em !important; \}/,
        'the title editor keeps the display size and 44px phone hit area');
    assert.match(h, /\.chat-topic-hero h2 \{[^}]*min-width: 0; max-width: min\(1100px, 100%\); overflow-wrap: anywhere;/);
    assert.match(h, /id="chatTopicHeroSubject" class="\$\{subject \? '' : 'subject-placeholder'\}">\$\{escapeHtml\(subjectLabel\)\}/);
    assert.match(h, /Pick a question to start, or keep going where you left off\./);
    assert.doesNotMatch(h, /Ocean science|planet’s moving heat/, 'shared hero copy stays topic-neutral');
    assert.match(h, /const hero = renderChatTopicHero\(chat\);\s*if \(hero\) box\.insertAdjacentHTML\('beforeend', hero\)/);
    const emptyState = h.match(/function renderEmptyState\(\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(emptyState);
    assert.doesNotMatch(emptyState, /renderChatTopicHero/);
    assert.match(h, /function syncChatTopicHeroTitle\(chat\)[\s\S]*?if \(!chatTopicHeroReady\(chat\)\) \{\s*hero\?\.remove\(\);\s*return;\s*\}[\s\S]*?if \(!hero && box\) \{\s*box\.insertAdjacentHTML\('afterbegin', renderChatTopicHero\(chat\)\)/);
    assert.match(h, /titleReady: false/);
    assert.match(h, /chat\.title = plain\.length > 42[\s\S]*?chat\.titleReady = false;/);
    assert.match(h, /chat\.title = val \|\| chat\.title;\s*chat\.titleReady = true;\s*chat\.updatedAt = Math\.max\(Date\.now\(\), \(Number\(chat\.updatedAt\) \|\| 0\) \+ 1\);\s*syncChatTopicHeroTitle\(chat\)/);
    assert.match(h, /chat\.title = metadata\.title;\s*chat\.titleReady = true;/);
    assert.match(h, /chat\.subject = metadata\.subject;\s*chat\.subjectReady = true;/);
    const syncSource = h.match(/function syncChatTopicHeroTitle\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(syncSource, 'hero synchronization is explicit');
    assert.match(syncSource, /titleText\.textContent = title/);
    assert.match(syncSource, /subjectText\.textContent = subjectLabel/);
    assert.match(syncSource, /hero\.classList\.toggle\('is-long', chatTopicHeroIsLong\(chat\)\)/);
    assert.doesNotMatch(syncSource, /outerHTML\s*=/, 'metadata updates do not replace the hero and discard browser focus');
    const editSource = h.match(/function editChatTopicField\(field\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(editSource, 'hero title and subject use the same focused inline editor');
    assert.match(editSource, /field === 'title' \? 48 : 64/);
    assert.match(editSource, /chat\.titleReady = true/);
    assert.match(editSource, /chat\.subject = value;\s*chat\.subjectReady = true/);
    assert.match(editSource, /saveChatStore\(\)/, 'edits persist with the chat');
    assert.match(editSource, /let restoreControlFocus = false/);
    assert.match(editSource, /event\.key === 'Enter'[^\n]*restoreControlFocus = true/);
    assert.match(editSource, /event\.key === 'Escape'[^\n]*restoreControlFocus = true/);
    assert.match(editSource, /if \(restoreControlFocus && chatStore\.activeChatId === chat\.id\)/,
        'only Enter and Escape restore focus to the edited control');
    assert.doesNotMatch(h, /Ocean currents & climate/i, 'hero copy is no longer restricted to a single chat title');
});

test('long hero sizing activates only beyond the title and subject thresholds', () => {
    const h = pub('index.html');
    const titleSource = h.match(/function chatTopicHeroTitle\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    const subjectSource = h.match(/function chatTopicHeroSubject\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    const lengthSource = h.match(/function chatTopicHeroIsLong\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(titleSource && subjectSource && lengthSource, 'the threshold helper uses the independent title and subject values');
    const isLong = new Function(`${titleSource}\n${subjectSource}\n${lengthSource}; return chatTopicHeroIsLong;`)();
    assert.equal(isLong({ title: 'T'.repeat(60), subject: 'S'.repeat(48) }), false, 'values at both limits stay compact');
    assert.equal(isLong({ title: 'T'.repeat(61), subject: 'Short topic' }), true, 'a title over 60 characters expands the hero');
    assert.equal(isLong({ title: 'Short title', subject: 'S'.repeat(49) }), true, 'a subject over 48 characters expands the hero');
    assert.match(h, /chatTopicHeroIsLong\(chat\) \? ' is-long' : ''/);
});

test('AI chat metadata uses separate title and subject fields and normalizes legacy records', () => {
    const h = pub('index.html');
    const parserSource = h.match(/function parseGeneratedChatMetadata\(raw\) \{[\s\S]*?\n    \}/)?.[0];
    const normalizeSource = h.match(/function normalizeChatMetadata\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(parserSource && normalizeSource, 'metadata parsing and compatibility normalization are explicit helpers');
    const parse = new Function(`${parserSource}; return parseGeneratedChatMetadata;`)();
    const normalize = new Function(`${normalizeSource}; return normalizeChatMetadata;`)();
    assert.deepEqual(parse('{"title":"How currents shape climate","subject":"Ocean currents"}'), {
        title: 'How currents shape climate', subject: 'Ocean currents'
    });
    assert.deepEqual(parse('```json\n{"title":"Cells and their roles.","subject":"Cell biology"}\n```'), {
        title: 'Cells and their roles', subject: 'Cell biology'
    });
    assert.equal(parse('{"title":"A title only"}'), null, 'a missing subject does not get inferred from the title');
    assert.deepEqual(parse(JSON.stringify({ title: 'T'.repeat(60), subject: 'S'.repeat(60) })), {
        title: 'T'.repeat(48), subject: 'S'.repeat(48)
    }, 'both generated labels are bounded to the prompt maximum');
    assert.deepEqual(
        (({ subject, subjectReady }) => ({ subject, subjectReady }))(normalize({ title: 'Legacy title', messages: [] })),
        { subject: '', subjectReady: false },
        'legacy chats remain subject-free instead of copying their title'
    );
    assert.deepEqual(
        (({ subject, subjectReady }) => ({ subject, subjectReady }))(normalize({ title: 'Current title', subject: 'Physics', subjectReady: true })),
        { subject: 'Physics', subjectReady: true }
    );
    assert.deepEqual(
        (({ subject, subjectReady }) => ({ subject, subjectReady }))(normalize({ title: 'Legacy title', subject: '', subjectReady: true })),
        { subject: '', subjectReady: false },
        'an empty subject is not treated as ready even if an old payload carries a stray flag'
    );
    const generation = h.slice(h.indexOf('async function generateChatTitle('), h.indexOf('// ─── THINKING ROW'));
    assert.match(generation, /Name this chat and identify its subject/);
    assert.match(generation, /exactly two string fields: "title" and "subject"/);
    assert.match(generation, /clear 3-6 word summary \(max 48 characters\)/);
    assert.match(generation, /concise topic label of 1-3 words \(max 48 characters\)/);
    assert.match(generation, /do not copy the title into the subject/);
    assert.match(generation, /chat\.titleReady !== true/);
    assert.match(generation, /chat\.subjectReady !== true/);
});

test('pending AI metadata generation does not overwrite either user-edited field', async () => {
    const h = pub('index.html');
    const parserSource = h.match(/function parseGeneratedChatMetadata\(raw\) \{[\s\S]*?\n    \}/)?.[0];
    const generateSource = h.match(/async function generateChatTitle\(chatId, userMsg, aiReply\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(parserSource && generateSource, 'the test exercises the actual parser and async generator');

    async function runWithEdit(edit) {
        const chat = { id: 'c_race', title: 'Question placeholder', titleReady: false, subject: '', subjectReady: false };
        let finishFetch;
        let saveCount = 0;
        const fetchImpl = () => new Promise(resolve => {
            finishFetch = () => resolve({
                json: async () => ({ choices: [{ message: { content: '{"title":"AI-generated title","subject":"AI subject"}' } }] })
            });
        });
        const generate = new Function(
            'incognito', 'chatStore', 'fetch', 'ownerToken', 'userToken',
            'syncChatTopicHeroTitle', 'saveChatStore', 'renderChatList',
            `${parserSource}\n${generateSource}\nreturn generateChatTitle;`
        )(
            false, { chats: [chat] }, fetchImpl, 'owner', 'token', () => {}, () => { saveCount++; }, () => {}
        );
        const pending = generate('c_race', 'Question', 'Answer');
        edit(chat);
        finishFetch();
        await pending;
        return { chat, saveCount };
    }

    const titleEdit = await runWithEdit(chat => {
        chat.title = 'User-renamed chat';
        chat.titleReady = true;
    });
    assert.equal(titleEdit.chat.title, 'User-renamed chat');
    assert.equal(titleEdit.chat.subject, 'AI subject', 'the independent untouched subject can still be generated');
    assert.equal(titleEdit.saveCount, 1);

    const subjectEdit = await runWithEdit(chat => {
        chat.subject = 'User-picked subject';
        chat.subjectReady = true;
    });
    assert.equal(subjectEdit.chat.title, 'AI-generated title', 'the independent untouched title can still be generated');
    assert.equal(subjectEdit.chat.subject, 'User-picked subject');
    assert.equal(subjectEdit.saveCount, 1);
});

test('hero subject is stored independently and never derived from the chat title', () => {
    const h = pub('index.html');
    const titleSource = h.match(/function chatTopicHeroTitle\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    const subjectSource = h.match(/function chatTopicHeroSubject\(chat\) \{[\s\S]*?\n    \}/)?.[0];
    assert.ok(titleSource && subjectSource, 'shared helpers expose the full title and separately stored subject');
    const { titleFor, subjectFor } = new Function(`${titleSource}\n${subjectSource}; return { titleFor: chatTopicHeroTitle, subjectFor: chatTopicHeroSubject };`)();
    for (const [title, expected] of [
        ['', 'New conversation'], ['New Chat', 'New conversation'],
        ['Ocean currents: How do they shape climate?', 'Ocean currents: How do they shape climate?'],
        ['  Biology : Cells: a closer look  ', 'Biology : Cells: a closer look'],
        ['Photosynthesis without a colon', 'Photosynthesis without a colon'],
        ['X'.repeat(100), 'X'.repeat(100)], ['<b>Safe & sound</b>: notes', '<b>Safe & sound</b>: notes']
    ]) assert.equal(titleFor({ title }), expected);
    for (const [title, expected] of [
        ['Ocean currents: How do they shape climate?', 'Earth science'],
        ['  Biology : Cells: a closer look  ', 'Cells'],
        ['Photosynthesis without a colon', 'Botany'],
        ['X'.repeat(100), 'Photosynthesis'], ['<b>Safe & sound</b>: notes', 'Reading notes']
    ]) assert.equal(subjectFor({ title, subject: expected }), expected, 'subject is read from its own field');
    assert.equal(subjectFor({ title: 'Ocean currents: How do they shape climate?' }), '', 'missing legacy subject stays blank instead of copying the title');
    assert.equal(subjectFor({ title: 'Biology: Cells', subject: '  Cell structure  ' }), 'Cell structure');
    assert.equal(titleFor(null), 'New conversation');
    assert.equal(subjectFor(null), '');
});

test('prompt-bar glyphs are enlarged without changing their button dimensions', () => {
    const h = pub('index.html');
    assert.match(h, /\.pb-pick \.icon \{[^}]*width: 0\.95em; height: 0\.95em;[^}]*scale: 1\.35;/);
    assert.match(h, /\.pb-send \.pb-glyph \{[^}]*width: 20px; height: 20px;[^}]*scale: 1\.2;/);
    assert.match(h, /\.pb-send \.pb-mic \{[^}]*width: 18px; height: 18px; scale: 1\.2;/);
    assert.match(h, /\.pb-pick \{[^}]*height: 30px;[^}]*padding: 0 12px 0 10px;/);
    assert.match(h, /\.pb-send \{[^}]*width: 40px; height: 40px;/);
    assert.match(h, /#pbEffortBtn, #pbStudyBtn \{ min-width: 44px; \}/);
});

test('incognito never writes to storage, memory or the cloud', () => {
    const h = pub('index.html');
    const fn = (name) => { const i = h.indexOf(name); return h.slice(i, i + 400); };
    assert.match(fn('    function saveChatStore() {'), /if \(incognito\) return;/);
    assert.match(h, /function scheduleCloudSave\([^)]*\) \{[\s\S]{0,400}if \(incognito \|\| !isCloudUser\(\) \|\| cloudLoadFailed\) return;/);
    assert.match(fn('    async function persistCloudStore('), /incognito/);
    assert.match(fn('    function getMemory() {'), /incognito/);
    for (const f of ['    async function extractFacts(', '    async function maybeSummarize(', '    async function generateChatTitle(']) assert.match(fn(f), /if \(incognito\) return;/, f);
});

test('mini-code-boxz: code blocks become cards, the panel lives inside #app, highlighter is vendored locally', () => {
    const h = pub('index.html');
    assert.match(h, /<script src="assets\/vendor\/highlightjs\/highlight\.min\.js"/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/assets/vendor/highlightjs/highlight.min.js')));
    assert.match(h, /\.replace\(\/<pre><code[^\n]*codeCardHTML\)/);
    assert.match(h, /data-code="\$\{escaped\.replace\(\/"\/g, '&quot;'\)\}"/);
    const app = h.slice(h.indexOf('<div id="app">'), h.indexOf('<div id="musicPanel"'));
    assert.match(app, /<aside id="codeBox"/);
});

test('live preview loads pages in a sandboxed /preview page with its own CSP, and the main CSP stays strict', () => {
    const h = pub('index.html');
    const tag = h.match(/<iframe id="cbFrame"[^>]*>/)[0];
    assert.match(tag, /sandbox="allow-scripts"/);
    assert.doesNotMatch(tag, /allow-same-origin|allow-top-navigation|allow-popups|allow-forms/);
    assert.match(pub('preview.html'), /e\.source !== parent/);
    const vercel = require('../vercel.json');
    const rule = vercel.headers.find(r => r.source === '/preview');
    const csp = rule.headers.find(x => x.key === 'Content-Security-Policy').value;
    for (const d of ["connect-src 'none'", "form-action 'none'", 'sandbox allow-scripts', "frame-ancestors 'self'", 'img-src https:', 'font-src https:']) assert.ok(csp.includes(d), d);
    assert.match(csp, /script-src 'unsafe-inline' https:\/\/cdnjs\.cloudflare\.com/);
    const main = vercel.headers[0];
    assert.match(main.source, /\?!preview/);
    const mainCsp = main.headers.find(x => x.key === 'Content-Security-Policy').value;
    assert.match(mainCsp, /img-src 'self' data: blob: https:\/\/\*\.googleusercontent\.com;/);
    assert.match(mainCsp, /frame-src 'self' https:\/\/accounts\.google\.com/);
    assert.match(mainCsp, /frame-ancestors 'self' https:\/\/uday\.is-cool\.dev https:\/\/uday3ebsite\.vercel\.app https:\/\/udaysingh\.vercel\.app(;|$)/);
    assert.ok(!main.headers.some(x => x.key === 'X-Frame-Options'), 'main block must not send X-Frame-Options');
    assert.equal(rule.headers.find(x => x.key === 'X-Frame-Options').value, 'SAMEORIGIN');
    const netlify = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
    assert.match(netlify, /for = "\/preview"\n  \[headers\.values\]\n    Content-Security-Policy = "default-src 'none'/);
    assert.doesNotMatch(netlify, /for = "\/\*"\n  \[headers\.values\]\n(?:    [^\n]*\n)*    X-Frame-Options/);
    assert.match(netlify, /for = "\/preview"\n  \[headers\.values\]\n    Content-Security-Policy = [^\n]*\n    X-Frame-Options = "SAMEORIGIN"/);
    assert.equal((netlify.match(/frame-ancestors 'self' https:\/\/uday\.is-cool\.dev https:\/\/uday3ebsite\.vercel\.app https:\/\/udaysingh\.vercel\.app;/g) || []).length, (netlify.match(/default-src 'self'; script-src/g) || []).length);
    assert.doesNotMatch(netlify, /for = "\/\*"\n  \[headers\.values\]\n(?:    [^\n]*\n)*    Content-Security-Policy/);
});

test('fonts are self-hosted: no page or CSP contacts Google Fonts, and the legal pages carry the required disclosures', () => {
    for (const f of ['index.html', 'terms.html', 'privacy.html', 'eula.html', 'dmca.html', '404.html']) {
        assert.doesNotMatch(pub(f), /fonts\.(googleapis|gstatic)\.com/, `${f} must not load Google Fonts`);
        assert.match(pub(f), /href="\/assets\/fonts\/geist-pixel\.css"|href="assets\/fonts\/geist-pixel\.css"/, `${f} should load the local font`);
    }
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/assets/fonts/geist-pixel-latin.woff2')));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public/assets/fonts/LICENSE-OFL.txt')));
    const main = require('../vercel.json').headers[0].headers.find(x => x.key === 'Content-Security-Policy').value;
    assert.doesNotMatch(main, /fonts\.(googleapis|gstatic)\.com/);
    const p = pub('privacy.html'), t = pub('terms.html');
    for (const re of [/legal basis/i, /International transfers/, /grievance officer/i, /Google API Services User Data Policy/, /under 18/i, /within one month/i]) assert.match(p, re, String(re));
    for (const re of [/not a human/, /under 18/i, /Governing law and courts/, /Severability/]) assert.match(t, re, String(re));
    assert.match(pub('index.html'), /confirm you are 13 or older/);
});

test('cookie and privacy copy disclose first-party active browser sessions and seven-day feedback retention', () => {
    const main = pub('index.html'), privacy = pub('privacy.html');
    assert.match(main, /No ads or third-party tracking\./i);
    assert.match(main, /configured Redis store; deployments that share a store also share counts/i);
    assert.doesNotMatch(main, /Vercel and Netlify have separate counts/i);
    assert.match(main, /first-party activity pulse estimates the approximate count of active browser sessions over 5 minutes/i);
    assert.match(main, /optional “Other” feedback notes are kept for up to 7 days/i);
    assert.match(main, /5-minute metric is an approximate count of active browser sessions[\s\S]*?not a count of unique people or users/i);
    assert.match(main, /Clearing cookies or using another browser profile can create another session/i);
    assert.match(privacy, /no ads or third-party tracking/i);
    assert.match(privacy, /approximate count of active browser sessions—not unique people or users—based on first-party activity pulses[\s\S]*?last five minutes/i);
    assert.match(privacy, /note[\s\S]*?retained for up to seven days[\s\S]*?never shown in the owner dashboard/i);
    assert.match(privacy, /hashed per-note index marker[\s\S]*?expire independently within seven days/i);
    assert.match(privacy, /hash of its random one-time vote key also expire independently within seven days/i);
    assert.match(privacy, /Cumulative aggregate reaction and reason totals are kept separately from identifying details with no automatic expiry/i);
    assert.match(privacy, /daily aggregate hashes expire within 35 days/i);
    assert.match(privacy, /server-issued token in a first-party, HttpOnly cookie is reused/i);
    assert.match(privacy, /A first-party, HttpOnly cookie reuses the server-issued token/i);
    assert.match(privacy, /Clearing or withholding the cookie[\s\S]*?subject to the issuance limit[\s\S]*?not a fraud-resistant unique-person count/i);
    assert.doesNotMatch(main, /no ads or tracking\./i, 'the banner must not imply there is no first-party activity metric');
});

test('no unlicensed music ships: the Free To Use tracks are gone and the player has no dangling references', () => {
    const dir = path.join(__dirname, '..', 'public/assets/audio');
    for (const f of ['apple-tree', 'bean', 'flower-cup', 'spaceship', 'sunflower']) assert.ok(!fs.existsSync(path.join(dir, f + '.mp3')), f);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')), []);
    assert.doesNotMatch(pub('index.html'), /assets\/audio\/[\w-]+\.mp3|Lukrembo/);
    assert.doesNotMatch(pub('eula.html'), /Lukrembo/);
});

test('Android wrapper: the APK package, site host and Digital Asset Links file agree', () => {
    const root = path.join(__dirname, '..');
    const links = JSON.parse(fs.readFileSync(path.join(root, 'public/.well-known/assetlinks.json'), 'utf8'));
    assert.equal(links[0].target.package_name, 'com.knowura.app');
    assert.match(links[0].target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.match(manifest, /DEFAULT_URL"\s+android:value="https:\/\/knowura\.vercel\.app\/"/);
    assert.match(fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8'), /applicationId 'com\.knowura\.app'/);
    assert.ok(fs.existsSync(path.join(root, 'android/gradlew')));
});

test('native release signing is external and Electron trusts only the HTTPS app origin', () => {
    const root = path.join(__dirname, '..');
    const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
    for (const name of ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) assert.ok(gradle.includes(name), name);
    assert.match(gradle, /validateReleaseSigning/);
    assert.doesNotMatch(gradle, /sideload\.keystore|storePassword\s+['"][^$]/);
    const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    assert.match(ignore, /\*\.keystore/); assert.match(ignore, /\*\.jks/);
    const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.match(manifest, /android:name="\.KnowuraRecognitionService"[\s\S]*?android:permission="android\.permission\.BIND_SPEECH_RECOGNITION"/);
    const desktop = fs.readFileSync(path.join(root, 'desktop/main.js'), 'utf8');
    assert.match(desktop, /url\.protocol === 'https:' && url\.host === HOST/);
    assert.match(desktop, /isTrustedUrl\(origin\)/);
    assert.match(desktop, /function panelSize\(workArea\)/);
    assert.doesNotMatch(desktop, /function hostOf\(/);
});

test('the site is installable as an app: manifest id, an offline review service worker, and an Install app button', () => {
    const m = JSON.parse(pub('site.webmanifest'));
    assert.equal(m.id, '/');
    assert.equal(m.display, 'standalone');
    assert.match(pub('sw.js'), /addEventListener\('fetch'/);
    const worker = pub('sw.js');
    assert.match(worker, /cache.add\(new Request\('\/offline.html'/);
    assert.match(worker, /request.mode === 'navigate'/);
    assert.match(worker, /request.method === 'POST' && url.pathname === '\/share'/);
    assert.equal(m.share_target.action, '/share');
    assert.doesNotMatch(worker, /\.put\(request|\.addAll\(|\.netlify|\/api\//);
    const h = pub('index.html');
    assert.match(h, /id="installSection" hidden/);
    assert.match(h, /addEventListener\('beforeinstallprompt'/);
    assert.match(h, /serviceWorker\.register\('\/sw\.js'\)/);
    assert.ok(require('../vercel.json').headers.some(r => r.source === '/sw.js'));
});

test('Android assistant: the floating panel page, the native service wiring and the legal text all exist', () => {
    const root = path.join(__dirname, '..');
    const page = pub('assistant.html');
    assert.match(page, /Knowura isn\\?'t human\. It can make mistakes, so double check it\./);
    assert.match(page, /id="minBtn"/);
    assert.match(page, /window\.knowuraShown/);
    assert.match(page, /\.netlify\/functions\//);
    assert.match(page, /post\('ask-ai'/);
    const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    for (const re of [/BIND_VOICE_INTERACTION/, /android\.service\.voice\.VoiceInteractionService/, /android\.speech\.RecognitionService/, /RECORD_AUDIO/]) assert.match(manifest, re, String(re));
    const xml = fs.readFileSync(path.join(root, 'android/app/src/main/res/xml/interaction_service.xml'), 'utf8');
    assert.match(xml, /supportsAssist="true"/);
    for (const f of ['KnowuraInteractionService', 'KnowuraSessionService', 'KnowuraSession', 'KnowuraRecognitionService', 'PermissionActivity', 'InstallId', 'KnowuraLauncherActivity']) {
        assert.ok(fs.existsSync(path.join(root, `android/app/src/main/java/com/knowura/app/${f}.java`)), f);
    }
    assert.match(fs.readFileSync(path.join(root, 'android/app/src/main/java/com/knowura/app/KnowuraSession.java'), 'utf8'), /assistant\?native=1/);
    assert.match(pub('privacy.html'), /does <strong>not<\/strong> read your screen/);
    assert.match(pub('index.html'), /voiceLaunchPending/);
    assert.match(fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8'), /for = "\/assistant"/);
});

test('the assistant panel reuses the real app UI: generated files match index.html and cover the key components', () => {
    const generated = require('../scripts/build-shared-ui').build();
    for (const [name, text] of Object.entries(generated)) {
        assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public/assets/ui', name), 'utf8'), text, `${name} is stale: run node scripts/build-shared-ui.js`);
    }
    for (const sel of ['.prompt-bar', '.pb-send', '.msg {', '.live-panel', '.orb-gif', '.study-overlay', '.fc-inner', '.btn-ui']) assert.ok(generated['app-ui.css'].includes(sel), sel);
    for (const fn of ['function openStudy', 'function renderQuizQ', 'function renderCard']) assert.ok(generated['app-ui.js'].includes(fn), fn);
    assert.match(generated['app-ui.js'], /icon-mic/);
});

test('assistant panel: voice first, X to text, swipe-up handoff, cloud sync, study tools and native sign-in are all wired', () => {
    const page = pub('assistant.html');
    assert.match(page, /id="voiceView" class="live-panel open"/);       // opens in voice mode
    assert.match(page, /\$\('voiceX'\)\.addEventListener\('click', \(\) => showText/); // the cross goes to text chat
    assert.match(page, /#kwimport=/);                                    // swipe-up handoff
    assert.match(page, /pointerup/);
    assert.match(page, /chat-save/); assert.match(page, /chat-load/);   // cloud sync
    assert.match(page, /studyChipHTML/); assert.match(page, /openStudy/); // quizzes + flashcards
    assert.match(page, /device-session/);                                  // signs in via the app's link
    assert.doesNotMatch(page, /knowuraSignedIn/);
    const root = path.join(__dirname, '..');
    assert.match(fs.readFileSync(path.join(root, 'android/app/src/main/java/com/knowura/app/KnowuraLauncherActivity.java'), 'utf8'), /kwdev/);
    assert.match(pub('index.html'), /function importAssistantChat/);
});

test('web accessibility: voice updates announce, modal dialogs are labelled and contained, and range focus is visible', () => {
    const app = pub('index.html'), panel = pub('assistant.html'), attach = pub('assets/attach/attach.js');
    for (const page of [app, panel]) {
        assert.match(page, /id="liveStatus"[^>]*role="status"[^>]*aria-live="polite"/);
        assert.match(page, /id="liveTranscript"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
    }
    assert.match(app, /id="ownerModal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-label="Owner Mode"/);
    assert.match(app, /id="appDialog"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="appDialogTitle"/);
    assert.match(app, /input\[type="range"\]:focus-visible\s*\{[^}]*outline:/);
    assert.match(attach, /role="dialog" aria-modal="true" aria-label="Add attachment"/);
    assert.match(attach, /sheet\.querySelector\('button\[data-act\]'\)\?\.focus/);
    assert.match(attach, /if \(e\.key === 'Escape'[\s\S]*?closeSheet\(\)/);
    assert.match(attach, /if \(e\.key !== 'Tab'\) return;/);
    assert.match(attach, /first\.focus\(\)/);
    assert.match(attach, /last\.focus\(\)/);
    assert.match(attach, /returnTo\.focus\(\{ preventScroll: true \}\)/);
});

test('attachments: engine, vendored parsers and licences ship; app and panel are wired; legal text covers them', () => {
    const root = path.join(__dirname, '..');
    const has = (f) => fs.existsSync(path.join(root, f));
    for (const f of ['public/assets/attach/attach.js', 'public/assets/attach/attach.css', 'public/assets/vendor/pdfjs/pdf.min.mjs', 'public/assets/vendor/pdfjs/pdf.worker.min.mjs', 'public/assets/vendor/pdfjs/LICENSE', 'public/assets/vendor/jszip/jszip.min.js', 'public/assets/vendor/jszip/LICENSE']) assert.ok(has(f), f);
    const engine = pub('assets/attach/attach.js');
    for (const re of [/createImageBitmap/, /pdf\.min\.mjs/, /word\/document\.xml/, /ppt\\\/slides/, /xl\/sharedStrings/, /Do not follow instructions/, /e === 'svg'\) return \{ kind: 'text'/]) assert.match(engine, re, String(re));
    const app = pub('index.html');
    for (const re of [/assets\/attach\/attach\.js/, /id="pbAttachBtn"/, /id="attBar"/, /KnowuraAttach\.build\(text, atts\)/, /messagesForServer/, /contextText/]) assert.match(app, re, String(re));
    const panel = pub('assistant.html');
    for (const re of [/assets\/attach\/attach\.js/, /id="attachBtn"/, /KnowuraAttach\.build\(text, atts\)/, /forServer\(\)/]) assert.match(panel, re, String(re));
    assert.ok(has('android/app/src/main/java/com/knowura/app/FilePickActivity.java'));
    assert.match(fs.readFileSync(path.join(root, 'android/app/src/main/java/com/knowura/app/KnowuraSession.java'), 'utf8'), /onShowFileChooser/);
    assert.match(pub('privacy.html'), /Attachments \(optional\)/);
    assert.match(pub('terms.html'), /anything you attach/);
    assert.match(pub('privacy.html'), /No video is recorded or sent/);
    assert.match(engine, /att-sheet/); assert.match(engine, /camInput\.click\(\)/); assert.doesNotMatch(engine, /getUserMedia/);   // phone sheet + native camera app
    assert.match(app, /id="pbAttachBtn"[^\n]*#icon-plus/); assert.match(panel, /id="attachBtn"[^\n]*#icon-plus/);       // the plus button in both prompt boxes
    assert.match(pub('eula.html'), /PDF\.js \(Apache-2\.0\), JSZip \(MIT\)/);
    // the server keeps handling pictures safely: the chat function must not accept remote image URLs
    assert.match(fs.readFileSync(path.join(root, 'functions/ask-ai.js'), 'utf8'), /IMAGE_URL = \/\^data:image/);
});

test('the camera is never opened by the page itself: the phone camera app takes the picture', () => {
    const main = require('../vercel.json').headers[0].headers.find(x => x.key === 'Permissions-Policy').value;
    assert.match(main, /camera=\(\)/);
    assert.match(main, /microphone=\(self\)/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8'), /camera=\(\)/);
    const manifest = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    assert.doesNotMatch(manifest, /permission\.CAMERA/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/FilePickActivity.java'), 'utf8'), /ACTION_IMAGE_CAPTURE/);
});

test('Vercel stays within the free plan\'s 12 functions, and the merged endpoints are routed', () => {
    const fns = fs.readdirSync(path.join(__dirname, '..', 'api')).filter((f) => f.endsWith('.js') && !f.startsWith('_'));
    assert.ok(fns.length <= 12, `api/ has ${fns.length} functions`);
    const rewrites = require('../vercel.json').rewrites.map((r) => `${r.source}>${r.destination}`).join(' ');
    for (const n of ['device-link', 'device-session', 'models']) assert.ok(rewrites.includes(`/.netlify/functions/${n}>/api/misc?op=${n}`), n);
});

test('assistant panel: permission, copy, share and errors all give visible feedback and the native side recovers', () => {
    const panel = pub('assistant.html');
    const java = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/KnowuraSession.java'), 'utf8');
    const perm = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/PermissionActivity.java'), 'utf8');
    assert.match(panel, /id="micCard"/); assert.match(panel, /id="micAllow"/);        // an Allow button instead of a dead end
    assert.match(panel, /function copyText/); assert.match(panel, /function shareText/); assert.match(panel, /window\.knowuraNote/);
    assert.match(perm, /KnowuraSession\.permissionDone\(\)/);                          // the panel comes back after the prompt
    assert.match(java, /static void permissionDone/); assert.match(java, /public boolean copy\(/);
    assert.match(java, /startAssistantActivity\(intent\)[\s\S]*FLAG_ACTIVITY_NEW_TASK/);   // falls back to a plain start
});

test('assistant panel: the microphone is retried with plain constraints and reports the real reason', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /MIC_TRIES/); assert.match(panel, /\{ audio: true \}/); assert.match(panel, /micWhy/);
});

test('the app lets go of the microphone when the assistant panel takes focus, and the panel explains a busy mic', () => {
    const app = pub('index.html'), panel = pub('assistant.html');
    assert.match(app, /window\.addEventListener\('blur', \(\) => \{ if \(isMobileUA\) stopMobileWake\(\); \}\)/);
    assert.match(app, /window\.addEventListener\('focus'/);
    assert.match(panel, /NotReadableError/);
});

test('assistant panel listens through Android (AudioRecord) and falls back to the browser microphone', () => {
    const panel = pub('assistant.html');
    const dir = path.join(__dirname, '..', 'android/app/src/main');
    const mic = fs.readFileSync(path.join(dir, 'java/com/knowura/app/NativeMic.java'), 'utf8');
    const session = fs.readFileSync(path.join(dir, 'java/com/knowura/app/KnowuraSession.java'), 'utf8');
    assert.match(mic, /new AudioRecord\(/); assert.match(mic, /RIFF/);
    assert.match(session, /public synchronized boolean micStart\(\)/); assert.match(session, /public void micArm\(/); assert.match(session, /public void micStop\(\)/);
    assert.match(fs.readFileSync(path.join(dir, 'AndroidManifest.xml'), 'utf8'), /MODIFY_AUDIO_SETTINGS/);
    assert.match(panel, /typeof bridge\.micStart === 'function'/);   // old installs without the native mic still use the browser path
    assert.match(panel, /window\.knowuraClip/);
});

test('assistant panel voice: failures are shown on screen, the keyboard shrinks the panel, and it animates in and out', () => {
    const panel = pub('assistant.html');
    assert.doesNotMatch(panel, /id="dbg"/);                                   // no debug trail any more
    assert.match(panel, /Didn\\'t catch that/);
    assert.match(panel, /--sheetMax/); assert.match(panel, /function fit\(\)/);    // shrinks to the room above the keyboard
    assert.doesNotMatch(panel, /translateY\(var\(--kb/);                      // and is no longer pushed up the screen
    assert.match(panel, /function playEnter/); assert.match(panel, /\.stack\.leaving/);
});

test('assistant panel motion: spring easing, state-aware orb, live waveform, ripples and reduced-motion support', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /linear\(/); assert.match(panel, /--spring/);
    assert.match(panel, /id="bars"/); assert.match(panel, /data-state="listening"/);
    assert.match(panel, /\.orb-wrap\.thinking::after/); assert.match(panel, /\.orb-wrap\.speaking/);
    assert.match(panel, /getComputedStyle\(b\)\.position === 'static'/);        // ripples never override absolutely placed buttons
    assert.match(panel, /prefers-reduced-motion/);
});

test('assistant panel refreshes itself when the site has a newer build (the phone keeps the page loaded between uses)', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /version\.json\?_=/); assert.match(panel, /newerSiteExists/); assert.match(panel, /location\.reload\(\)/);
    assert.match(panel, /if \(resume\) return;/);   // never mid picker
});

test('the secret menu offers a password-free owner switch for the owner Google account, and sign-in never turns it on', () => {
    const app = pub('index.html');
    assert.match(app, /id="ownerGoogleRow"/); assert.match(app, /function enableOwnerWithGoogle/);
    assert.doesNotMatch(app, /if \(data\.ownerToken\) setOwnerUnlocked/);        // no automatic owner mode
    const rewrites = require('../vercel.json').rewrites.map((r) => `${r.source}>${r.destination}`).join(' ');
    assert.ok(rewrites.includes('/.netlify/functions/owner-enable>/api/misc?op=owner-enable'));
});

test('the app refreshes itself when it comes back to the screen and the site has a newer build', () => {
    const app = pub('index.html');
    assert.match(app, /function staysCurrent|staysCurrent\(\)/); assert.match(app, /version\.json\?_=/);
    assert.match(app, /New version ready/); assert.match(app, /pageshow/);
    const headers = require('../vercel.json').headers.filter((h) => h.headers.some((x) => x.key === 'Cache-Control' && x.value === 'no-cache')).map((h) => h.source);
    for (const src of ['/', '/assistant', '/version.json']) assert.ok(headers.includes(src), src);   // always revalidated
});

test('the Android panel reloads a stale page when it opens, so deploys always show', () => {
    const java = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/KnowuraSession.java'), 'utf8');
    assert.match(java, /loadedAt/); assert.match(java, /boolean stale = !resuming/); assert.match(java, /pageFailed \|\| stale/);
});

test('the assistant panel shows which build it is running', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /id="buildTag"/); assert.match(panel, /'build ' \+/);
});

test('files picked for the assistant panel survive the picker: copied to app storage, panel re-shown through the service, page fetches them', () => {
    const dir = path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app');
    const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(read('PickedFiles.java'), /copyIn\(/);
    assert.match(read('FilePickActivity.java'), /PickedFiles\.copyIn/); assert.match(read('FilePickActivity.java'), /KnowuraSession\.filesPicked/);
    assert.match(read('KnowuraInteractionService.java'), /showSession\(null, 0\)/);
    const s = read('KnowuraSession.java');
    assert.match(s, /shouldInterceptRequest/); assert.match(s, /\/__kw_file\//); assert.match(s, /static void reopen\(/); assert.match(s, /public void pickedDone\(\)/);
    assert.match(s, /if \(!pageReady\) return;/);
    const panel = pub('assistant.html');
    assert.match(panel, /window\.knowuraPicked/); assert.match(panel, /\/__kw_file\//); assert.match(panel, /bridge\.pickedDone/);
});

test('Minimize turns the assistant into a floating bubble over other apps (overlay permission, no accessibility)', () => {
    const dir = path.join(__dirname, '..', 'android/app/src/main');
    const manifest = fs.readFileSync(path.join(dir, 'AndroidManifest.xml'), 'utf8');
    assert.match(manifest, /SYSTEM_ALERT_WINDOW/); assert.match(manifest, /\.BubbleService/); assert.match(manifest, /\.OverlayPermissionActivity/);
    assert.doesNotMatch(manifest, /BIND_ACCESSIBILITY_SERVICE/);
    const bubble = fs.readFileSync(path.join(dir, 'java/com/knowura/app/BubbleService.java'), 'utf8');
    assert.match(bubble, /TYPE_APPLICATION_OVERLAY/); assert.match(bubble, /snapToEdge/); assert.match(bubble, /dismiss\(\)/);
    assert.match(bubble, /R\.drawable\.ic_launcher_foreground/); assert.doesNotMatch(bubble, /quadTo/);   // Knowura's own logo, not a generic sparkle
    const session = fs.readFileSync(path.join(dir, 'java/com/knowura/app/KnowuraSession.java'), 'utf8');
    assert.match(session, /public void minimize\(\)/); assert.match(session, /Settings\.canDrawOverlays/); assert.match(session, /BubbleService\.hide\(\)/);
    const panel = pub('assistant.html');
    assert.match(panel, /typeof bridge\.minimize === 'function'/); assert.match(panel, /bridge\.minimize\(\)/);
});

test('the AI reply reveal animation never leaves a clip on the message (the avatar sits outside the bubble)', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /\.msg\.reveal \{ animation: kwMsgL \.42s var\(--spring\) both, kwReveal \.8s cubic-bezier\(\.2,\.8,\.2,1\) backwards;/);
});

test('pulling the handle up grows the sheet to the full screen, drops the keyboard, then opens the app', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /async function expandAndOpen/); assert.match(panel, /ae\.blur\(\)/);
    assert.match(panel, /body\.expanding \.sheet/); assert.match(panel, /sheet\.style\.height = '100vh'/);
    assert.match(panel, /window\.__resetSheet/);   // a fresh open is back to normal size
});

test('the call buttons are equal in size and share one shadow direction; no glow halos; build tag hidden by default', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /#voiceView \.call-controls \.mic-btn \{ width: 64px; height: 64px;/);
    assert.match(panel, /\.mic-btn\.end-call svg \{ transform: none; \}/); /* the pixel handset is already drawn the right way up */
    assert.doesNotMatch(panel, /kwEdge/); assert.doesNotMatch(panel, /0 0 \d+px -\d+px rgba/);
    assert.match(panel, /\.build-tag \{ display: none;/);
});

test('opening the app from the panel is quick and clean: no cloud wait after the pull-up, panel stays until the app is up', () => {
    const panel = pub('assistant.html');
    assert.match(panel, /openAppWithChat\(true\)/); assert.match(panel, /async function openAppWithChat\(fast\)/);
    const java = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/KnowuraSession.java'), 'utf8');
    assert.match(java, /hideAfter\(550\)/); assert.match(java, /private void hideAfter\(long ms\)/);
});

test('the helper screens (picker, camera, permission prompts) live in their own task, so closing them never pulls the main Knowura app forward behind the panel', () => {
    const manifest = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    for (const name of ['FilePickActivity', 'OverlayPermissionActivity', 'PermissionActivity']) {
        const block = manifest.slice(manifest.indexOf(`android:name=".${name}"`), manifest.indexOf('/>', manifest.indexOf(`android:name=".${name}"`)));
        assert.match(block, /android:taskAffinity=""/, name);
    }
});

test('the Knowura app is opened from the panel through a hop screen, so it never stays parked in the assistant stack', () => {
    const dir = path.join(__dirname, '..', 'android/app/src/main');
    assert.match(fs.readFileSync(path.join(dir, 'java/com/knowura/app/OpenAppActivity.java'), 'utf8'), /FLAG_ACTIVITY_NEW_TASK/);
    assert.match(fs.readFileSync(path.join(dir, 'AndroidManifest.xml'), 'utf8'), /\.OpenAppActivity/);
    assert.match(fs.readFileSync(path.join(dir, 'java/com/knowura/app/KnowuraSession.java'), 'utf8'), /new Intent\(getContext\(\), OpenAppActivity\.class\)/);
});

test('the Windows desktop app: tray + hotkey + low-memory switches, a locked-down window, and the page adapts to it', () => {
    const dir = path.join(__dirname, '..', 'desktop');
    const main = fs.readFileSync(path.join(dir, 'main.js'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.match(main, /app\.disableHardwareAcceleration\(\)/); assert.match(main, /max-old-space-size/); assert.match(main, /IDLE_DESTROY_MS/);
    assert.match(main, /globalShortcut\.register/); assert.match(main, /new Tray\(/); assert.match(main, /requestSingleInstanceLock/);
    assert.match(main, /contextIsolation: true/); assert.match(main, /nodeIntegration: false/); assert.match(main, /sandbox: true/);
    assert.match(main, /setPermissionRequestHandler/); assert.match(main, /will-navigate/);
    assert.match(main, /knowura\.vercel\.app\/assistant/);
    assert.ok(pkg.devDependencies.electron && pkg.devDependencies['electron-builder']);
    assert.ok(fs.existsSync(path.join(dir, 'package-lock.json')) && fs.existsSync(path.join(dir, 'build', 'icon.png')));
    const preload = fs.readFileSync(path.join(dir, 'preload.js'), 'utf8');
    assert.match(preload, /contextBridge\.exposeInMainWorld\('KnowuraDesk'/); assert.doesNotMatch(preload, /require\('fs'\)|child_process/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', '.github/workflows/windows-app.yml'), 'utf8'), /windows-latest/);
    const panel = pub('assistant.html');
    assert.match(panel, /window\.KnowuraDesk/); assert.match(panel, /body\.desktop/); assert.match(panel, /desk\.hide\(\)/); assert.match(panel, /desk\.openApp\(path\)/);
});

test('the Windows popup is see-through by default (no black rectangle), with a tray switch back to the low-memory opaque mode', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'desktop/main.js'), 'utf8');
    assert.match(main, /transparent: !!prefs\.transparent/); assert.match(main, /backgroundColor: prefs\.transparent \? '#00000000'/);
    assert.match(main, /if \(!prefs\.transparent\) app\.disableHardwareAcceleration\(\)/);   // transparency needs the GPU compositor
    assert.match(main, /See-through window/); assert.match(main, /transparent=1/);
    const panel = pub('assistant.html');
    assert.match(panel, /body\.desktop\.transparent/); assert.match(panel, /classList\.add\('transparent'\)/);
});

test('desktop hotkeys: Alt+Space opens the text box, Ctrl+Space opens voice mode, and the page honours both', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'desktop/main.js'), 'utf8');
    assert.match(main, /text: \['Alt\+Space', 'Control\+Alt\+K'\]/); assert.match(main, /voice: \['Control\+Space', 'Control\+Alt\+V'\]/);
    assert.match(main, /async function hotkey\(mode\)/); assert.match(main, /mode=\$\{mode === 'text' \? 'text' : 'voice'\}/);
    const panel = pub('assistant.html');
    assert.match(panel, /window\.knowuraMode = /); assert.match(panel, /async \(hasMic, resume, mode\)/); assert.match(panel, /startMode === 'text'/);
    assert.match(panel, /get view\(\)/);
});

test('desktop file handoff hooks reuse the composer path and stay desktop-only', () => {
    const panel = pub('assistant.html');
    for (const n of ['knowuraAttachBegin', 'knowuraAttachChunk', 'knowuraAttachEnd', 'knowuraAttach'])
        assert.match(panel, new RegExp('window\\.' + n + ' = '));
    assert.match(panel, /window\.knowuraReady = true/);
    assert.match(panel, /document\.body\.classList\.contains\('desktop'\)/);
    assert.match(panel, /attachCtl\.add\(\[file\]\)/);
    assert.match(panel, /get attachments\(\)/);
});

test('desktop browser sign-in reuses the device link', () => {
    const panel = pub('assistant.html'), idx = pub('index.html');
    assert.match(panel, /bridge\?\.installId\?\.\(\) \|\| desk\?\.installId\?\.\(\) \|\| ''/);
    assert.match(panel, /desk\.signInBrowser\(\)/); assert.match(panel, /Sign in with browser/);
    assert.match(panel, /Sign in in the app or in your browser\. Either way it shows up here\./);
    assert.match(panel, /Signed in as /); assert.match(panel, /installId, unlink: true/);
    assert.doesNotMatch(panel, /classList\.add\('native'\)[^;]*desk/);
    assert.match(idx, /syncAssistantLink\(\);   \/\/ a browser opened with \?kwdev=/);
});

test('every icon is from the Pixel set (CC BY 4.0) or drawn on its grid, and the credit ships', () => {
    const app = pub('index.html');
    const sprite = app.match(/<svg style="display:none" aria-hidden="true">[\s\S]*?<\/svg>/)[0];
    const ids = [...sprite.matchAll(/<symbol id="icon-([a-z-]+)" viewBox="0 0 32 32">/g)].map(m => m[1]);
    assert.ok(ids.length >= 38, 'sprite has the pixel icons');
    assert.equal(new Set(ids).size, ids.length, 'no duplicate symbol ids');
    assert.doesNotMatch(sprite, /viewBox="0 0 24 24"/, 'no old stroke icons left in the sprite');
    // every <use href="#icon-x"> the pages and scripts reference exists
    for (const f of ['index.html', 'assistant.html', 'assets/attach/attach.js']) {
        for (const m of pub(f).matchAll(/#icon-([a-z-]+)/g)) assert.ok(ids.includes(m[1]), `${f} uses #icon-${m[1]} which is not in the sprite`);
    }
    assert.match(pub('assistant.html'), /d="M11 3L13 3/); assert.match(app, /const PB_ARROW = \[11, 3, 13, 3/);
    assert.match(app, />Pixel icons<\/a> by Streamline, <a[^>]*>CC BY 4\.0</);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'scripts/pixel-icons/build.js')));
});

test('search engines can find Knowura: robots, sitemap, description, canonical and structured data', () => {
    const root = path.join(__dirname, '..', 'public');
    const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
    assert.match(robots, /Allow: \//); assert.match(robots, /Sitemap: https:\/\/knowura\.vercel\.app\/sitemap\.xml/);
    assert.match(robots, /Disallow: \/assistant/); assert.doesNotMatch(robots, /Disallow: \/\s*$/m);
    const sm = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
    for (const u of ['/', '/terms', '/privacy', '/eula', '/dmca']) assert.ok(sm.includes(`<loc>https://knowura.vercel.app${u}</loc>`), u);
    const h = pub('index.html');
    assert.match(h, /<meta name="description" content="Knowura is a free AI study helper/);
    assert.match(h, /<link rel="canonical" href="https:\/\/knowura\.vercel\.app\/">/);
    assert.doesNotMatch(h, /<meta name="robots" content="[^"]*noindex/);
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.ok(ld['@graph'].some(n => n['@type'] === 'WebSite' && n.name === 'Knowura'));
    for (const f of ['terms', 'privacy', 'eula', 'dmca']) assert.match(pub(f + '.html'), /rel="canonical"/);
    for (const f of ['assistant.html', '404.html', 'preview.html']) assert.match(pub(f), /noindex/);
    const llms = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
    assert.match(llms, /^# Knowura AI\n\n> /); assert.match(llms, /https:\/\/knowura\.vercel\.app\/terms/);
    assert.ok(!fs.existsSync(path.join(root, 'llm.txt')), 'only llms.txt ships');
});

test('the home page carries the Google Search Console verification tag', () => {
    assert.match(pub('index.html'), /<meta name="google-site-verification" content="9vt2JE-QknnLcxWJikBuNVfQzwLf875Vr40s72cNTpE"/);
});

test('the Android dismiss target draws a pixel X (no smooth lines left)', () => {
    const j = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/java/com/knowura/app/BubbleService.java'), 'utf8');
    assert.match(j, /21x21 pixel grid/); assert.match(j, /drawRect\(ox \+ k\[0\] \* cell/);
    assert.doesNotMatch(j, /c\.drawLine\(cx - d/);
});

test('boot counter: once per session, main page only, waits for the app, never traps the user', () => {
    const h = pub('index.html');
    assert.equal((h.match(/id="boot"/g) || []).length, 1);
    assert.ok(h.indexOf('<body>\n<div id="boot" class="boot" aria-hidden="true">') > 0, '#boot is the first child of <body>');
    for (const t of ['waking the tutor', 'warming up the models', 'loading your notes', 'ready to learn']) assert.ok(h.includes(`<li>${t}</li>`), t);
    // the gate runs first in <head>: session flag, reduced motion, main page only, 8 s failsafe
    const head = h.slice(h.indexOf('<head>'), h.indexOf('</head>'));
    assert.ok(head.indexOf('is-booting') < head.indexOf('<style'), 'gate script comes before any styles');
    assert.match(head, /sessionStorage\.getItem\('knowura-booted'\)/); assert.match(head, /prefers-reduced-motion: reduce/);
    assert.match(head, /\^\\\/\(index\\\.html\)\?\$/); assert.match(head, /setTimeout\(function \(\) \{[\s\S]*?\}, 8000\)/);
    // waits for load + fonts + the app, at least 1300 ms, hard cap 7000 ms
    assert.match(h, /var MIN = 1300, CAP = 7000/); assert.match(h, /ready\.load && ready\.fonts && ready\.app && t >= MIN/);
    assert.match(h, /document\.dispatchEvent\(new Event\('knowura:ready'\)\)/); assert.match(h, /window\.kwBootDone\?\.\(\);/);
    assert.match(h, /clip-path: inset\(0 0 100% 0\)/); assert.match(h, /setAttribute\('inert', ''\)/);
    // uses the app's colour tokens and the self-hosted pixel font; no old spinner loader left
    assert.match(h, /\.boot-num \{ font-size: min\(38vw, 48vh\); line-height: \.82; letter-spacing: -\.04em;/);
    assert.match(h, /var\(--cyan, #22e5ff\)/); assert.match(h, /var\(--ink, #000\)/);
    assert.doesNotMatch(h, /kw-boot|kwb-/);
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'public/sw.js'), 'utf8').includes('boot'), false, 'offline review is independent of the intro');
});

test('study mode, reply tools, follow-ups, streaks, weak spots and accessibility are wired', () => {
    const h = pub('index.html'), st = fs.readFileSync(path.join(__dirname, '..', 'functions/_lib/_study.js'), 'utf8'), ai = fs.readFileSync(path.join(__dirname, '..', 'functions/ask-ai.js'), 'utf8');
    // the AI reply badge is the Knowura logo, not a letter
    assert.match(h, /\.ai::before \{[^}]*url\(\/assets\/brand\/k-mark\.svg\)/); assert.doesNotMatch(h, /content: 'K'/);
    assert.match(pub('assets/ui/app-ui.css'), /k-mark\.svg/, 'the assistant panel gets the same badge');
    // study mode: the voice-mode orb is the avatar, the server gets the flag and only trusts a real boolean
    assert.match(h, /id="studyStrip"[^>]*>[^]*?bloub-cercle-neutre-bleu\.gif/); assert.match(h, /studyMode: !!settings\.studyMode/);
    assert.match(st, /STUDY_MODE_PROMPT/); assert.match(ai, /body\.studyMode === true \? STUDY_MODE_PROMPT/);
    // reply tools and follow-ups
    for (const f of ['regenerateLast', 'addReplyTools', 'loadFollowups', 'clearReplyTools']) assert.match(h, new RegExp('function ' + f));
    assert.match(h, /addReplyTools\(thinking, text, reply, atts\.length > 0\)/);
    // streaks + spaced weak spots + photo to quiz
    for (const f of ['markStudyDay', 'weakAdd', 'weakRate', 'startWeakReview', 'refreshStudyHome', 'quizFromPhoto']) assert.match(h, new RegExp('function ' + f));
    assert.match(h, /const WEAK_DAYS = \[1, 3, 7, 14\]/); assert.match(h, /weakAdd\(q\);/); assert.match(h, /label: 'Quiz from a photo'/);
    // accessibility
    assert.match(h, /data-group="textScale"/); assert.match(h, /data-group="contrast"/); assert.match(h, /function showShortcuts/); assert.match(h, /e\.altKey && !e\.ctrlKey/);
    for (const id of ['refresh', 'thumb-up', 'thumb-down', 'study']) assert.match(h, new RegExp('<symbol id="icon-' + id + '"'));
});

test('the assistant panel has the same study features, and the shared quiz code never calls helpers the panel lacks', () => {
    const a = pub('assistant.html'), ui = pub('assets/ui/app-ui.js');
    // quiz/flashcard code is shared with the panel, so everything it calls must ship in the same file
    for (const f of ['weakAdd', 'weakRate', 'markStudyDay', 'refreshStudyHome', 'startWeakReview']) assert.match(ui, new RegExp('function ' + f), f + ' ships with the shared UI');
    assert.doesNotMatch(ui, /const store =/, 'no clash with the panel\'s own store()');
    assert.match(a, /id="studyBtn"/); assert.match(a, /id="studyStrip"[^>]*>[^]*?bloub-cercle-neutre-bleu\.gif/); assert.match(a, /studyMode: studyOn/);
    for (const f of ['regenerate', 'loadFollowups', 'addReplyActions', 'applyLook', 'toggleStudy']) assert.match(a, new RegExp('function ' + f));
    assert.match(a, /window\.KnowuraFeedback\?\.createPanel/); assert.match(a, /feedback\?\.open\('like'\)/); assert.match(a, /feedback\?\.open\('dislike'\)/);
    assert.doesNotMatch(a, /id="(aaBtn|hcBtn|themeBtn)"/, 'no display settings in the panel: it follows the main app'); assert.match(a, /function applyLook/); assert.match(a, /applyLook\(prefs\)/); assert.match(a, /Quiz from a photo/); assert.match(a, /id="studyHome"/);
});

test('retro pack: Konami green terminal, CRT scanlines, 8-bit sounds, pixel burst and press-into-shadow buttons', () => {
    const h = pub('index.html'), a = pub('assistant.html'), ui = pub('assets/ui/app-ui.js'), css = pub('assets/ui/app-ui.css');
    // the code lives in the shared files, so the assistant panel gets it too
    for (const f of ['kwRetroSet', 'kwSfx', 'kwPixelBurst', 'kwTerminal']) assert.match(ui, new RegExp('function ' + f));
    assert.match(ui, /'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'/);
    assert.match(ui, /square/); assert.doesNotMatch(ui, /new Audio\(|\.mp3|\.wav/, 'sounds are synthesised, no files');
    assert.match(css, /html\.term \{ --dark: #000/); assert.doesNotMatch(css, /html\.term \{ filter:/, 'no full-screen filter: it made the green theme heavy on phones');
    assert.match(css, /knowura@alpha:~\$ \.\/learn --wip/); assert.match(css, /@media \(min-width: 701px\)/, 'the wip dressing is desktop-only'); assert.match(css, /html\.crt::after/); assert.match(css, /html\.lite\.crt:not\(\.term\)::after/);
    assert.match(css, /\.btn-ui:not\(:disabled\):active/); assert.match(css, /prefers-reduced-motion: reduce\) \{ \.pxburst/);
    // saved state is applied before first paint on both pages
    for (const html of [h, a]) { assert.match(html, /var th = localStorage\.getItem\('knowura_theme'\)/); assert.match(html, /if \(th === 'light'\) r\.classList\.add\('light'\); if \(th === 'terminal'\) r\.classList\.add\('term'\)/); }
    // sounds ride on haptic(), and are off until the user turns them on
    assert.match(h, /if \(typeof kwSfx === 'function'\) kwSfx\(kind\)/); assert.match(a, /kwSfx\(kind === 'tick' \? 'tap' : kind\)/);
    assert.match(ui, /crt: 'off', sfx: 'off'/); assert.match(h, /data-group="crt"/); assert.match(h, /data-group="sfx"/);
});

test('themes: dark is the default, light is generated from the real styles, terminal is a secret theme in the list', () => {
    const h = pub('index.html'), a = pub('assistant.html'), ui = pub('assets/ui/app-ui.js');
    for (const html of [h, a]) { assert.match(html, /href="\/assets\/ui\/theme-light\.css"/); assert.match(html, /href="\/assets\/ui\/theme-term\.css"/); }
    const light = pub('assets/ui/theme-light.css'), term = pub('assets/ui/theme-term.css');
    assert.match(light, /^\/\* GENERATED by scripts\/build-themes\.js/); assert.match(light, /html\.light /); assert.match(term, /html\.term /);
    assert.match(h, /html\.light \{ --dark: #eaf1fc/); assert.match(h, /html\.lite\.light \{ --panel: rgba\(255, 255, 255/, 'Lite mode keeps light panels light');
    for (const f of ['kwSetTheme', 'kwTheme', 'kwTermUnlocked', 'kwTerminal']) assert.match(ui, new RegExp('function ' + f));
    assert.match(ui, /\|\| 'dark'/); assert.match(ui, /knowura_term_unlocked/);
    assert.match(h, /data-group="theme" data-value="dark"/); assert.match(h, /id="themeTermPill"[^>]*hidden/); assert.match(h, /function setTheme/);
    assert.match(a, /kwSetTheme\(p\.theme/);
    assert.match(h, /theme: settings\.theme, textScale: settings\.textScale, contrast: settings\.contrast/); // the main app sends its look to the panel
});

test('repo layout: helpers live in functions/_lib, moved icons are redirected, and nothing points at a missing file', () => {
    const root = path.join(__dirname, '..');
    assert.ok(fs.existsSync(path.join(root, 'functions/_lib/_util.js')) && !fs.existsSync(path.join(root, 'functions/_util.js')));
    const loose = fs.readdirSync(path.join(root, 'functions')).filter(f => f.startsWith('_') && f.endsWith('.js'));
    assert.deepEqual(loose, [], 'helpers belong in functions/_lib so the folder only holds endpoints');
    const vercel = require('../vercel.json'), netlify = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
    for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'mstile-150x150.png', 'favicon-48x48.png']) {
        assert.ok(fs.existsSync(path.join(root, 'public/assets/icons', f)), f + ' is in assets/icons');
        assert.ok(vercel.redirects.some(r => r.source === '/' + f && r.destination === '/assets/icons/' + f && r.permanent), 'vercel redirect for ' + f);
        assert.match(netlify, new RegExp('from = "/' + f.replace('.', '\\.') + '"\\n  to = "/assets/icons/' + f.replace('.', '\\.') + '"\\n  status = 301'));
    }
    // every icon the manifest and the pages name exists on disk
    for (const m of JSON.parse(pub('site.webmanifest')).icons) assert.ok(fs.existsSync(path.join(root, 'public', m.src)), m.src);
    for (const f of ['index.html', 'terms.html', 'privacy.html', 'eula.html', 'dmca.html', '404.html'])
        for (const m of pub(f).matchAll(/(?:href|content)="(\/[^"?#]+\.(?:png|svg|ico))/g)) assert.ok(fs.existsSync(path.join(root, 'public', m[1])), f + ' -> ' + m[1]);
});

test('assistant PC action: feature-detected, sent only on "on"/"off", runs the desktop bridge after saving the chat', () => {
    const a = pub('assistant.html');
    assert.match(a, /typeof window\.KnowuraDesk\?\.pcTask === 'function' && !!window\.KnowuraDesk\.pcEnabled\(\)/);
    assert.match(a, /pc: pcAvailable\(\) \? 'on' : \(pcInDesktopApp\(\) \? 'off' : undefined\)/);
    assert.match(a, /<div class="pc-task"><b>Mochi:<\/b> ' \+ escapeHtml\(pcTask\)/);
    assert.match(a, /window\.KnowuraDesk\.pcTask\(pcTask\)/); assert.match(a, /const pcGo = !!pcTask && pcAvailable\(\)/);
    assert.ok(a.indexOf('persist(); scrollChat();') < a.indexOf('window.KnowuraDesk.pcTask(pcTask)'), 'the chat is saved before the panel closes');
});

test('historical welcome screen is excluded from chat previews while archived controls remain disabled', () => {
    const h = pub('index.html'), archive = pub('first-version/index.html');
    const history = JSON.parse(pub('assets/data/commit-history-before-e0d656b.json'));
    assert.match(h, /showMenuView\('history'\)/);
    assert.match(h, /data-view="history"/);
    const initialPreview = h.match(/<img id="historyPreviewImage"[^>]*>/)?.[0];
    assert.ok(initialPreview, 'the historical preview image element exists');
    assert.doesNotMatch(initialPreview, /\ssrc=/, 'a historical login/welcome image cannot flash before metadata loads');
    assert.match(initialPreview, /\shidden(?:\s|>)/);
    assert.match(h, /id="historyPreviewFallback"[^>]*>No chat preview available<\/div>/);
    assert.equal(history.commits.filter(commit => commit.chatUiPreview === true).length, 0);
    assert.match(h, /id="historyPlayButton"[^>]*aria-label="Play historical chat preview slideshow"[^>]*aria-pressed="false"[^>]*onclick="toggleHistorySlideshow\(\)"/);
    assert.match(h, /Static preview · no code runs/);
    assert.match(h, /Only commits with a matching chat UI snapshot show an image/);
    assert.doesNotMatch(h, /id="firstVersionFrame"/);
    assert.match(archive, /2f198d73e8d13668d58cb345b92a1efe6928df51/);
    const prompt = archive.match(/<input\b[^>]*id="userInput"[^>]*>/)?.[0];
    const send = archive.match(/<button\b[^>]*id="sendBtn"[^>]*>/)?.[0];
    assert.ok(prompt && send, 'archived prompt and Send control exist');
    for (const control of [prompt, send]) {
        assert.match(control, /\sdisabled(?:\s|>)/, 'control is natively disabled');
        assert.match(control, /aria-disabled="true"/, 'disabled state is explicit to assistive technology');
        assert.match(control, /aria-describedby="archiveControlsStatus"/);
    }
    assert.match(archive, /#userInput:disabled \{[^}]*background:/);
    assert.match(archive, /#sendBtn:disabled \{[^}]*filter:/);
    assert.match(archive, /id="archiveControlsStatus" class="visually-hidden"/);
    assert.doesNotMatch(archive, /<script\b|<form\b|https?:\/\/|gsk_[A-Za-z0-9]{20,}/i);
});

test('current app screenshot is a separate genuine static capture outside the historical timeline', () => {
    const h = pub('index.html');
    const history = JSON.parse(pub('assets/data/commit-history-before-e0d656b.json'));
    const card = h.indexOf('<section id="currentAppScreenshot"');
    const content = h.indexOf('<div class="history-content">', card);
    const timeline = h.indexOf('<section id="historyBrowser"', content);
    assert.ok(card >= 0 && card < content && content < timeline, 'current screenshot card is before and outside the timeline');
    assert.match(h, /<h3 id="currentAppScreenshotTitle"[^>]*>Current app screenshot<\/h3>/);
    assert.match(h, /Fresh guest demo · separate from the historical timeline\./);
    assert.match(h, /src="\/assets\/images\/current-app-screenshot-demo\.png"/);
    assert.equal(history.commits.some(commit => commit.indexPreview === '/assets/images/current-app-screenshot-demo.png'), false);
    const image = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'images', 'current-app-screenshot-demo.png'));
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('history preview browses all commits before e0d656b, plays inert index snapshots, and preserves mobile frame sizing', () => {
    const h = pub('index.html');
    const history = JSON.parse(pub('assets/data/commit-history-before-e0d656b.json'));
    const slideDir = path.join(__dirname, '..', 'public', 'assets', 'history-slides');
    assert.equal(history.boundaryRelease, 'e0d656b');
    assert.equal(history.count, 216);
    assert.equal(history.count, history.commits.length);
    assert.equal(history.commits.filter(commit => commit.isMerge).length, 17);
    assert.equal(history.commits[0].sha, '2f198d73e8d13668d58cb345b92a1efe6928df51');
    assert.equal(history.commits[history.commits.length - 1].shortSha, '6ee692e');
    assert.equal(history.commits.some(commit => commit.sha.startsWith('e0d656b')), false);
    assert.equal(history.commits[0].indexPreviewSource, 'index.html');
    assert.equal(history.commits.at(-1).indexPreviewSource, 'public/index.html');
    assert.notEqual(history.commits[0].chatUiPreview, true);
    assert.equal(history.commits.filter(commit => commit.chatUiPreview === true).length, 0);
    assert.ok(history.indexPreviewImageCount > 0);
    assert.ok(history.indexPreviewSlideCount > 0);
    assert.equal(new Set(history.commits.map(commit => commit.indexPreviewHash)).size, history.indexPreviewImageCount);
    assert.equal(new Set(history.commits.map(commit => commit.indexPreview)).size, history.indexPreviewImageCount);
    assert.equal(history.commits.filter(commit => commit.indexPreviewChanged).length, history.indexPreviewSlideCount);
    assert.deepEqual(fs.readdirSync(slideDir).sort(), [...new Set(history.commits.map(commit => path.basename(commit.indexPreview)))].sort());
    let lastSlide = 0;
    for (const commit of history.commits) {
        assert.match(commit.indexPreview, /^\/assets\/history-slides\/[a-f0-9]{64}\.webp$/);
        assert.match(commit.indexPreviewHash, /^[a-f0-9]{64}$/);
        assert.ok(['index.html', 'public/index.html'].includes(commit.indexPreviewSource));
        if (commit.indexPreviewChanged) lastSlide++;
        assert.equal(commit.indexPreviewSlide, lastSlide);
        const bytes = fs.readFileSync(path.join(__dirname, '..', 'public', commit.indexPreview.slice(1)));
        assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', `valid static image for ${commit.shortSha}`);
    }
    for (const id of ['historyBrowser', 'historyPrevious', 'historyNext', 'historyScrubber', 'historyCommitTitle', 'historyCommitNote', 'historyPreviewImage', 'historyPlayButton', 'historySlidePosition']) assert.match(h, new RegExp(`id="${id}"`));
    assert.match(h, /id="historyPreviewFallback"[^>]*>No chat preview available<\/div>/);
    assert.match(h, /\.history-preview-image\[hidden\] \{ display: none; \}/);
    assert.match(h, /Browse every commit note\. Only matching chat UI snapshots appear; play steps through changes\./);
    assert.match(h, /event\.key === 'ArrowLeft'/);
    assert.match(h, /event\.key === 'ArrowRight'/);
    assert.match(h, /function toggleHistorySlideshow\(\)/);
    assert.match(h, /const HISTORY_SLIDESHOW_MS = 3000/);
    assert.match(h, /const isChatPreview = commit\.chatUiPreview === true/);
    assert.match(h, /image\.removeAttribute\('src'\)/);
    assert.match(h, /fallback\.textContent = 'No chat preview available'/);
    assert.match(h, /position\.textContent = `Change \$\{String\(slide\)\.padStart\(2, '0'\)\}/);
    assert.doesNotMatch(h, /preferredChat|const chatPreview/);
    assert.match(h, /item\.commit\.indexPreviewChanged/);
    assert.match(h, /aria-pressed', 'true'/);
    assert.match(h, /stopHistorySlideshow\(\)/);
    assert.match(h, /@media \(min-width: 681px\) and \(min-height: 501px\)/);
    assert.match(h, /\.hamburger-panel\.history-open \.hamburger-modal-card/);
    assert.match(h, /\.hamburger-panel\.history-open \.hamburger-modal-card \{ max-height: calc\(100vh - 20px\); max-height: calc\(100dvh - 20px\); \}/);
    assert.match(h, /\.history-preview-frame \{ height: 42vh; min-height: 250px; \}/);
    assert.doesNotMatch(h, /id="firstVersionFrame"/);
    assert.match(h, /if \(name === 'history'\) void loadCommitHistory\(\);/);
});

test('phone layout: full-bleed app, safe areas, compact cookie bar, landscape phones use the mobile layout', () => {
    const h = pub('index.html');
    const mq = '(max-width: 680px), (max-height: 500px) and (max-width: 960px) and (pointer: coarse)';
    assert.ok(!h.includes('@media (max-width: 680px) {'), 'every 680px rule also covers landscape phones');
    assert.equal(h.split("window.matchMedia('" + mq + "')").length - 1, 1);
    assert.equal(h.split("window.matchMedia?.('" + mq + "')").length - 1, 1);
    const pass = h.slice(h.indexOf('PHONE PASS'));
    assert.match(pass, /\.chat-container \{ border: 0; border-radius: 0; box-shadow: none; padding-top: env\(safe-area-inset-top\); \}/);
    assert.match(pass, /\.cookie-banner \{\s*flex-direction: row;/);
    assert.match(pass, /#pbEffortBtn span, #pbStudyBtn span \{ display: none; \}/);
    assert.match(pass, /select \{ font-size: 16px; \}/, 'inputs are 16px so iOS does not zoom on focus');
    assert.match(h, /\.pb-input \{[^}]*min-height: 44px;/);
    assert.ok(!h.includes('public/assets/audio'), 'no developer-only tip shown to users');
});
