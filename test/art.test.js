// Tests du mode artiste sans réseau : Gemini, Cloudflare et Supabase sont simulés.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { draw } = require('../lib/art');
const { plan, suggest, describe } = require('../lib/studio');
const { study, POINTS } = require('../lib/anatomy');

const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';
const AUTH = 'Bearer jeton';
const sketch = { kind: 'new', prompt: 'A girl runs.' };
const decision = { action: 'new', reply: 'Go !', prompts: ['one', 'two', 'three'], subject: 'figure', style: 'clean', format: 'portrait', pick: 1, face: [], faces: false, title: 'Course' };
const realFetch = global.fetch;
let calls;

function mock({ credit = [200, 12], picture = [200, { result: { image: '/9j/QUJD' } }], words = [200, decision] } = {}) {
  calls = [];
  global.fetch = async (url, options) => {
    const isForm = options.body instanceof FormData;
    const body = isForm ? Object.fromEntries(options.body) : JSON.parse(options.body);
    const service = url.includes('/rpc/') ? 'supabase' : url.includes('cloudflare') ? 'cloudflare' : 'gemini';
    calls.push({ service, authorization: options.headers.Authorization, body });
    const answer = { choices: [{ message: { content: typeof words[1] === 'string' ? words[1] : JSON.stringify(words[1]) } }] };
    const [status, reply] = { supabase: credit, cloudflare: picture, gemini: [words[0], answer] }[service];
    return new Response(JSON.stringify(reply), { status });
  };
}
const drawing = () => calls.find(call => call.service === 'cloudflare');
const say = (text, more) => ({ messages: [{ role: 'user', text }], ...more });

beforeEach(() => {
  process.env.AYA_API_KEY = 'cle-gemini';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'compte';
  process.env.CLOUDFLARE_API_TOKEN = 'cle-cloudflare';
  console.error = () => {};
  mock();
});
afterEach(() => { global.fetch = realFetch; });

// ── Dessiner ─────────────────────────────────────────────────────────────────
test('dessine un croquis au format demandé', async () => {
  const result = await draw({ ...sketch, format: 'landscape' }, AUTH);
  assert.deepEqual(result, { status: 200, body: { image: 'data:image/jpeg;base64,/9j/QUJD', remaining: 12 } });
  assert.match(drawing().body.prompt, /A girl runs\./);
  assert.deepEqual([drawing().body.width, drawing().body.height], ['1360', '768']);
  assert.equal(drawing().body.input_image_0, undefined);
});

test('chaque rendu a ses consignes, et les têtes d’un crayonné restent vides sauf demande', async () => {
  const promptOf = async body => { mock(); await draw({ ...sketch, ...body }, AUTH); return drawing().body.prompt; };
  assert.match(await promptOf({ style: 'clean' }), /ink line art/);
  assert.match(await promptOf({ style: 'mannequin' }), /mannequin/);
  assert.match(await promptOf({ style: 'rough' }), /no eyes/);
  assert.doesNotMatch(await promptOf({ style: 'rough', faces: true }), /no eyes/);
  assert.doesNotMatch(await promptOf({ style: 'rough', subject: 'scene' }), /no eyes|T-shirt/);
});

test('le style de l’artiste vient de sa planche, sauf pour une retouche', async () => {
  const mine = { ...sketch, style: 'mine', board: IMAGE, notes: 'loose lines' };
  await draw(mine, AUTH);
  assert.ok(drawing().body.input_image_0 && !drawing().body.input_image_1);
  assert.match(drawing().body.prompt, /^Picture 1 is a board.*loose lines/);
  mock();
  await draw({ ...mine, kind: 'convert', image: IMAGE, ratio: 1 }, AUTH);
  assert.ok(drawing().body.input_image_1);
  assert.match(drawing().body.prompt, /^Picture 1 is a board[^]*Redraw picture 2/); // la planche d'abord
  assert.match(drawing().body.prompt, /Black and white/);
  mock();
  await draw({ ...mine, colors: true }, AUTH);
  assert.match(drawing().body.prompt, /same colors of line/);
  assert.doesNotMatch(drawing().body.prompt, /Black and white/);
  mock();
  await draw({ ...mine, kind: 'edit', board: undefined, image: IMAGE, ratio: 1 }, AUTH);
  assert.equal(drawing().body.input_image_1, undefined);
  assert.equal((await draw({ ...mine, board: undefined }, AUTH)).body.error.code, 'bad_request');
  assert.equal((await draw({ ...mine, board: 'x' }, AUTH)).body.error.code, 'bad_request');
});

