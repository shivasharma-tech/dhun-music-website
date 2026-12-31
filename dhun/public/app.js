const $ = selector => document.querySelector(selector);
const audio = new Audio();
const state = {
  queue: [],
  index: 0,
  current: null,
  shuffle: false,
  repeat: false,
  activePlaylistId: null,
  user: null,
  csrf: '',
  lists: [],
  followedArtists: new Map(),
  savedAlbums: new Map(),
  artists: null,
  albums: null,
  liked: new Set(),
  searchCategory: 'all',
  searchTerm: '',
  librarySort: localStorage.getItem('dhun-library-sort') || 'recents',
  libraryView: localStorage.getItem('dhun-library-view') || 'grid',
  libraryRecents: {},
  songs: null
};

async function api(url, method = 'GET', body) {
  const res = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-csrf-token': state.csrf },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request fail hui');
  return data;
}

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'role' || key.startsWith('aria-') || key.startsWith('data-')) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...kids);
  return node;
}

const normalizeSearchText = value => String(value ?? '').trim().toLocaleLowerCase();

let toastTimer;
function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.classList.remove('show');
    node.textContent = '';
  }, 3000);
}

const run = fn => async (...args) => {
  try { await fn(...args); } catch (error) { toast(error.message); }
};

function hueFor(value) {
  const text = String(value);
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 310) + 25;
}

function setArtwork(node, value) {
  node.style.setProperty('--cover-hue', hueFor(value));
  return node;
}

function makeArtwork(value, label, className = 'cover-art') {
  return setArtwork(el('div', {
    className,
    role: 'img',
    'aria-label': `Generated artwork for ${label}`
  }, el('span', { className: 'cover-glyph', 'aria-hidden': 'true', textContent: '♫' })), value);
}

