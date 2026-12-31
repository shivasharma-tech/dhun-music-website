require('dotenv').config();
const express = require('express'), session = require('express-session'), helmet = require('helmet');
const rateLimit = require('express-rate-limit'), bcrypt = require('bcrypt'), crypto = require('crypto');
const { Pool } = require('pg'), PgSessionStore = require('connect-pg-simple')(session);
const { SESSION_SECRET, NODE_ENV,  } = process.env;
if (!SESSION_SECRET) throw new Error('.env me SESSION_SECRET set karein');
const prod = NODE_ENV === 'production';
const db = new Pool();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const app = express();
if (prod) app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: prod ? [] : null } } }));
app.use(express.json({ limit: '10kb' }));
app.use(express.static('public'));
app.use(session({ secret: SESSION_SECRET, store: new PgSessionStore({ pool: db, createTableIfMissing: true }), resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: prod, sameSite: 'lax', maxAge: 86400000 } }));
// CSRF: har change wali request me session ka token chahiye
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || (req.session.csrf && req.get('x-csrf-token') === req.session.csrf)) return next();
  res.status(403).json({ error: 'Page refresh karke dobara try karein' });
});
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max = 100) => (typeof v === 'string' && v.trim() && v.length <= max) ? v.trim() : fail(400, 'Input sahi nahi hai');
const id = v => /^\d+$/.test(v) ? Number(v) : fail(400, 'Invalid id');
const auth = (req, res, next) => req.session.user ? next() : res.status(401).json({ error: 'Pehle login karein' });
const admin = (req, res, next) => req.session.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Sirf admin' });
const token = req => req.session.csrf ||= crypto.randomBytes(24).toString('hex');
const SONG = `SELECT s.id,s.title,s.file_path,al.id album_id,a.name artist,al.title album FROM songs s
 JOIN albums al ON al.id=s.album_id JOIN artists a ON a.id=al.artist_id`;
const ARTISTS = `SELECT a.id,a.name,
 (SELECT COUNT(*)::int FROM albums al WHERE al.artist_id=a.id) album_count,
 (SELECT COUNT(*)::int FROM songs s JOIN albums al ON al.id=s.album_id WHERE al.artist_id=a.id) song_count
 FROM artists a`;
const ALBUMS = `SELECT al.id,al.title,al.artist_id,a.name artist,
 (SELECT COUNT(*)::int FROM songs s WHERE s.album_id=al.id) song_count
 FROM albums al JOIN artists a ON a.id=al.artist_id`;

const limiter = rateLimit({ windowMs: 15 * 60000, limit: 20, message: { error: 'Bahut attempts. 15 minute baad try karein' } });
function login(req, user) {
  return new Promise((ok, no) => req.session.regenerate(e => { // session fixation se bachav
    if (e) return no(e);
    req.session.user = { id: user.id, name: user.name, role: user.role };
    ok({ user: req.session.user, csrf: token(req) });
  }));
}
app.get('/api/auth/me', (req, res) => res.json({ user: req.session.user || null, csrf: token(req) }));
app.post('/api/auth/register', limiter, async (req, res) => {
  const b = req.body || {}, name = text(b.name, 60), email = text(b.email, 120).toLowerCase(), pw = text(b.password, 72);
  if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 8) fail(400, 'Sahi email aur 8+ character password dein');
  const [user] = await q('INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id', [name, email, await bcrypt.hash(pw, 12)]);
  res.status(201).json(await login(req, { id: user.id, name, role: 'user' }));
});
app.post('/api/auth/login', limiter, async (req, res) => {
  const b = req.body || {};
  const [u] = await q('SELECT * FROM users WHERE email=$1', [text(b.email, 120).toLowerCase()]);
  if (!u || !await bcrypt.compare(text(b.password, 72), u.password_hash)) fail(401, 'Email ya password galat hai');
  res.json(await login(req, u));
});
app.post('/api/auth/logout', (req, res, next) => req.session.destroy(e => e ? next(e) : res.clearCookie('connect.sid').json({})));

