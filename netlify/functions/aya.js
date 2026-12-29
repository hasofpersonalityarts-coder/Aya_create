// Fonction Netlify : même chat que server.js, pour la version en ligne.
// Ajouter AYA_API_KEY dans les variables d'environnement du site Netlify.

const { chat } = require('../../lib/aya');

function reply(status, body) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return reply(405, { error: { code: 'bad_request' } });

  let request;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    request = JSON.parse(raw);
  } catch {
    return reply(400, { error: { code: 'bad_request' } });
  }

  const { status, body } = await chat(request);
  return reply(status, body);
};