function setNavActive(page, arg = '') {
  const navPages = ['home', 'search', 'library', 'liked', 'recent'];
  for (const name of navPages) {
    const link = $('#nav-' + name);
    const active = name === page || (name === 'library' && ['playlist', 'artist', 'album', 'albums'].includes(page));
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const link of $('#lists').querySelectorAll('a')) {
    const active = page === 'playlist' && link.dataset.playlistId === arg;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function greetingFor(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function createWelcome() {
  const name = state.user?.name;
  const greeting = greetingFor(new Date().getHours());
  const heading = name ? `${greeting}, ${name.split(/\s+/)[0]}.` : `${greeting}.`;
  return el('section', { className: 'welcome' },
    el('div', { className: 'welcome-copy' },
      el('p', { className: 'eyebrow', textContent: 'YOUR SOUND. YOUR SPACE.' }),
      el('h1', { textContent: heading }),
      el('p', {
        className: 'welcome-message',
        textContent: 'A little rhythm can change everything. Find a familiar favorite or discover what feels right today.'
      }),
      el('div', { className: 'welcome-note' },
        el('span', { className: 'live-dot', 'aria-hidden': 'true' }),
        el('span', { textContent: 'Welcome to Dhun — find your rhythm.' })
      )
    )
  );
}

function sectionHeading(title, description, href, linkLabel = 'SEE ALL') {
  const heading = el('div', { className: 'section-heading' },
    el('div', {},
      el('h2', { textContent: title }),
      el('p', { className: 'section-description', textContent: description })
    )
  );
  if (href) heading.append(el('a', { className: 'section-link', href, textContent: linkLabel }));
  return heading;
}

function showAuth() {
  $('#authError').textContent = '';
  $('#authBox').showModal();
}

function emptyState(title, message, actionLabel, action) {
  const content = el('div', { className: 'empty-state' },
    el('span', { className: 'empty-icon', 'aria-hidden': 'true', textContent: '♫' }),
    el('strong', { textContent: title }),
    el('p', { textContent: message })
  );
  if (actionLabel && action) content.append(el('button', { className: 'button button-primary', type: 'button', textContent: actionLabel, onclick: action }));
  return content;
}

function playlistPicker(song) {
  if (!state.lists.length) {
    return el('button', {
      className: 'icon-button',
      type: 'button',
      title: 'Create a playlist',
      'aria-label': 'Create a playlist',
      textContent: '+',
      onclick: run(async () => createPlaylist())
    });
  }
  const picker = el('select', {
    className: 'playlist-select',
    title: 'Add to playlist',
    'aria-label': `Add ${song.title} to playlist`
  }, new Option('+', ''));
  for (const playlist of state.lists) picker.add(new Option(playlist.name, playlist.id));
  picker.onchange = run(async () => {
    if (!picker.value) return;
    await api(`/playlists/${picker.value}/songs`, 'POST', { songId: song.id });
    picker.value = '';
    toast('Added to your playlist');
  });
  return picker;
}

function card(song, list, index, playlistId) {
  const artwork = makeArtwork(song.id, song.album);
  const isPlaying = state.current?.id === song.id && !audio.paused;
  const play = el('button', {
    className: `artwork-play${isPlaying ? ' is-playing' : ''}`,
    type: 'button',
    textContent: isPlaying ? 'Ⅱ' : '▶',
    title: `${isPlaying ? 'Pause' : 'Play'} ${song.title}`,
    'aria-label': `${isPlaying ? 'Pause' : 'Play'} ${song.title}`,
    dataset: { songId: String(song.id), songTitle: song.title }
  });
  play.onclick = () => {
    if (state.current?.id === song.id) {
      if (audio.paused) audio.play().catch(() => toast('Playback could not start.'));
      else audio.pause();
      return;
    }
    state.activePlaylistId = playlistId ? String(playlistId) : null;
    state.queue = list;
    load(index);
  };
  const skip = el('button', {
    className: 'artwork-skip',
    type: 'button',
    textContent: '⏭',
    title: `Skip to the next song after ${song.title}`,
    'aria-label': `Skip to the next song after ${song.title}`
  });
  skip.onclick = () => {
    state.activePlaylistId = playlistId ? String(playlistId) : null;
    state.queue = list;
    state.index = index;
    move(1);
  };
  const tools = el('div', { className: 'card-tools' });
  if (state.user) {
    const liked = state.liked.has(song.id);
    const like = el('button', {
      className: `icon-button card-like${liked ? ' is-liked' : ''}`,
      type: 'button',
      textContent: liked ? '♥' : '♡',
      title: liked ? 'Unlike song' : 'Like song',
      'aria-label': liked ? `Unlike ${song.title}` : `Like ${song.title}`,
      'aria-pressed': String(liked)
    });
    like.onclick = run(async () => toggleLike(song));
    tools.append(like, playlistPicker(song));
    if (playlistId) {
      tools.append(el('button', {
        className: 'icon-button card-like',
        type: 'button',
        textContent: '×',
        title: 'Remove from playlist',
        'aria-label': `Remove ${song.title} from playlist`,
        onclick: run(async () => {
          await api(`/playlists/${playlistId}/songs/${song.id}`, 'DELETE');
          await route();
        })
      }));
    }
    if (state.user.role === 'admin') {
      tools.append(el('button', {
        className: 'icon-button card-like',
        type: 'button',
        textContent: '⌫',
        title: 'Delete song',
        'aria-label': `Delete ${song.title}`,
        onclick: run(async () => {
          if (!confirm(`Delete "${song.title}"?`)) return;
          await api('/admin/songs/' + song.id, 'DELETE');
          state.songs = null;
          state.albums = null;
          await route();
        })
      }));
    }
  }
  return el('article', { className: 'music-card' },
    el('div', { className: 'artwork-wrap' }, artwork, play, skip),
    el('span', { className: 'song-title', title: song.title, textContent: song.title }),
    el('span', { className: 'song-artist', title: song.artist, textContent: song.artist }),
    el('span', { className: 'song-album', title: song.album, textContent: song.album }),
    tools
  );
}

function songGrid(songs, playlistId) {
  if (!songs.length) return emptyState('No songs here yet', 'When there is music to show, you will find it here.', '', null);
  const grid = el('div', { className: 'music-grid' });
  songs.forEach((song, index) => grid.append(card(song, songs, index, playlistId)));
  return grid;
}

async function startPlaylist(playlist) {
  const playlistId = String(playlist.id);
  if (state.activePlaylistId === playlistId && state.queue.length) {
    if (audio.paused) audio.play().catch(() => toast('Playback could not start.'));
    else audio.pause();
    return;
  }
  const songs = await api(`/playlists/${playlistId}/songs`);
  if (!songs.length) return toast('This playlist has no songs to play yet.');
  state.activePlaylistId = playlistId;
  state.queue = songs;
  load(0);
}

function playlistCard(playlist) {
  const href = `#playlist/${playlist.id}`;
  const play = el('button', {
    className: 'artwork-play playlist-play',
    type: 'button',
    textContent: '▶',
    title: `Play playlist ${playlist.name}`,
    'aria-label': `Play playlist ${playlist.name}`,
    dataset: { playlistId: String(playlist.id), playlistName: playlist.name }
  });
  play.onclick = run(async () => startPlaylist(playlist));
  return el('article', { className: 'music-card playlist-card' },
    el('div', { className: 'artwork-wrap' },
      el('a', { className: 'playlist-art-link', href, 'aria-label': `View ${playlist.name}` }, makeArtwork(playlist.id, playlist.name)),
      play
    ),
    el('a', { className: 'album-title-link', href }, el('span', { className: 'song-title', textContent: playlist.name })),
    el('span', { className: 'song-artist', textContent: 'Your playlist' })
  );
}

function playlistCardGrid(playlists) {
  const grid = el('div', { className: 'music-grid playlist-grid' });
  playlists.forEach(playlist => grid.append(playlistCard(playlist)));
  return grid;
}

function artistFollowButton(artist) {
  const following = state.followedArtists.has(artist.id);
  const button = el('button', {
    className: `button artist-follow${following ? ' is-following' : ''}`,
    type: 'button',
    textContent: following ? 'Following' : 'Follow',
    'aria-pressed': String(following),
    'aria-label': `${following ? 'Unfollow' : 'Follow'} ${artist.name}`
  });
  button.onclick = run(async () => {
    button.disabled = true;
    try { await toggleArtistFollow(artist); } finally { button.disabled = false; }
  });
  return button;
}

async function toggleArtistFollow(artist) {
  if (!state.user) return showAuth();
  const following = state.followedArtists.has(artist.id);
  await api(`/artists/${artist.id}/follow`, following ? 'DELETE' : 'POST');
  if (following) {
    state.followedArtists.delete(artist.id);
    toast(`Unfollowed ${artist.name}`);
  } else {
    state.followedArtists.set(artist.id, artist);
    toast(`Following ${artist.name}`);
  }
  await route();
}

function artistGrid(artists) {
  if (!artists.length) return emptyState('Artists will appear here', 'Artist details are shown when they are available with your songs.', '', null);
  const grid = el('div', { className: 'artist-grid' });
  artists.forEach(artist => {
    const initial = artist.name.trim().charAt(0).toUpperCase() || '♫';
    const profileLink = el('a', {
      className: 'artist-profile-link',
      href: `#artist/${artist.id}`,
      'aria-label': `View ${artist.name} artist profile`
    },
    el('span', { className: 'artist-avatar', role: 'img', 'aria-label': `Artist artwork placeholder for ${artist.name}`, textContent: initial }),
    el('span', { className: 'artist-name', textContent: artist.name }),
    el('span', { className: 'artist-label', textContent: 'Artist' }));
    profileLink.querySelector('.artist-avatar').style.setProperty('--cover-hue', hueFor(artist.name));
    grid.append(el('article', { className: 'artist-card' }, profileLink, artistFollowButton(artist)));
  });
  return grid;
}

async function getArtists() {
  if (!state.artists) state.artists = await api('/artists');
  return state.artists;
}

function libraryTabs(active) {
  const tabs = el('nav', { className: 'library-tabs', 'aria-label': 'Your library categories' });
  for (const [name, label, icon, hash] of [
    ['playlists', 'Playlists', '▤', '#library'],
    ['artists', 'Artists', '♫', '#library/artists'],
    ['albums', 'Albums', '◉', '#library/albums']
  ]) {
    const tab = el('a', {
      className: `library-tab${active === name ? ' active' : ''}`,
      href: hash,
    }, el('span', { className: 'library-tab-icon', 'aria-hidden': 'true', textContent: icon }), el('span', { textContent: label }));
    if (active === name) tab.setAttribute('aria-current', 'page');
    tabs.append(tab);
  }
  return tabs;
}

try {
  state.libraryRecents = JSON.parse(localStorage.getItem('dhun-library-recents') || '{}');
  if (!state.libraryRecents || typeof state.libraryRecents !== 'object') state.libraryRecents = {};
} catch {
  state.libraryRecents = {};
}

function markLibraryRecent(category, id) {
  state.libraryRecents[`${category}:${id}`] = Date.now();
  localStorage.setItem('dhun-library-recents', JSON.stringify(state.libraryRecents));
}

function sortLibraryItems(items, category) {
  const sorted = [...items];
  const timestamp = item => {
    const relationTime = item.created_at ? Date.parse(item.created_at) : 0;
    const recentTime = state.libraryRecents[`${category}:${item.id}`] || 0;
    return state.librarySort === 'recents' ? recentTime || relationTime || Number(item.id) : relationTime || Number(item.id);
  };
  if (state.librarySort === 'alphabetical') {
    return sorted.sort((a, b) => {
      const nameA = a.name || a.title || '';
      const nameB = b.name || b.title || '';
      return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    });
  }
  if (state.librarySort === 'creator') {
    return sorted.sort((a, b) => {
      const creatorA = category === 'playlists' ? 'You' : (a.artist || '');
      const creatorB = category === 'playlists' ? 'You' : (b.artist || '');
      const byCreator = creatorA.localeCompare(creatorB, undefined, { sensitivity: 'base' });
      if (byCreator) return byCreator;
      const nameA = a.name || a.title || '';
      const nameB = b.name || b.title || '';
      return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    });
  }
  return sorted.sort((a, b) => timestamp(b) - timestamp(a));
}

function libraryOptions(category) {
  const row = el('div', { className: 'library-options' });
  const sortWrap = el('div', { className: 'library-option library-sort-option' });
  const sortLabels = {
    recents: 'Recents',
    added: 'Recently Added',
    alphabetical: 'Alphabetical',
    creator: 'Creator'
  };
  const sortButton = el('button', {
    className: 'library-option-button',
    type: 'button',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    textContent: `Sort: ${sortLabels[state.librarySort] || 'Recents'}`
  });
  const sortMenu = el('div', { className: 'library-popover library-sort-menu', role: 'menu', 'aria-label': 'Sort your library' });
  for (const [value, label, icon] of [
    ['recents', 'Recents', '◷'],
    ['added', 'Recently Added', '＋'],
    ['alphabetical', 'Alphabetical', 'A–Z'],
    ['creator', 'Creator', '♙']
  ]) {
    const active = state.librarySort === value;
    const option = el('button', {
      className: `library-popover-option${active ? ' active' : ''}`,
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': String(active),
      dataset: { sort: value }
    }, el('span', { className: 'library-option-icon', 'aria-hidden': 'true', textContent: icon }),
      el('span', { textContent: label }),
      el('span', { className: 'library-active-check', 'aria-hidden': 'true', textContent: active ? '✓' : '' }));
    option.onclick = () => {
      state.librarySort = value;
      localStorage.setItem('dhun-library-sort', value);
      closeLibraryPopovers();
      route();
    };
    sortMenu.append(option);
  }
  sortWrap.append(sortButton, sortMenu);

  const viewWrap = el('div', { className: 'library-option library-view-option' });
  const viewLabels = {
    list: 'List',
    compact: 'Compact list',
    grid: 'Grid',
    large: 'Large grid'
  };
  const viewButton = el('button', {
    className: 'library-option-button library-view-button',
    type: 'button',
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-label': `View: ${viewLabels[state.libraryView]}`,
    title: `View: ${viewLabels[state.libraryView]}`
  }, el('span', { className: 'view-icon', 'aria-hidden': 'true', textContent: state.libraryView === 'compact' ? '≡' : state.libraryView === 'list' ? '☷' : state.libraryView === 'large' ? '▦' : '▥' }));
  const viewMenu = el('div', { className: 'library-popover library-view-menu', role: 'menu', 'aria-label': 'Choose library view' });
  for (const [value, label, icon] of [
    ['list', 'List View', '☷'],
    ['compact', 'Compact List View', '≡'],
    ['grid', 'Grid View', '▥'],
    ['large', 'Large Grid View', '▦']
  ]) {
    const active = state.libraryView === value;
    const option = el('button', {
      className: `library-popover-option${active ? ' active' : ''}`,
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': String(active),
      dataset: { view: value }
    }, el('span', { className: 'library-option-icon', 'aria-hidden': 'true', textContent: icon }),
      el('span', { textContent: label }),
      el('span', { className: 'library-active-check', 'aria-hidden': 'true', textContent: active ? '✓' : '' }));
    option.onclick = () => {
      state.libraryView = value;
      localStorage.setItem('dhun-library-view', value);
      closeLibraryPopovers();
      route();
    };
    viewMenu.append(option);
  }
  viewWrap.append(viewButton, viewMenu);

  for (const [button, menu] of [[sortButton, sortMenu], [viewButton, viewMenu]]) {
    button.onclick = event => {
      event.stopPropagation();
      const opening = menu.classList.contains('open');
      closeLibraryPopovers();
      if (!opening) {
        menu.classList.add('open');
        button.setAttribute('aria-expanded', 'true');
      }
    };
  }
  row.append(sortWrap, viewWrap);
  return row;
}

function closeLibraryPopovers() {
  for (const menu of document.querySelectorAll('.library-popover.open')) menu.classList.remove('open');
  for (const button of document.querySelectorAll('.library-option-button')) button.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', event => {
  if (!event.target.closest('.library-option')) closeLibraryPopovers();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeLibraryPopovers();
});

function browseArtists() {
  location.hash = 'home/artists';
}

function browseAlbums() {
  location.hash = 'albums';
}

async function artistPage(view, arg) {
  const artists = await getArtists();
  const artist = /^\d+$/.test(arg)
    ? artists.find(item => String(item.id) === arg)
    : artists.find(item => item.name === arg);
  if (!artist) {
    view.replaceChildren(pageTitle('ARTIST', 'Artist not found', 'This artist is not in your Dhun catalog.'));
    view.append(emptyState('Artist not found', 'Try an artist listed on the home page.', 'Explore artists', browseArtists));
    return;
  }

  const details = await api(`/artists/${artist.id}`);
  if (state.user) {
    if (details.following) state.followedArtists.set(details.id, details);
    else state.followedArtists.delete(details.id);
  }
  const initial = details.name.trim().charAt(0).toUpperCase() || '♫';
  const artwork = el('div', {
    className: 'artist-profile-art',
    role: 'img',
    'aria-label': `Generated profile artwork for ${details.name}; artist photo unavailable`
  }, el('span', { 'aria-hidden': 'true', textContent: initial }));
  artwork.style.setProperty('--cover-hue', hueFor(details.name));
  const profile = el('section', { className: 'artist-profile' },
    artwork,
    el('div', { className: 'artist-profile-copy' },
      el('p', { className: 'eyebrow', textContent: 'ARTIST' }),
      el('h1', { className: 'artist-profile-name', textContent: details.name }),
      el('p', {
        className: 'artist-profile-counts',
        textContent: `${details.song_count} ${details.song_count === 1 ? 'song' : 'songs'} · ${details.album_count} ${details.album_count === 1 ? 'album' : 'albums'}`
      }),
      el('div', { className: 'artist-profile-actions' }, artistFollowButton(details))
    ),
    el('div', { className: 'artist-biography' },
      el('h2', { textContent: 'Biography' }),
      el('p', { textContent: 'A biography has not been added for this artist yet.' })
    )
  );
  view.replaceChildren(profile);
  if (details.albums.length) {
    view.append(el('section', { className: 'music-section' },
      sectionHeading('Albums', 'Albums available in your Dhun catalog.', null),
      albumCardGrid(details.albums.map(album => ({ ...album, artist: details.name, artist_id: details.id })))
    ));
  }
  view.append(el('section', { className: 'music-section' },
    sectionHeading('Songs', 'Tracks available in your Dhun catalog.', null),
    songGrid(details.songs)
  ));
}

function albumGrid(songs, preferredArtists = new Set(), limit = 6) {
  const albumsById = new Map();
  for (const song of songs) {
    if (song.album_id == null) continue;
    if (!albumsById.has(song.album_id)) {
      albumsById.set(song.album_id, {
        id: song.album_id,
        title: song.album,
        artist: song.artist,
        songs: [],
        song_count: 0
      });
    }
    const album = albumsById.get(song.album_id);
    album.songs.push(song);
    album.song_count = album.songs.length;
  }
  const albums = [...albumsById.values()].sort((a, b) =>
    Number(preferredArtists.has(b.artist)) - Number(preferredArtists.has(a.artist))
  );
  if (!albums.length) return emptyState('Albums will appear here', 'Albums are shown when they are available with your songs.', '', null);
  return albumCardGrid(albums.slice(0, limit));
}

function albumSaveButton(album) {
  const saved = state.savedAlbums.has(album.id);
  const button = el('button', {
    className: `button album-save${saved ? ' is-saved' : ''}`,
    type: 'button',
    textContent: saved ? 'Saved' : 'Save to Library',
    'aria-pressed': String(saved),
    'aria-label': `${saved ? 'Remove' : 'Save'} ${album.title} ${saved ? 'from' : 'to'} your library`
  });
  button.onclick = run(async () => {
    button.disabled = true;
    try { await toggleAlbumSave(album); } finally { button.disabled = false; }
  });
  return button;
}

async function toggleAlbumSave(album) {
  if (!state.user) return showAuth();
  const saved = state.savedAlbums.has(album.id);
  await api(`/albums/${album.id}/save`, saved ? 'DELETE' : 'POST');
  if (saved) {
    state.savedAlbums.delete(album.id);
    toast(`Removed ${album.title} from your library`);
  } else {
    state.savedAlbums.set(album.id, album);
    toast(`Saved ${album.title} to your library`);
  }
  await route();
}

function albumCardGrid(albums) {
  if (!albums.length) return emptyState('No albums available yet', 'Albums will appear here when they are in the Dhun catalog.', '', null);
  const grid = el('div', { className: 'music-grid album-grid' });
  albums.forEach(album => {
    const href = `#album/${album.id}`;
    const tracks = album.songs || [];
    const trackCount = Number(album.song_count ?? tracks.length);
    const play = el('button', {
      className: 'artwork-play album-play',
      type: 'button',
      textContent: '▶',
      title: `Play album ${album.title}`,
      'aria-label': `Play album ${album.title} by ${album.artist}`,
      dataset: { albumTitle: album.title, albumArtist: album.artist }
    });
    play.onclick = run(async () => {
      if (state.current?.album === album.title && state.current?.artist === album.artist) {
        if (audio.paused) audio.play().catch(() => toast('Playback could not start.'));
        else audio.pause();
        return;
      }
      const songs = tracks.length ? tracks : (await api(`/albums/${album.id}`)).songs;
      if (!songs.length) return toast('This album has no playable songs.');
      state.activePlaylistId = null;
      state.queue = songs;
      load(0);
    });
    const artworkLink = el('a', {
      className: 'album-art-link',
      href,
      'aria-label': `View ${album.title} album`
    }, makeArtwork(album.id, album.title));
    grid.append(el('article', { className: 'music-card album-card' },
      el('div', { className: 'artwork-wrap' }, artworkLink, play),
      el('a', { className: 'album-title-link', href }, el('span', { className: 'song-title', title: album.title, textContent: album.title })),
      album.artist_id
        ? el('a', { className: 'song-artist album-artist-link', href: `#artist/${album.artist_id}`, textContent: album.artist })
        : el('span', { className: 'song-artist', title: album.artist, textContent: album.artist }),
      el('span', {
        className: 'song-album',
        textContent: `${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}`
      }),
      el('div', { className: 'card-tools album-card-tools' }, albumSaveButton(album))
    ));
  });
  return grid;
}

async function getSongs() {
  if (!state.songs) state.songs = await api('/songs');
  return state.songs;
}

async function getAlbums() {
  if (!state.albums) state.albums = await api('/albums');
  return state.albums;
}

function albumPage(view, arg) {
  if (!/^\d+$/.test(arg)) {
    view.replaceChildren(pageTitle('ALBUM', 'Album not found', 'This album is not in your Dhun catalog.'));
    view.append(emptyState('Album not found', 'Try an album listed on the home page.', 'Browse albums', browseAlbums));
    return;
  }
  return loadAlbumPage(view, arg);
}

async function loadAlbumPage(view, arg) {
  const details = await api(`/albums/${arg}`);
  if (state.user) {
    if (details.saved) state.savedAlbums.set(details.id, details);
    else state.savedAlbums.delete(details.id);
  }
  const artwork = makeArtwork(details.id, details.title, 'album-profile-art cover-art');
  const playAlbum = el('button', {
    className: 'button button-primary',
    type: 'button',
    textContent: '▶ Play Album',
    onclick: () => {
      if (!details.songs.length) return toast('This album has no playable songs.');
      state.activePlaylistId = null;
      state.queue = details.songs;
      load(0);
    }
  });
  const shuffle = el('button', {
    className: 'button button-secondary',
    type: 'button',
    textContent: 'Shuffle',
    onclick: () => {
      if (!details.songs.length) return toast('This album has no playable songs.');
      state.shuffle = true;
      $('#shuffle').classList.add('on');
      $('#shuffle').setAttribute('aria-label', 'Shuffle on');
      state.activePlaylistId = null;
      state.queue = details.songs;
      load(Math.floor(Math.random() * details.songs.length));
    }
  });
  const profile = el('section', { className: 'album-profile' },
    artwork,
    el('div', { className: 'album-profile-copy' },
      el('p', { className: 'eyebrow', textContent: 'ALBUM' }),
      el('h1', { className: 'album-profile-name', textContent: details.title }),
      el('p', { className: 'album-profile-artist' },
        el('span', { textContent: 'By ' }),
        el('a', { href: `#artist/${details.artist_id}`, textContent: details.artist })
      ),
      el('p', {
        className: 'album-profile-counts',
        textContent: `${details.song_count} ${details.song_count === 1 ? 'track' : 'tracks'} · Release date and album description are not available in this catalog.`
      }),
      el('div', { className: 'album-profile-actions' }, playAlbum, shuffle, albumSaveButton(details))
    )
  );
  const tracklist = el('div', { className: 'album-tracklist', role: 'list', 'aria-label': `${details.title} tracklist` });
  details.songs.forEach((song, index) => {
    const playing = state.current?.id === song.id && !audio.paused;
    const play = el('button', {
      className: `icon-button album-track-play${playing ? ' is-playing' : ''}`,
      type: 'button',
      textContent: playing ? 'Ⅱ' : '▶',
      title: `${playing ? 'Pause' : 'Play'} ${song.title}`,
      'aria-label': `${playing ? 'Pause' : 'Play'} ${song.title}`,
      dataset: { songId: String(song.id), songTitle: song.title }
    });
    play.onclick = () => {
      if (state.current?.id === song.id) {
        if (audio.paused) audio.play().catch(() => toast('Playback could not start.'));
        else audio.pause();
        return;
      }
      state.activePlaylistId = null;
      state.queue = details.songs;
      load(index);
    };
    const liked = state.liked.has(song.id);
    const like = el('button', {
      className: `icon-button album-track-like${liked ? ' is-liked' : ''}`,
      type: 'button',
      textContent: liked ? '♥' : '♡',
      title: liked ? 'Unlike song' : 'Like song',
      'aria-label': liked ? `Unlike ${song.title}` : `Like ${song.title}`,
      'aria-pressed': String(liked)
    });
    like.onclick = run(async () => toggleLike(song));
    tracklist.append(el('div', { className: 'album-track', role: 'listitem' },
      el('span', { className: 'album-track-number', textContent: String(index + 1).padStart(2, '0') }),
      play,
      el('div', { className: 'album-track-copy' },
        el('span', { className: 'song-title', textContent: song.title }),
        el('span', { className: 'song-artist', textContent: song.artist })
      ),
      el('span', { className: 'album-track-duration', 'aria-label': 'Duration unavailable', textContent: '—' }),
      like
    ));
  });
  view.replaceChildren(profile,
    el('section', { className: 'music-section album-track-section' },
      sectionHeading('Tracklist', 'Track durations are not stored in the current Dhun catalog.', null),
      details.songs.length ? tracklist : emptyState('No tracks in this album', 'There are no playable songs in this album yet.', '', null)
    )
  );
}

async function homePage(view) {
  const [songs, artistItems] = await Promise.all([getSongs(), getArtists()]);
  const hero = createWelcome();
  const trending = el('section', { className: 'music-section' },
    sectionHeading('Trending songs', 'The songs in your Dhun catalog, ready when you are.', '#search', 'EXPLORE'),
    songGrid(songs.slice(0, 6))
  );
  const artists = el('section', { className: 'music-section' },
    sectionHeading('Popular artists', 'Artists in the Dhun catalog. Follow the ones you enjoy.', null),
    artistGrid(artistItems)
  );
  artists.id = 'popular-artists';

  let recent = [];
  let recentError = false;
  if (state.user) {
    try { recent = await api('/history'); } catch (error) { recentError = true; toast(error.message); }
  }
  const recentSection = el('section', { className: 'music-section' },
    sectionHeading('Recently played', state.user ? 'Pick up right where you left off.' : 'Sign in to keep your listening history close.', state.user ? '#recent' : null, 'VIEW HISTORY')
  );
  if (state.user && !recentError) recentSection.append(songGrid(recent.slice(0, 6)));
  else if (!state.user) recentSection.append(emptyState(
    'Your listening, all in one place',
    'Log in to revisit the songs you have been playing recently.',
    'Log in',
    showAuth
  ));
  else recentSection.append(emptyState('History is unavailable', 'Your recent tracks could not be loaded right now. Try again in a moment.', 'Try again', () => route()));

  const artistScores = new Map();
  const addPreference = (song, weight) => {
    if (song.artist) artistScores.set(song.artist, (artistScores.get(song.artist) || 0) + weight);
  };
  recent.forEach(song => addPreference(song, 2));
  songs.filter(song => state.liked.has(song.id)).forEach(song => addPreference(song, 1));
  const preferredArtists = new Set(artistScores.keys());
  const recommendations = [...songs]
    .map((song, index) => ({ song, index, score: artistScores.get(song.artist) || 0 }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(item => item.song);
  const recommendationDescription = recent.length
    ? 'Based on artists in your recent listening and liked songs.'
    : preferredArtists.size
      ? 'Based on artists whose songs you have liked.'
      : 'A mix of music from the Dhun catalog.';
  const recommendedAlbums = el('section', { className: 'music-section' },
    sectionHeading('Recommended albums', recommendationDescription, null),
    albumGrid(songs, preferredArtists)
  );
  const madeForYou = el('section', { className: 'music-section' },
    sectionHeading('Made for you', recommendationDescription, null),
    songGrid(recommendations.slice(0, 6))
  );
  view.replaceChildren(hero, trending, artists, recentSection, recommendedAlbums, madeForYou);
}

function pageTitle(eyebrow, title, description) {
  return el('div', { className: 'page-title-block' },
    el('p', { className: 'eyebrow', textContent: eyebrow }),
    el('h1', { className: 'page-heading', textContent: title }),
    el('p', { textContent: description })
  );
}

function searchFilterTabs(active) {
  const filters = el('nav', { className: 'search-filters', 'aria-label': 'Filter search results' });
  for (const [value, label] of [
    ['all', 'All'],
    ['songs', 'Songs'],
    ['albums', 'Albums'],
    ['artists', 'Artists'],
    ['playlists', 'Playlists']
  ]) {
    const button = el('button', {
      className: `search-filter${active === value ? ' active' : ''}`,
      type: 'button',
      textContent: label,
      'aria-pressed': String(active === value),
      onclick: () => {
        state.searchCategory = value;
        route();
      }
    });
    filters.append(button);
  }
  return filters;
}

async function contentPage(view, page, arg) {
  const titles = {
    liked: ['YOUR COLLECTION', 'Liked songs', 'All the tracks you have saved.'],
    recent: ['YOUR LISTENING', 'Recently played', 'The songs you have played most recently.'],
    library: ['YOUR SPACE', 'Your library', 'Your playlists, followed artists, and saved albums, all together.'],
    albums: ['THE DHUN CATALOG', 'Browse albums', 'Explore albums and save your favorites to your library.'],
    search: ['FIND YOUR NEXT FAVORITE', 'Search Dhun', 'Search songs, artists, albums, and your playlists in one place.'],
    playlist: ['YOUR PLAYLIST', 'Playlist', 'A playlist made by you.'],
    artist: ['ARTIST', arg, 'Songs by this artist in your Dhun catalog.'],
    album: ['ALBUM', arg, 'Album details and tracks from your Dhun catalog.']
  };
  const viewData = titles[page] || ['YOUR MUSIC', 'Your music', 'Find your rhythm with Dhun.'];
  const viewTitle = pageTitle(...viewData);
  if (page === 'artist' || page === 'album' || page === 'playlist') {
    viewTitle.querySelector('h1').dataset.noTranslate = '';
  }
  view.replaceChildren(viewTitle);

  if (page === 'liked' || page === 'recent') {
    if (!state.user) {
      view.append(emptyState('Your music, ready when you are', 'Log in to see your saved songs and listening history.', 'Log in', showAuth));
      return;
    }
    const songs = await api(page === 'liked' ? '/liked-songs' : '/history');
    if (!songs.length) view.append(emptyState(
      page === 'liked' ? 'Your liked songs will live here' : 'Your listening history starts here',
      page === 'liked' ? 'Tap the heart on a song to add it to this collection.' : 'Play a song and it will appear here the next time you visit.',
      'Explore songs',
      () => { location.hash = 'home'; }
    ));
    else view.append(songGrid(songs));
    return;
  }

  if (page === 'library') {
    const activeCategory = ['artists', 'albums'].includes(arg) ? arg : 'playlists';
    view.append(libraryTabs(activeCategory));
    view.append(libraryOptions(activeCategory));
    if (activeCategory === 'artists') {
      if (!state.user) {
        view.append(emptyState('Sign in to see your artists', 'Follow artists to keep them in your library.', 'Log in', showAuth));
        return;
      }
      const followed = sortLibraryItems([...state.followedArtists.values()], 'artists');
      if (!followed.length) {
        view.append(emptyState('No artists followed yet.', 'Find an artist and follow them to add them to your library.', 'Explore artists', browseArtists));
        return;
      }
      const results = el('div', { className: `library-results view-${state.libraryView}`, 'data-category': 'artists' });
      results.append(artistGrid(followed));
      results.addEventListener('click', event => {
        const card = event.target.closest('.artist-card');
        if (card) markLibraryRecent('artists', card.dataset.libraryId);
      });
      results.querySelector('.artist-grid')?.querySelectorAll('.artist-card').forEach((card, index) => {
        card.dataset.libraryId = String(followed[index].id);
      });
      view.append(results);
      return;
    }
    if (activeCategory === 'albums') {
      if (!state.user) {
        view.append(emptyState('Sign in to see your albums', 'Save albums to keep them in your library.', 'Log in', showAuth));
        return;
      }
      const saved = sortLibraryItems([...state.savedAlbums.values()], 'albums');
      if (!saved.length) {
        view.append(emptyState('No albums in your library yet.', 'Save an album to keep it close and find it here.', 'Browse albums', browseAlbums));
        return;
      }
      const results = el('div', { className: `library-results view-${state.libraryView}`, 'data-category': 'albums' });
      results.append(albumCardGrid(saved));
      results.addEventListener('click', event => {
        const card = event.target.closest('.album-card');
        if (card) markLibraryRecent('albums', card.dataset.libraryId);
      });
      results.querySelector('.album-grid')?.querySelectorAll('.album-card').forEach((card, index) => {
        card.dataset.libraryId = String(saved[index].id);
      });
      view.append(results);
      return;
    }
    const create = el('div', { className: 'page-actions' },
      el('button', { className: 'button button-primary', type: 'button', textContent: '+ Create playlist', onclick: run(createPlaylist) })
    );
    view.append(create);
    if (!state.user) {
      view.append(emptyState('Sign in to build your library', 'Create playlists and keep your favorite music close.', 'Log in', showAuth));
      return;
    }
    const playlists = sortLibraryItems(state.lists, 'playlists');
    if (!playlists.length) {
      view.append(emptyState('Your library is ready to grow', 'Create a playlist for a mood, a moment, or just because.', 'Create playlist', run(createPlaylist)));
      return;
    }
    const results = el('div', { className: `library-results view-${state.libraryView}`, 'data-category': 'playlists' });
    results.append(playlistCardGrid(playlists));
    results.addEventListener('click', event => {
      const card = event.target.closest('.playlist-card');
      if (card) markLibraryRecent('playlists', card.dataset.libraryId);
    });
    results.querySelector('.playlist-grid')?.querySelectorAll('.playlist-card').forEach((card, index) => {
      card.dataset.libraryId = String(playlists[index].id);
    });
    view.append(results);
    return;
  }

  if (page === 'playlist') {
    if (!state.user) {
      view.append(emptyState('Sign in to open your library', 'Log in to see and manage your playlists.', 'Log in', showAuth));
      return;
    }
    const playlist = state.lists.find(item => String(item.id) === arg);
    if (!playlist) {
      view.append(emptyState('Playlist not found', 'It may have been removed from your library.', 'Go to your library', () => { location.hash = 'library'; }));
      return;
    }
    viewTitle.querySelector('h1').textContent = playlist.name;
    const actions = el('div', { className: 'page-actions' },
      el('button', {
        className: 'button button-secondary',
        type: 'button',
        textContent: 'Rename',
        onclick: run(async () => {
          const name = prompt('New playlist name', playlist.name);
          if (!name) return;
          await api('/playlists/' + playlist.id, 'PUT', { name });
          await refresh();
        })
      }),
      el('button', {
        className: 'button button-secondary',
        type: 'button',
        textContent: 'Delete playlist',
        onclick: run(async () => {
          if (!confirm(`Delete "${playlist.name}"?`)) return;
          await api('/playlists/' + playlist.id, 'DELETE');
          location.hash = 'library';
          await refresh();
        })
      })
    );
    view.append(actions);
    viewTitle.querySelector('p:last-child').textContent = 'Songs you have collected in this playlist.';
    view.append(songGrid(await api(`/playlists/${playlist.id}/songs`), playlist.id));
    return;
  }

  if (page === 'artist') {
    await artistPage(view, arg);
    return;
  }

  if (page === 'album') {
    await albumPage(view, arg);
    return;
  }

  if (page === 'albums') {
    view.append(albumCardGrid(await getAlbums()));
    return;
  }

  if (page === 'search') {
    const term = $('#search').value.trim();
    if (state.searchTerm !== term) {
      state.searchTerm = term;
      state.searchCategory = 'all';
    }
    view.append(searchFilterTabs(state.searchCategory));
    if (!term) {
      view.append(emptyState('Search your soundtrack', 'Try a song, artist, album, or playlist.', 'Browse albums', browseAlbums));
      return;
    }
    const [songs, artists, albums] = await Promise.all([
      api('/songs/search?q=' + encodeURIComponent(term)),
      getArtists(),
      getAlbums()
    ]);
    const query = normalizeSearchText(term);
    const matches = {
      songs,
      albums: albums.filter(album => normalizeSearchText(`${album.title} ${album.artist}`).includes(query)),
      artists: artists.filter(artist => normalizeSearchText(artist.name).includes(query)),
      playlists: state.lists.filter(playlist => normalizeSearchText(playlist.name).includes(query))
    };
    const total = Object.values(matches).reduce((count, items) => count + items.length, 0);
    const visible = state.searchCategory === 'all' ? total : matches[state.searchCategory].length;
    if (!visible) {
      view.append(emptyState(
        'No matches this time',
        state.searchCategory === 'all' ? 'Try another song, artist, album, or playlist name.' : `No ${state.searchCategory} match “${term}”.`,
        '',
        null
      ));
      return;
    }

    const show = kind => state.searchCategory === 'all' || state.searchCategory === kind;
    if (show('songs') && matches.songs.length) {
      view.append(el('section', { className: 'music-section search-results-section' },
        sectionHeading('Songs', `${matches.songs.length} matching ${matches.songs.length === 1 ? 'track' : 'tracks'}.`, null),
        songGrid(matches.songs)
      ));
    }
    if (show('albums') && matches.albums.length) {
      view.append(el('section', { className: 'music-section search-results-section' },
        sectionHeading('Albums', `${matches.albums.length} matching ${matches.albums.length === 1 ? 'album' : 'albums'}.`, null),
        albumCardGrid(matches.albums)
      ));
    }
    if (show('artists') && matches.artists.length) {
      view.append(el('section', { className: 'music-section search-results-section' },
        sectionHeading('Artists', `${matches.artists.length} matching ${matches.artists.length === 1 ? 'artist' : 'artists'}.`, null),
        artistGrid(matches.artists)
      ));
    }
    if (show('playlists') && matches.playlists.length) {
      view.append(el('section', { className: 'music-section search-results-section' },
        sectionHeading('Playlists', `${matches.playlists.length} matching ${matches.playlists.length === 1 ? 'playlist' : 'playlists'}.`, null),
        playlistCardGrid(matches.playlists)
      ));
    }
  }
}

function setLoading() {
  const skeletons = el('div', { className: 'music-grid' });
  for (let i = 0; i < 4; i++) skeletons.append(el('div', { className: 'skeleton-card', 'aria-hidden': 'true' }));
  $('#view').replaceChildren(
    el('div', { className: 'page-title-block' }, el('p', { className: 'eyebrow', textContent: 'TUNING IN' }), el('h1', { className: 'page-heading', textContent: 'Finding your sound…' })),
    skeletons
  );
}

let visit = 0;
async function route() {
  const mine = ++visit;
  const [rawPage = 'home', ...parts] = location.hash.slice(1).split('/');
  const page = rawPage || 'home';
  let arg = parts.join('/');
  try { arg = decodeURIComponent(arg); } catch { arg = ''; }
  setNavActive(page, arg);
  if (page === 'search' && document.activeElement !== $('#search')) $('#search').value = $('#search').value || '';
  const view = $('#view');
  const renderedPage = document.createElement('div');
  setLoading();
  try {
    if (page === 'home') await homePage(renderedPage);
    else await contentPage(renderedPage, page, arg);
    if (mine !== visit) return;
    view.replaceChildren(...renderedPage.childNodes);
    if (page === 'home' && arg === 'artists') $('#popular-artists')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (page === 'artist' || page === 'album' || page === 'library') $('.main-content').scrollTop = 0;
  } catch (error) {
    if (mine !== visit) return;
    toast(error.message);
    view.replaceChildren(
      pageTitle('OOPS', 'We could not load this page', 'Your music is still here. Please try again.'),
      emptyState('Something went wrong', error.message, 'Try again', () => route())
    );
  }
}

function updatePlaylistLinks() {
  const links = state.lists.map(playlist => {
    const link = el('a', {
      href: `#playlist/${playlist.id}`,
      textContent: playlist.name,
      title: playlist.name
    });
    link.dataset.playlistId = String(playlist.id);
    return link;
  });
  $('#lists').replaceChildren(...links);
}

function updateAccount() {
  const label = state.user ? state.user.name : 'Log in';
  const avatar = state.user?.name.trim().charAt(0).toUpperCase() || '♪';
  const accountLabel = el('span', { className: 'account-label', textContent: label });
  if (state.user) accountLabel.dataset.noTranslate = '';
  $('#account').replaceChildren(el('button', {
    className: 'account-button',
    type: 'button',
    'aria-label': state.user ? `Log out ${state.user.name}` : 'Log in or sign up',
    onclick: run(async () => {
      if (!state.user) return showAuth();
      await api('/auth/logout', 'POST');
      audio.pause();
      state.user = null;
      state.csrf = '';
      state.lists = [];
      state.liked.clear();
      state.savedAlbums.clear();
      state.activePlaylistId = null;
      await start();
    })
  },
  el('span', { className: 'account-avatar', 'aria-hidden': 'true', textContent: avatar }),
  accountLabel));
}

async function refresh() {
  if (state.user) {
    const [lists, liked, followedArtists, savedAlbums] = await Promise.all([
      api('/playlists'),
      api('/liked-songs'),
      api('/artists/followed'),
      api('/albums/saved')
    ]);
    state.lists = lists;
    state.liked = new Set(liked.map(song => song.id));
    state.followedArtists = new Map(followedArtists.map(artist => [artist.id, artist]));
    state.savedAlbums = new Map(savedAlbums.map(album => [album.id, album]));
  } else {
    state.lists = [];
    state.liked.clear();
    state.followedArtists.clear();
    state.savedAlbums.clear();
  }
  updatePlaylistLinks();
  updateAccount();
  updatePlayerLike();
  await route();
}

async function toggleLike(song) {
  if (!state.user) return showAuth();
  const liked = state.liked.has(song.id);
  await api('/liked-songs/' + song.id, liked ? 'DELETE' : 'POST');
  if (liked) state.liked.delete(song.id);
  else state.liked.add(song.id);
  updatePlayerLike();
  await route();
  toast(liked ? 'Removed from Liked Songs' : 'Added to Liked Songs');
}

async function createPlaylist() {
  if (!state.user) return showAuth();
  const name = prompt('Name your playlist');
  if (!name) return;
  await api('/playlists', 'POST', { name });
  await refresh();
  toast('Playlist created');
}

function updatePlayerLike() {
  const button = $('#player-like');
  const liked = Boolean(state.current && state.liked.has(state.current.id));
  button.textContent = liked ? '♥' : '♡';
  button.disabled = !state.current;
  button.classList.toggle('is-liked', liked);
  button.setAttribute('aria-pressed', String(liked));
  button.setAttribute('aria-label', liked ? 'Unlike current song' : 'Like current song');
  button.title = liked ? 'Remove from Liked Songs' : 'Add to Liked Songs';
}

function load(index) {
  if (!state.queue.length) return;
  const position = ((index % state.queue.length) + state.queue.length) % state.queue.length;
  const song = state.queue[state.index = position];
  state.current = song;
  audio.src = song.file_path;
  $('#title').dataset.noTranslate = '';
  $('#artist').dataset.noTranslate = '';
  $('#title').textContent = song.title;
  $('#artist').textContent = `${song.artist} · ${song.album}`;
  setArtwork($('#art'), song.id);
  $('#art').setAttribute('aria-label', `Artwork inspired by ${song.album}`);
  $('#cur').textContent = '0:00';
  $('#dur').textContent = '0:00';
  $('#seek').value = 0;
  updatePlayerLike();
  updatePlaybackButtons();
  audio.play().catch(() => toast('This song could not be played.'));
  if (state.user) api('/history', 'POST', { songId: song.id }).catch(error => toast(error.message));
}

function move(step) {
  if (!state.queue.length) return;
  const count = state.queue.length;
  let next = (state.index + step + count) % count;
  if (state.shuffle && count > 1) {
    do { next = Math.floor(Math.random() * count); } while (next === state.index);
  }
  load(next);
}

const time = seconds => Number.isFinite(seconds)
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
  : '0:00';

function updatePlaybackButtons() {
  for (const button of $('#view').querySelectorAll('.artwork-play, .album-track-play')) {
    const isAlbum = Boolean(button.dataset.albumTitle);
    const isPlaylist = Boolean(button.dataset.playlistId);
    const playing = isAlbum
      ? state.current?.album === button.dataset.albumTitle && state.current?.artist === button.dataset.albumArtist && !audio.paused
      : isPlaylist
        ? state.activePlaylistId === button.dataset.playlistId && !audio.paused
        : button.dataset.songId === String(state.current?.id) && !audio.paused;
    const label = isAlbum
      ? `${playing ? 'Pause' : 'Play'} album ${button.dataset.albumTitle} by ${button.dataset.albumArtist}`
      : isPlaylist
        ? `${playing ? 'Pause' : 'Play'} playlist ${button.dataset.playlistName}`
        : `${playing ? 'Pause' : 'Play'} ${button.dataset.songTitle}`;
    button.textContent = playing ? 'Ⅱ' : '▶';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.classList.toggle('is-playing', playing);
  }
}

$('#play').onclick = () => {
  if (!state.queue.length) return toast('Choose a song first.');
  if (audio.paused) audio.play().catch(() => toast('Playback could not start.'));
  else audio.pause();
};
$('#next').onclick = () => move(1);
$('#prev').onclick = () => move(-1);
for (const mode of ['shuffle', 'repeat']) {
  $('#' + mode).onclick = event => {
    state[mode] = !state[mode];
    event.currentTarget.classList.toggle('on', state[mode]);
    event.currentTarget.setAttribute('aria-label', `${mode[0].toUpperCase() + mode.slice(1)} ${state[mode] ? 'on' : 'off'}`);
  };
}
audio.onplay = () => {
  $('#play').textContent = 'Ⅱ';
  $('#play').setAttribute('aria-label', 'Pause');
  $('#play').title = 'Pause';
  updatePlaybackButtons();
};
audio.onpause = () => {
  $('#play').textContent = '▶';
  $('#play').setAttribute('aria-label', 'Play');
  $('#play').title = 'Play';
  updatePlaybackButtons();
};
audio.onwaiting = () => { $('#cur').textContent = '…'; };
audio.onerror = () => toast('Audio file missing or unsupported.');
audio.onended = () => state.repeat ? load(state.index) : move(1);
audio.ontimeupdate = () => {
  $('#cur').textContent = time(audio.currentTime);
  $('#dur').textContent = time(audio.duration);
  $('#seek').value = audio.currentTime / audio.duration * 100 || 0;
};
$('#seek').oninput = event => {
  if (audio.duration) audio.currentTime = Number(event.target.value) / 100 * audio.duration;
};
audio.volume = .8;
$('#volume').oninput = event => { audio.volume = Number(event.target.value); };
$('#mute').onclick = event => {
  audio.muted = !audio.muted;
  event.currentTarget.textContent = audio.muted ? '🔇' : '🔊';
  event.currentTarget.setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute');
  event.currentTarget.title = audio.muted ? 'Unmute' : 'Mute';
};
$('#player-like').onclick = run(async () => {
  if (!state.current) return;
  await toggleLike(state.current);
});

$('#authForm').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const action = event.submitter?.value || 'login';
  if (action === 'close') {
    $('#authBox').close();
    return;
  }
  if (action === 'register' && !form.elements.name.value.trim()) {
    $('#authError').textContent = 'Enter your name to create an account.';
    form.elements.name.focus();
    return;
  }
  try {
    const response = await api('/auth/' + action, 'POST', Object.fromEntries(new FormData(form)));
    Object.assign(state, response);
    form.reset();
    $('#authError').textContent = '';
    $('#authBox').close();
    await refresh();
  } catch (error) {
    $('#authError').textContent = error.message;
  }
};

function clearSearch() {
  cancelVoiceSearch();
  clearTimeout(searchTimer);
  $('#search').value = '';
  state.searchTerm = '';
  state.searchCategory = 'all';
  if (location.hash === '#search') route();
  else location.hash = 'search';
  $('#search').focus();
}

const voiceLanguages = [
  { code: 'en-IN', label: 'EN', name: 'English' },
  { code: 'hi-IN', label: 'हि', name: 'Hindi' }
];
let voiceLanguageIndex = localStorage.getItem('dhun-voice-language') === 'hi-IN' ? 1 : 0;
let voiceRecognition = null;
let voiceActive = false;
let settingVoiceTranscript = false;
let voiceMessage = '';
let voiceStartTimer;

function updateVoiceControls() {
  const language = voiceLanguages[voiceLanguageIndex];
  const languageButton = $('#voice-language');
  const voiceButton = $('#voice-search');
  languageButton.textContent = language.label;
  languageButton.disabled = voiceActive;
  languageButton.setAttribute('aria-pressed', String(voiceLanguageIndex === 1));
  languageButton.setAttribute('aria-label', `Voice search language: ${language.name}`);
  languageButton.title = `Switch voice search to ${voiceLanguages[1 - voiceLanguageIndex].name}`;
  voiceButton.classList.toggle('is-listening', voiceActive);
  voiceButton.setAttribute('aria-label', voiceActive ? 'Stop voice search' : 'Search by voice');
  voiceButton.title = voiceActive ? 'Stop voice search' : 'Search by voice';
  const status = $('#voice-status');
  status.hidden = !voiceActive && !voiceMessage;
  status.classList.toggle('is-error', Boolean(voiceMessage));
  $('#voice-status-text').textContent = voiceMessage || `Listening in ${language.name}…`;
  $('#voice-cancel').textContent = voiceActive ? 'Cancel' : 'Dismiss';
}

function showVoiceMessage(message) {
  clearTimeout(voiceStartTimer);
  voiceRecognition = null;
  voiceActive = false;
  voiceMessage = message;
  updateVoiceControls();
  toast(message);
}

function stopSpeechRecognition(recognition) {
  try {
    recognition.abort();
    return true;
  } catch {
    try {
      recognition.stop();
      return true;
    } catch (error) {
      console.error('Could not stop speech recognition.', error);
      return false;
    }
  }
}

function cancelVoiceSearch() {
  voiceMessage = '';
  if (!voiceRecognition) {
    voiceActive = false;
    updateVoiceControls();
    return;
  }
  const recognition = voiceRecognition;
  const stopped = stopSpeechRecognition(recognition);
  voiceRecognition = null;
  voiceActive = false;
  if (stopped) updateVoiceControls();
  else showVoiceMessage('Voice search could not be stopped. Please try again.');
}

function startVoiceSearch() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showVoiceMessage('Voice search is not supported by this browser. Try a current version of Chrome or Edge.');
    return;
  }
  if (!window.isSecureContext) {
    showVoiceMessage('Voice search requires HTTPS or localhost.');
    return;
  }
  if (voiceRecognition) return;

  let recognition;
  try {
    recognition = new Recognition();
  } catch {
    showVoiceMessage('Voice search could not initialize. Please try again.');
    return;
  }
  recognition.lang = voiceLanguages[voiceLanguageIndex].code;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.onstart = () => {
    if (voiceRecognition !== recognition) return;
    clearTimeout(voiceStartTimer);
    voiceActive = true;
    updateVoiceControls();
  };
  recognition.onresult = event => {
    const results = Array.from(event.results);
    const transcript = results.map(result => result[0].transcript).join(' ').trim();
    if (!transcript) return;
    const input = $('#search');
    input.value = transcript.slice(0, 50);
    if (results.some(result => result.isFinal)) {
      settingVoiceTranscript = true;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      settingVoiceTranscript = false;
    }
  };
  recognition.onerror = event => {
    const messages = {
      'not-allowed': 'Microphone access was denied. Allow microphone access in your browser settings.',
      'service-not-allowed': 'The browser is not allowed to use speech recognition.',
      'audio-capture': 'No microphone was found. Connect a microphone and try again.',
      'no-speech': 'No speech was detected. Try speaking a little closer to the microphone.',
      network: 'Voice recognition needs a working internet connection.',
      'language-not-supported': 'This browser does not support the selected voice language.'
    };
    if (event.error !== 'aborted') {
      showVoiceMessage(messages[event.error] || 'Voice search encountered an error. Please try again.');
    }
  };
  recognition.onend = () => {
    if (voiceRecognition !== recognition) return;
    clearTimeout(voiceStartTimer);
    voiceRecognition = null;
    voiceActive = false;
    updateVoiceControls();
  };

  voiceRecognition = recognition;
  voiceMessage = '';
  voiceActive = true;
  updateVoiceControls();
  if (location.hash !== '#search') location.hash = 'search';
  try {
    recognition.start();
  } catch (error) {
    showVoiceMessage(error.name === 'NotAllowedError'
      ? 'Microphone access was denied. Allow microphone access in your browser settings.'
      : 'Voice search could not start. Check your microphone and try again.');
    return;
  }

  voiceStartTimer = setTimeout(() => {
    if (voiceRecognition !== recognition) return;
    const stopped = stopSpeechRecognition(recognition);
    showVoiceMessage(stopped
      ? 'Voice recognition did not start. Allow microphone access for localhost in browser site settings, then try again.'
      : 'Voice recognition did not start and could not be stopped. Reload the page, then check microphone access for localhost.');
  }, 8000);

  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    let permissionQuery;
    try {
      permissionQuery = navigator.permissions.query({ name: 'microphone' });
    } catch (error) {
      if (error.name !== 'TypeError') console.error('Could not check microphone permission.', error);
    }
    if (permissionQuery) {
      permissionQuery.then(permission => {
        if (permission.state === 'denied' && voiceRecognition === recognition) {
          stopSpeechRecognition(recognition);
          showVoiceMessage('Microphone access is blocked for localhost. Allow it in browser site settings, then try again.');
        }
      }, error => {
        if (error.name !== 'TypeError') console.error('Could not check microphone permission.', error);
      });
    }
  }
}