app.get('/api/artists', async (req, res) => res.json(await q(ARTISTS + ' ORDER BY a.name')));
app.get('/api/artists/followed', auth, async (req, res) => res.json(await q(
  `SELECT a.id,a.name,
   (SELECT COUNT(*)::int FROM albums al WHERE al.artist_id=a.id) album_count,
   (SELECT COUNT(*)::int FROM songs s JOIN albums al ON al.id=s.album_id WHERE al.artist_id=a.id) song_count,
   f.created_at
   FROM artists a JOIN artist_follows f ON f.artist_id=a.id WHERE f.user_id=$1 ORDER BY f.created_at DESC,a.name`,
  [req.session.user.id]
)));
app.get('/api/artists/:artistId', async (req, res) => {
  const artistId = id(req.params.artistId);
  const [artist] = await q(ARTISTS + ' WHERE a.id=$1', [artistId]);
  if (!artist) return res.status(404).json({ error: 'Artist nahi mila' });
  const [songs, albums] = await Promise.all([
    q(SONG + ' WHERE a.id=$1 ORDER BY s.id', [artistId]),
    q('SELECT al.id,al.title,COUNT(s.id)::int song_count FROM albums al LEFT JOIN songs s ON s.album_id=al.id WHERE al.artist_id=$1 GROUP BY al.id ORDER BY al.id', [artistId])
  ]);
  let following = false;
  if (req.session.user) {
    const followed = await q('SELECT 1 FROM artist_follows WHERE user_id=$1 AND artist_id=$2', [req.session.user.id, artistId]);
    following = followed.length > 0;
  }
  res.json({ ...artist, following, albums, songs });
});
app.post('/api/artists/:artistId/follow', auth, async (req, res) => {
  const artistId = id(req.params.artistId);
  const [artist] = await q('SELECT id FROM artists WHERE id=$1', [artistId]);
  if (!artist) return res.status(404).json({ error: 'Artist nahi mila' });
  const created = await q(
    'INSERT INTO artist_follows(user_id,artist_id) VALUES($1,$2) ON CONFLICT(user_id,artist_id) DO NOTHING RETURNING artist_id',
    [req.session.user.id, artistId]
  );
  res.status(created.length ? 201 : 200).json({ following: true });
});
app.delete('/api/artists/:artistId/follow', auth, async (req, res) => {
  const artistId = id(req.params.artistId);
  const [artist] = await q('SELECT id FROM artists WHERE id=$1', [artistId]);
  if (!artist) return res.status(404).json({ error: 'Artist nahi mila' });
  await q('DELETE FROM artist_follows WHERE user_id=$1 AND artist_id=$2', [req.session.user.id, artistId]);
  res.json({ following: false });
});

app.get('/api/albums', async (req, res) => res.json(await q(ALBUMS + ' ORDER BY a.name, al.title')));
app.get('/api/albums/saved', auth, async (req, res) => res.json(await q(
  `SELECT al.id,al.title,al.artist_id,a.name artist,
   (SELECT COUNT(*)::int FROM songs s WHERE s.album_id=al.id) song_count,
   saved.created_at
   FROM albums al JOIN artists a ON a.id=al.artist_id
   JOIN user_saved_albums saved ON saved.album_id=al.id
   WHERE saved.user_id=$1 ORDER BY saved.created_at DESC,al.title`,
  [req.session.user.id]
)));
app.get('/api/albums/:albumId', async (req, res) => {
  const albumId = id(req.params.albumId);
  const [album] = await q(ALBUMS + ' WHERE al.id=$1', [albumId]);
  if (!album) return res.status(404).json({ error: 'Album nahi mila' });
  const songs = await q(SONG + ' WHERE al.id=$1 ORDER BY s.id', [albumId]);
  let saved = false;
  if (req.session.user) {
    const records = await q('SELECT 1 FROM user_saved_albums WHERE user_id=$1 AND album_id=$2', [req.session.user.id, albumId]);
    saved = records.length > 0;
  }
  res.json({ ...album, saved, songs });
});
app.post('/api/albums/:albumId/save', auth, async (req, res) => {
  const albumId = id(req.params.albumId);
  const [album] = await q('SELECT id FROM albums WHERE id=$1', [albumId]);
  if (!album) return res.status(404).json({ error: 'Album nahi mila' });
  const created = await q(
    'INSERT INTO user_saved_albums(user_id,album_id) VALUES($1,$2) ON CONFLICT(user_id,album_id) DO NOTHING RETURNING album_id',
    [req.session.user.id, albumId]
  );
  res.status(created.length ? 201 : 200).json({ saved: true });
});
app.delete('/api/albums/:albumId/save', auth, async (req, res) => {
  const albumId = id(req.params.albumId);
  const [album] = await q('SELECT id FROM albums WHERE id=$1', [albumId]);
  if (!album) return res.status(404).json({ error: 'Album nahi mila' });
  await q('DELETE FROM user_saved_albums WHERE user_id=$1 AND album_id=$2', [req.session.user.id, albumId]);
  res.json({ saved: false });
});