test('chaque service ne reçoit que sa propre clé', async () => {
  await draw(sketch, AUTH);
  await plan(say('salut'));
  assert.deepEqual(calls.map(call => [call.service, call.authorization]), [
    ['supabase', AUTH], ['cloudflare', 'Bearer cle-cloudflare'], ['gemini', 'Bearer cle-gemini']
  ]);
});

test('une image redessinée ou retouchée garde ses proportions', async () => {
  for (const kind of ['convert', 'edit']) {
    mock();
    await draw({ kind, prompt: 'lift the arm', image: IMAGE, ratio: 0.5 }, AUTH);
    assert.equal(Buffer.from(await drawing().body.input_image_0.arrayBuffer()).toString('base64'), 'iVBORw0KGgo=');
    assert.deepEqual([drawing().body.width, drawing().body.height], ['720', '1456']);
    assert.match(drawing().body.prompt, /lift the arm/);
  }
});

test('le gros plan du visage accompagne une retouche ou une photo, jamais un nouveau croquis', async () => {
  await draw({ kind: 'edit', prompt: 'x', image: IMAGE, face: IMAGE, ratio: 1 }, AUTH);
  assert.ok(drawing().body.input_image_1);
  assert.match(drawing().body.prompt, /close-up/);
  mock();
  await draw({ kind: 'convert', prompt: 'x', image: IMAGE, face: IMAGE, ratio: 1 }, AUTH);
  assert.match(drawing().body.prompt, /Redraw picture 1[^]*Picture 2 is a close-up/);
  mock();
  await draw({ kind: 'convert', prompt: 'x', image: IMAGE, face: IMAGE, ratio: 1, style: 'mine', board: IMAGE }, AUTH);
  assert.match(drawing().body.prompt, /Redraw picture 2[^]*Picture 3 is a close-up/);
  assert.ok(drawing().body.input_image_2);
  mock();
  await draw({ ...sketch, image: IMAGE, face: IMAGE }, AUTH);
  assert.equal(drawing().body.input_image_0, undefined);
});

test('un croquis d’après photo n’a ni couleurs ni ombres, sauf si les références sont ombrées', async () => {
  const photo = { kind: 'convert', prompt: 'A man with bright red hair, a blue jacket.', image: IMAGE, ratio: 1, style: 'mine', board: IMAGE };
  await draw({ ...photo, notes: 'Thin lines without any shading.' }, AUTH);
  assert.match(drawing().body.prompt, /A man with hair, a jacket\.[^]*no hatching/);
  mock();
  await draw({ ...photo, notes: 'Dense cross-hatching.' }, AUTH);
  assert.doesNotMatch(drawing().body.prompt, /no hatching/);
  mock();
  await draw({ kind: 'edit', prompt: 'Fill the hair in black.', image: IMAGE, ratio: 1 }, AUTH);
  assert.match(drawing().body.prompt, /in black/);
});

test('suit une pose ou un contour : le guide passe avant la planche de style', async () => {
  const guided = { ...sketch, control: 'pose', image: IMAGE, ratio: 0.5 };
  await draw(guided, AUTH);
  assert.match(drawing().body.prompt, /^Redraw picture 1, turning the gray mannequin into this: A girl runs\./);
  assert.deepEqual([drawing().body.width, drawing().body.height], ['720', '1456']);
  mock();
  await draw({ ...guided, control: 'outline', style: 'mine', board: IMAGE }, AUTH);
  assert.match(drawing().body.prompt, /outlines[^]*Picture 2 is a board/);
  assert.ok(drawing().body.input_image_1);
  for (const wrong of [{ control: 'depth' }, { image: undefined }, { ratio: undefined }, { kind: 'edit' }]) {
    assert.equal((await draw({ ...guided, ...wrong }, AUTH)).body.error.code, 'bad_request');
  }
});

