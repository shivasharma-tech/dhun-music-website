# Dhun: Music Streaming Website

## Set up Instructions (Windows/Mac)

1. Install Node.js (LTS), PostgreSQL, and VS Code.
2. Open the project folder in VS Code.
3. Create a `dhun` database in PostgreSQL: `createdb -U postgres dhun`.
4. Load the schema and sample songs from the project folder: `psql -U postgres -d dhun -f schema.sql`.
5. Create a copy of `.env.example` and rename it to `.env`; fill in the PostgreSQL connection details and `SESSION_SECRET`.
6. In the terminal, run: `npm install`, then `npm run audio`, then `npm start`.
7. Open your browser and visit: [http://localhost:3000](http://localhost:3000).
8. To become an admin, sign up first, then run: `psql -U postgres -d dhun -c "UPDATE users SET role='admin' WHERE email='your@email.com';"` and log in again.
9. To add the artist-follow feature to an existing database, run: `psql -U postgres -d dhun -f migrations/001_artist_follows.sql`
10. To add saved albums to an existing database, run: `psql -U postgres -d dhun -f migrations/002_user_saved_albums.sql`
11. To add playlist timestamps for library sorting, run: `psql -U postgres -d dhun -f migrations/003_playlist_created_at.sql`

## ER Diagram
(https://viewscreen.githubusercontent.com/markdown/mermaid?docs_host=https%3A%2F%2Fdocs.github.com\&color_mode=dark#05be6a53-daf4-4b7b-89c4-142329da7d55)

(The `session` table is automatically created by the server.)

## Interview Points

- Passwords are hashed using bcrypt and are never stored in plain text.
- `$1`, `$2` placeholders prevent SQL injection.
- HttpOnly cookies cannot be read by JavaScript; CSRF tokens prevent fake requests.
- `textContent` helps prevent XSS; Helmet adds security headers.
- `own()` checks whether a playlist belongs to the same user.
- The frontend and API use the same origin, so CORS is disabled (the strictest approach).

## Remaining Features

- Add/edit songs in the admin panel.
- Artist and album management.
- Statistics.
- Playlist reordering.
- Profile page.
- File uploads.

## GitHub

`git init`, `git add .`, `git commit -m "Dhun"`, then push to a GitHub repository.

The `.env` file is ignored by Git.