app.get('/api/songs', async (req, res) => res.json(await q(SONG + ' ORDER BY s.id')));
app.get('/api/songs/search', async (req, res) => {
  const like = `%${text(req.query.q, 50)}%`;
  res.json(await q(SONG + ' WHERE s.title ILIKE $1 OR a.name ILIKE $2 OR al.title ILIKE $3', [like, like, like]));
});
app.get('/api/songs/:id', async (req, res) => {
  const [s] = await q(SONG + ' WHERE s.id=$1', [id(req.params.id)]);
  s ? res.json(s) : res.status(404).json({ error: 'Song nahi mila' });
});

app.get('/api/liked-songs', auth, async (req, res) =>
  res.json(await q(SONG + ' JOIN liked_songs l ON l.song_id=s.id WHERE l.user_id=$1', [req.session.user.id])));
app.post('/api/liked-songs/:songId', auth, async (req, res) => {
  await q('INSERT INTO liked_songs VALUES($1,$2) ON CONFLICT (user_id,song_id) DO NOTHING', [req.session.user.id, id(req.params.songId)]); res.status(201).json({});
});
app.delete('/api/liked-songs/:songId', auth, async (req, res) => {
  await q('DELETE FROM liked_songs WHERE user_id=$1 AND song_id=$2', [req.session.user.id, id(req.params.songId)]); res.json({});
});
app.get('/api/history', auth, async (req, res) => res.json(await q(SONG +
  ' JOIN (SELECT song_id,MAX(id) last FROM listening_history WHERE user_id=$1 GROUP BY song_id) h ON h.song_id=s.id ORDER BY h.last DESC LIMIT 20', [req.session.user.id])));
app.post('/api/history', auth, async (req, res) => {
  await q('INSERT INTO listening_history(user_id,song_id) VALUES($1,$2)', [req.session.user.id, id(req.body?.songId)]); res.status(201).json({});
});

// Ownership check: user sirf apni playlist chhoo sakta hai
async function own(req) {
  const [p] = await q('SELECT * FROM playlists WHERE id=$1 AND user_id=$2', [id(req.params.id), req.session.user.id]);
  return p || fail(404, 'Playlist nahi mili');
}
app.get('/api/playlists', auth, async (req, res) => res.json(await q('SELECT id,name,created_at FROM playlists WHERE user_id=$1', [req.session.user.id])));
app.post('/api/playlists', auth, async (req, res) => {
  const [playlist] = await q('INSERT INTO playlists(user_id,name) VALUES($1,$2) RETURNING id', [req.session.user.id, text(req.body?.name, 60)]); res.status(201).json({ id: playlist.id });
});
app.put('/api/playlists/:id', auth, async (req, res) => {
  const p = await own(req); await q('UPDATE playlists SET name=$1 WHERE id=$2', [text(req.body?.name, 60), p.id]); res.json({});
});
app.delete('/api/playlists/:id', auth, async (req, res) => {
  await q('DELETE FROM playlists WHERE id=$1', [(await own(req)).id]); res.json({});
});
app.get('/api/playlists/:id/songs', auth, async (req, res) =>
  res.json(await q(SONG + ' JOIN playlist_songs p ON p.song_id=s.id WHERE p.playlist_id=$1 ORDER BY p.position', [(await own(req)).id])));
app.post('/api/playlists/:id/songs', auth, async (req, res) => {
  const p = await own(req);
  await q('INSERT INTO playlist_songs (playlist_id,song_id,position) SELECT $1,$2,COALESCE(MAX(position),0)+1 FROM playlist_songs WHERE playlist_id=$3 ON CONFLICT (playlist_id,song_id) DO NOTHING', [p.id, id(req.body?.songId), p.id]);
  res.status(201).json({});
});
app.delete('/api/playlists/:id/songs/:songId', auth, async (req, res) => {
  await q('DELETE FROM playlist_songs WHERE playlist_id=$1 AND song_id=$2', [(await own(req)).id, id(req.params.songId)]); res.json({});
});

// Admin: role DB se dobara check hota hai
const fresh = async (req, res, next) => {
  const [u] = await q('SELECT role FROM users WHERE id=$1', [req.session.user.id]); req.session.user.role = u?.role; next();
};
app.get('/api/admin/users', auth, fresh, admin, async (req, res) => res.json(await q('SELECT id,name,email,role FROM users')));
app.delete('/api/admin/songs/:id', auth, fresh, admin, async (req, res) => { await q('DELETE FROM songs WHERE id=$1', [id(req.params.id)]); res.json({}); });

app.use((err, req, res, next) => {
  const status = err.code === '23505' ? 409 : err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 409 ? 'Ye pehle se maujood hai' : status === 500 ? 'Server error' : err.message });
});
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dhun server running on port ${PORT}`);
});