test('un mannequin part de la construction dessinée par la page', async () => {
  await draw({ kind: 'convert', prompt: 'x', image: IMAGE, ratio: 1, style: 'mannequin', blocks: true }, AUTH);
  assert.match(drawing().body.prompt, /construction diagram[^]*mannequin/);
});

test('retente une seule fois un dessin refusé, sans décompter une image de plus', async () => {
  mock({ picture: [400, { errors: [{ message: 'Output was flagged' }] }] });
  assert.equal((await draw(sketch, AUTH)).body.error.code, 'refused');
  assert.deepEqual(calls.map(call => call.service), ['supabase', 'cloudflare', 'cloudflare']);
});

test('ne dessine jamais sans compte ou au-delà des limites', async () => {
  const cases = [
    [undefined, [200, 12], 'login_required'], [AUTH, [401, {}], 'login_required'], [AUTH, [404, {}], 'setup_needed'],
    [AUTH, [200, -1], 'user_limit'], [AUTH, [200, -2], 'global_limit'], [AUTH, [500, {}], 'upstream'], [AUTH, [200, null], 'upstream']
  ];
  for (const [auth, credit, code] of cases) {
    mock({ credit });
    assert.equal((await draw(sketch, auth)).body.error.code, code);
    assert.ok(!drawing(), code);
  }
});

test('refuse les dessins invalides sans rien décompter', async () => {
  const invalid = [
    undefined, { kind: 'video', prompt: 'x' }, { kind: 'new' }, { kind: 'convert', prompt: 'x', ratio: 1 }, { kind: 'edit', image: IMAGE, ratio: 1 },
    { kind: 'reference', prompt: 'x' }, { ...sketch, style: 'toString' }, { ...sketch, subject: 'x' }, { ...sketch, format: 'toString' },
    { kind: 'reference', prompt: 'x', image: 'http://example.com/a.png' }, { kind: 'edit', prompt: 'x', image: IMAGE, face: 'x', ratio: 1 },
    { kind: 'edit', prompt: 'x', image: IMAGE }, { kind: 'edit', prompt: 'x', image: IMAGE, ratio: 9 }, { kind: 'edit', prompt: 'x', image: IMAGE, ratio: 'x' }
  ];
  for (const body of invalid) assert.equal((await draw(body, AUTH)).body.error.code, 'bad_request');
  delete process.env.CLOUDFLARE_API_TOKEN;
  assert.equal((await draw(sketch, AUTH)).body.error.code, 'missing_art_key');
  assert.equal(calls.length, 0);
});

test('explique les refus et les pannes du générateur', async () => {
  const cases = [
    [[401, {}], 'invalid_art_key'], [[429, {}], 'rate_limited'], [[500, {}], 'upstream'],
    [[400, { errors: [{ message: 'Input prompt was flagged' }] }], 'refused'], [[200, { result: {} }], 'refused']
  ];
  for (const [picture, code] of cases) {
    mock({ picture });
    assert.equal((await draw(sketch, AUTH)).body.error.code, code);
  }
});

// ── Décider ──────────────────────────────────────────────────────────────────
test('discuter ne prépare aucun dessin', async () => {
  mock({ words: [200, { ...decision, action: 'talk', reply: 'Salut !' }] });
  const { status, body } = await plan(say('salut aya'));
  assert.equal(status, 200);
  assert.deepEqual([body.action, body.reply, body.prompts], ['talk', 'Salut !', []]);
});