$('#voice-language').onclick = () => {
  voiceLanguageIndex = 1 - voiceLanguageIndex;
  localStorage.setItem('dhun-voice-language', voiceLanguages[voiceLanguageIndex].code);
  updateVoiceControls();
};
$('#voice-search').onclick = () => {
  if (voiceActive) cancelVoiceSearch();
  else startVoiceSearch();
};
$('#voice-cancel').onclick = cancelVoiceSearch;
updateVoiceControls();

$('#search').oninput = () => {
  if (voiceActive && !settingVoiceTranscript) cancelVoiceSearch();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (location.hash === '#search') route();
    else location.hash = 'search';
  }, 250);
};
let searchTimer;
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.activeElement === $('#search') && $('#search').value) {
    clearSearch();
  }
});
$('#back').onclick = () => history.back();
$('#fwd').onclick = () => history.forward();
$('#theme').onclick = event => {
  const light = document.documentElement.classList.toggle('light');
  localStorage.setItem('light', light ? '1' : '');
  event.currentTarget.setAttribute('aria-pressed', String(light));
  event.currentTarget.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
};
const savedTheme = localStorage.getItem('light') === '1';
document.documentElement.classList.toggle('light', savedTheme);
$('#theme').setAttribute('aria-pressed', String(savedTheme));
$('#theme').setAttribute('aria-label', savedTheme ? 'Switch to dark theme' : 'Switch to light theme');
window.onhashchange = () => {
  if (location.hash !== '#search') cancelVoiceSearch();
  route();
};
window.addEventListener('pagehide', cancelVoiceSearch);

async function start() {
  try {
    await window.DhunI18n.ready;
  } catch (error) {
    console.error('Dhun language setup failed:', error);
    toast(error.message);
  }
  try {
    const auth = await api('/auth/me');
    state.user = auth.user;
    state.csrf = auth.csrf;
    await refresh();
  } catch (error) {
    toast(error.message);
    $('#view').replaceChildren(emptyState('Dhun could not connect', error.message, 'Try again', () => start()));
  }
}

start();
