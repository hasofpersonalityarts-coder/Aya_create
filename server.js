// Serveur local d'Aya : sert la page (dossier "Html code") et relaie les demandes vers Gemini et Cloudflare.
// Lancer avec `npm start`, puis ouvrir http://localhost:3000

require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const path = require('path');
const express = require('express');
const cors = require('cors');
const { chat } = require('./lib/aya');
const { plan, suggest, describe } = require('./lib/studio');
const { study } = require('./lib/anatomy');
const { draw } = require('./lib/art');

const PORT = process.env.PORT || 3000;
const app = express();

// Seules les pages ouvertes sur cet ordinateur (ex. Live Server) peuvent utiliser le relais.
app.use('/api', cors({ origin: /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/ }));
app.use(express.json({ limit: '6mb' })); // même limite que Netlify
app.use(express.static(path.join(__dirname, 'Html code')));

app.post('/api/aya', async (req, res) => {
  const { status, body } = await chat(req.body);
  res.status(status).json(body);
});

// Mode artiste. Pas encore de fonction Netlify équivalente : il reste donc privé, sur cet ordinateur.
app.post('/api/studio', async (req, res) => {
  const { status, body } = await plan(req.body);
  res.status(status).json(body);
});
app.post('/api/suggest', async (req, res) => {
  const { status, body } = await suggest(req.body);
  res.status(status).json(body);
});
app.post('/api/anatomy', async (req, res) => {
  const { status, body } = await study(req.body);
  res.status(status).json(body);
});
app.post('/api/reference', async (req, res) => {
  const { status, body } = await describe(req.body);
  res.status(status).json(body);
});
app.post('/api/art', async (req, res) => {
  const { status, body } = await draw(req.body, req.get('authorization'));
  res.status(status).json(body);
});

// Toujours répondre en JSON, même quand la requête est trop lourde ou mal formée.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(err);
  const code = err.status === 413 ? 'too_large' : err.status === 400 ? 'bad_request' : 'upstream';
  res.status(err.status || 500).json({ error: { code } });
});

app.listen(PORT, () => {
  console.log(`Aya est prête : http://localhost:${PORT}`);
  const missing = ['AYA_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'].filter(name => !process.env[name]);
  if (missing.length) console.warn(`Attention : il manque ${missing.join(', ')} dans .env.`);
});