test('prépare 3 croquis, ou un seul pour une retouche', async () => {
  assert.equal((await plan(say('une fille qui court'))).body.prompts.length, 3);
  mock({ words: [200, { ...decision, action: 'edit', face: [100, 200, 300, 400], pick: 2 }] });
  const { body } = await plan(say('lève le bras', { canvas: [IMAGE, IMAGE, IMAGE] }));
  assert.deepEqual([body.action, body.prompts, body.face, body.pick], ['edit', ['one'], [100, 200, 300, 400], 2]);
  assert.equal(calls[0].body.messages.at(-1).content.filter(part => part.type === 'image_url').length, 3);
});

test('montrer la construction ne prépare aucun dessin, même sans image', async () => {
  mock({ words: [200, { ...decision, action: 'build', prompts: [] }] });
  assert.deepEqual([(await plan(say('son squelette ?', { canvas: [IMAGE] }))).body.action, (await plan(say('apprends-moi le corps'))).body.action], ['build', 'build']);
});

test('une image à suivre donne toujours de nouveaux croquis', async () => {
  mock({ words: [200, { ...decision, action: 'convert', face: [1, 1, 500, 500], pose: 'She leans forward.' }] });
  const { body } = await plan(say('une samouraï', { attached: IMAGE, control: 'pose' }));
  assert.ok(body.prompts.every(prompt => prompt.endsWith(' She leans forward.')));
  assert.deepEqual([body.action, body.prompts.length, body.face], ['new', 3, null]);
  assert.match(calls[0].body.messages.at(-1).content[1].text, /follow the pose/);
  mock({ words: [200, { ...decision, action: 'talk' }] });
  assert.equal((await plan(say('elle est bien ?', { attached: IMAGE, control: 'pose' }))).body.action, 'talk');
  assert.equal((await plan(say('x', { control: 'pose' }))).body.error.code, 'bad_request');
  assert.equal((await plan(say('x', { attached: IMAGE, control: 'depth' }))).body.error.code, 'bad_request');
});

test('corrige une décision qui sort du cadre', async () => {
  const cases = [
    [{ action: 'edit' }, {}, { action: 'new' }], // aucune image à modifier
    [{ action: 'new', prompts: [] }, {}, { action: 'talk' }],
    [{ action: 'danse' }, {}, { action: 'talk' }],
    [{ style: 'huile', format: 'rond' }, { style: 'rough' }, { style: 'rough', format: 'portrait' }],
    [{ format: 'square' }, { format: 'landscape' }, { format: 'landscape' }], // le choix de l'artiste l'emporte
    [{ action: 'edit', pick: 9, face: [300, 200, 100, 400] }, { canvas: [IMAGE] }, { pick: 1, face: null }],
    [{ reply: 'Voilà ! [Sketches drawn: a girl]' }, {}, { reply: 'Voilà !' }]
  ];
  for (const [answer, more, expected] of cases) {
    mock({ words: [200, { ...decision, ...answer }] });
    const { body } = await plan(say('x', more));
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(body[key], value, `${key} ${JSON.stringify(answer)}`);
  }
  mock({ words: [200, 'pas du JSON'] });
  assert.equal((await plan(say('x'))).body.error.code, 'upstream');
});

test('un rendu nommé dans le message l’emporte sur celui du menu', async () => {
  for (const [text, style] of [['un croquis crayonné', 'rough'], ['une base de pose', 'mannequin'], ['un chat', 'clean']]) {
    mock();
    await plan(say(text));
    assert.match(calls[0].body.messages.at(-1).content[0].text, new RegExp(`Selected style: ${style}\\.`));
  }
});

// ── Proposer des changements, étudier un corps ───────────────────────────────
const change = { label: 'Corrige la main', reply: 'Hop !', prompt: 'The hand is open.', head: false };

test('propose des changements, et protège le visage quand il ne change pas', async () => {
  mock({ words: [200, { reply: 'Belle pose !', changes: [change, { ...change, head: true }, { ...change, label: ' ' }], face: [100, 200, 300, 400] }] });
  const { body } = await suggest({ image: IMAGE, text: 'une fille qui court' });
  assert.equal(body.reply, 'Belle pose !');
  assert.deepEqual(body.changes.map(({ label, face }) => [label, face]), [['Corrige la main', [100, 200, 300, 400]], ['Corrige la main', null]]);
  assert.match(calls[0].body.messages.at(-1).content[0].text, /une fille qui court/);
  assert.equal((await suggest({ image: 'x' })).body.error.code, 'bad_request');
  mock({ words: [200, { reply: 'Belle pose !', changes: [], face: [] }] });
  assert.equal((await suggest({ image: IMAGE })).body.error.code, 'upstream');
});

