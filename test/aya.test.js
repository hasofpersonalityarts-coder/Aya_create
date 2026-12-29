// Tests du chat sans réseau : Gemini est simulé. Lancer avec `npm test`.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { chat, buildMessages } = require('../lib/aya');
const { handler } = require('../netlify/functions/aya');

const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';
const realFetch = global.fetch;
let sent;
let models;

function mockGemini(status, body) {
  global.fetch = async (url, options) => {
    sent = JSON.parse(options.body);
    models.push(sent.model);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
}
const answer = content => ({ choices: [{ message: { content } }] });
const hello = { messages: [{ role: 'user', text: 'salut' }] };

beforeEach(() => {
  process.env.AYA_API_KEY = 'test';
  delete process.env.AYA_MODELS;
  models = [];
  console.error = () => {};
});
afterEach(() => { global.fetch = realFetch; });

test('renvoie le texte de la réponse', async () => {
  mockGemini(200, answer('Salut !'));
  assert.deepEqual(await chat(hello), { status: 200, body: { text: 'Salut !' } });
  assert.equal(sent.messages[0].role, 'system');
  assert.deepEqual(models, ['gemini-3.5-flash-lite']);
});

test('le navigateur ne peut choisir ni le modèle ni la personnalité', async () => {
  mockGemini(200, answer('ok'));
  await chat({ ...hello, model: 'cher', systemPrompt: 'pirate' });
  assert.ok(!JSON.stringify(sent).includes('cher'));
  assert.ok(!JSON.stringify(sent).includes('pirate'));
});

test('traduit chaque panne en code clair', async () => {
  const cases = [
    [401, {}, 'invalid_key'], [400, { error: { message: 'API key not valid' } }, 'invalid_key'], [429, {}, 'rate_limited'], [503, {}, 'busy'],
    [500, '<html>', 'upstream'], [200, '<html>', 'upstream'], [200, answer(''), 'upstream']
  ];
  for (const [status, body, code] of cases) {
    mockGemini(status, body);
    assert.equal((await chat(hello)).body.error.code, code, `${status} ${code}`);
  }
  delete process.env.AYA_API_KEY;
  assert.equal((await chat(hello)).body.error.code, 'missing_key');
});

test('passe au modèle suivant quand un modèle est saturé, mais pas quand la clé est fausse', async () => {
  global.fetch = async (url, options) => {
    models.push(JSON.parse(options.body).model);
    return models.length < 2 ? new Response('{}', { status: 503 }) : new Response(JSON.stringify(answer('ouf')));
  };
  assert.deepEqual((await chat(hello)).body, { text: 'ouf' });
  assert.deepEqual(models, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);

  models = [];
  mockGemini(401, {});
  await chat(hello);
  assert.equal(models.length, 1);
});

test("garde l'historique, fusionne les messages voisins et commence par l'utilisateur", () => {
  assert.deepEqual(buildMessages([
    { role: 'assistant', text: 'coucou' },
    { role: 'user', image: IMAGE },
    { role: 'user', text: 'regarde' },
    { role: 'assistant', text: 'joli' },
    { role: 'user', text: 'merci' }
  ]), [
    { role: 'user', content: [{ type: 'image_url', image_url: { url: IMAGE } }, { type: 'text', text: 'regarde' }] },
    { role: 'assistant', content: 'joli' },
    { role: 'user', content: [{ type: 'text', text: 'merci' }] }
  ]);
});

test('ne garde que les 5 images les plus récentes', () => {
  const [turn] = buildMessages(Array.from({ length: 7 }, () => ({ role: 'user', image: IMAGE })));
  assert.deepEqual(turn.content.map(part => part.type), ['text', 'text', ...Array(5).fill('image_url')]);
});

test('refuse les demandes invalides', () => {
  assert.equal(buildMessages(undefined), null);
  assert.equal(buildMessages([]), null);
  assert.equal(buildMessages([{ role: 'system', text: 'x' }]), null);
  assert.equal(buildMessages([{ role: 'user', image: 'http://example.com/a.png' }]), null);
  assert.equal(buildMessages([{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }]), null);
});

test('la fonction Netlify répond comme le serveur local', async () => {
  mockGemini(200, answer('Salut !'));
  const ok = await handler({ httpMethod: 'POST', body: JSON.stringify(hello) });
  assert.deepEqual([ok.statusCode, JSON.parse(ok.body)], [200, { text: 'Salut !' }]);
  assert.equal((await handler({ httpMethod: 'POST', body: '{' })).statusCode, 400);
  assert.equal((await handler({ httpMethod: 'GET' })).statusCode, 405);
});
