# Dhun: music streaming website

## Chalane ke steps (Windows/Mac)
1. Node.js (LTS), PostgreSQL, aur VS Code install karein.
2. Project folder VS Code me kholein.
3. PostgreSQL me `dhun` database banayein: `createdb -U postgres dhun`.
4. Project folder se schema aur sample songs load karein: `psql -U postgres -d dhun -f schema.sql`.
5. `.env.example` ki copy banakar naam `.env` rakhein; PostgreSQL connection details aur `SESSION_SECRET` bharein.
6. Terminal: `npm install`, phir `npm run audio`, phir `npm start`.
7. Browser: http://localhost:3000
8. Admin banne ke liye signup karein, phir chalayein:
   `psql -U postgres -d dhun -c "UPDATE users SET role='admin' WHERE email='aapka@email.com';"` aur dobara login karein.
9. Existing database par artist-follow feature add karne ke liye chalayein:
   `psql -U postgres -d dhun -f migrations/001_artist_follows.sql`
10. Existing database par saved albums add karne ke liye chalayein:
    `psql -U postgres -d dhun -f migrations/002_user_saved_albums.sql`
11. Library sorting ke liye playlist timestamps add karne ke liye chalayein:
    `psql -U postgres -d dhun -f migrations/003_playlist_created_at.sql`

## ER diagram
```mermaid
erDiagram
 artists ||--o{ albums : has
 albums ||--o{ songs : contains
 users ||--o{ playlists : owns
 playlists ||--o{ playlist_songs : has
 songs ||--o{ playlist_songs : in
 users ||--o{ user_saved_albums : saves
 albums ||--o{ user_saved_albums : saved
 users ||--o{ liked_songs : likes
 songs ||--o{ liked_songs : liked
 users ||--o{ listening_history : plays
 songs ||--o{ listening_history : logged
```
(`session` table server apne aap banata hai.)

## Interview points
- Password bcrypt hash hota hai, plain text kabhi store nahi.
- `$1`, `$2` placeholders se SQL injection rukta hai.
- HttpOnly cookie JavaScript se read nahi hoti; CSRF token fake requests rokta hai.
- `textContent` se XSS rukta hai; Helmet security headers lagata hai.
- `own()` check karta hai ki playlist usi user ki hai.
- Frontend aur API same origin par hain, isliye CORS band (sabse strict) hai.

## Abhi baaki
Admin me song add/edit, artist/album management, stats; playlist reorder; profile page; file upload.

## GitHub
`git init`, `git add .`, `git commit -m "Dhun"`, phir GitHub repo par push. `.env` ignore hota hai.