test('situe les articulations, y compris hors de l’image', async () => {
  const joints = Object.fromEntries(POINTS.map(name => [name, { point: [500, 250], seen: true }]));
  joints.toe_a = { point: [1200, 100], seen: false };
  mock({ words: [200, { person: true, joints, tips: [' Un. ', '', 'Deux.'] }] });
  const { status, body } = await study({ image: IMAGE, text: 'salut' });
  assert.equal(status, 200);
  assert.deepEqual([body.joints.neck, body.joints.toe_a, body.tips], [[0.25, 0.5], [0.1, 1.2], ['Un.', 'Deux.']]);
  mock({ words: [200, { person: true, joints: { ...joints, neck: { point: [1] } }, tips: [] }] });
  assert.equal((await study({ image: IMAGE })).body.error.code, 'upstream');
  mock({ words: [200, { person: false, joints: {}, tips: [] }] });
  assert.equal((await study({ image: IMAGE })).body.error.code, 'no_body');
  assert.equal((await study({ image: 'x' })).body.error.code, 'bad_request');
});

// ── Bibliothèque ─────────────────────────────────────────────────────────────
const library = [{ tags: ['chibi'], notes: 'round shapes' }, { tags: [], notes: '' }];

test('Aya choisit dans la bibliothèque de l’artiste', async () => {
  mock({ words: [200, { ...decision, style: 'mine', refs: [2, 2, 9, 'x', 1] }] });
  const { body } = await plan(say('un croquis crayonné', { style: 'mine', library }));
  assert.deepEqual([body.style, body.refs], ['mine', [2, 1]]);
  const text = calls[0].body.messages.at(-1).content[0].text;
  assert.match(text, /Selected style: mine\./);
  assert.match(text, /1\. chibi\. round shapes/);
});

test('sans bibliothèque, le style de l’artiste n’est pas proposé', async () => {
  mock({ words: [200, { ...decision, style: 'mine', refs: [1] }] });
  const { body } = await plan(say('x'));
  assert.deepEqual([body.style, body.refs], ['clean', []]);
  assert.ok(!calls[0].body.response_format.json_schema.schema.properties.style.enum.includes('mine'));
  assert.equal((await plan(say('x', { style: 'mine' }))).body.error.code, 'bad_request');
  assert.equal((await plan(say('x', { library: [{ tags: 'x', notes: '' }] }))).body.error.code, 'bad_request');
});

test('décrit une référence et ne garde que les tags connus', async () => {
  mock({ words: [200, { tags: ['manga', 'manga', 'nimporte'], notes: ' Loose lines. ' }] });
  assert.deepEqual(await describe({ image: IMAGE }), { status: 200, body: { tags: ['manga'], notes: 'Loose lines.' } });
  assert.equal((await describe({ image: 'x' })).body.error.code, 'bad_request');
  mock({ words: [200, 'pas du JSON'] });
  assert.equal((await describe({ image: IMAGE })).body.error.code, 'upstream');
});

test('refuse les conversations invalides', async () => {
  const invalid = [
    undefined, { messages: [] }, { messages: [{ role: 'system', text: 'x' }] }, { messages: [{ role: 'assistant', text: 'x' }] },
    say('x', { style: 'toString' }), say('x', { format: 'rond' }), say('x', { attached: 'http://example.com/a.png' }),
    say('x', { canvas: IMAGE }), say('x', { canvas: ['x'] }), say('x', { canvas: [IMAGE, IMAGE, IMAGE, IMAGE] })
  ];
  for (const body of invalid) assert.equal((await plan(body)).body.error.code, 'bad_request');
  assert.equal(calls.length, 0);
});
