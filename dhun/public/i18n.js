(() => {
  const languages = {
    en: { name: 'English', short: 'EN' },
    hi: { name: 'हिन्दी', short: 'हि' },
    ml: { name: 'മലയാളം', short: 'മ' },
    ta: { name: 'தமிழ்', short: 'த' },
    te: { name: 'తెలుగు', short: 'తె' },
    bho: { name: 'भोजपुरी', short: 'भोज' },
    mr: { name: 'मराठी', short: 'म' },
    bn: { name: 'বাংলা', short: 'বা' },
    pa: { name: 'ਪੰਜਾਬੀ', short: 'ਪੰ' },
    kn: { name: 'ಕನ್ನಡ', short: 'ಕ' },
    gu: { name: 'ગુજરાતી', short: 'ગુ' },
    ur: { name: 'اردو', short: 'ارد' }
  };
  const localeCache = new Map();
  const sourceText = new WeakMap();
  const translatedText = new WeakMap();
  const sourceAttributes = new WeakMap();
  const translatedAttributes = new WeakMap();
  let activeLanguage = 'en';
  let dictionary = {};

  const templateRules = [
    [/^Play album (.+) by (.+)$/, 'Play album {title} by {artist}', match => ({ title: match[1], artist: match[2] })],
    [/^Play playlist (.+)$/, 'Play playlist {name}', match => ({ name: match[1] })],
    [/^Play album (.+)$/, 'Play album {title}', match => ({ title: match[1] })],
    [/^Pause (.+)$/, 'Pause {title}', match => ({ title: match[1] })],
    [/^Play (.+)$/, 'Play {title}', match => ({ title: match[1] })],
    [/^Skip to the next song after (.+)$/, 'Skip to the next song after {title}', match => ({ title: match[1] })],
    [/^Log out (.+)$/, 'Log out {name}', match => ({ name: match[1] })],
    [/^View (.+) artist profile$/, 'View {name} artist profile', match => ({ name: match[1] })],
    [/^View (.+) album$/, 'View {name} album', match => ({ name: match[1] })],
    [/^View (.+)$/, 'View {name}', match => ({ name: match[1] })],
    [/^Generated artwork for (.+)$/, 'Generated artwork for {name}', match => ({ name: match[1] })],
    [/^Generated profile artwork for (.+); artist photo unavailable$/, 'Generated profile artwork for {name}; artist photo unavailable', match => ({ name: match[1] })],
    [/^Artwork inspired by (.+)$/, 'Artwork inspired by {name}', match => ({ name: match[1] })],
    [/^Add (.+) to playlist$/, 'Add {name} to playlist', match => ({ name: match[1] })],
    [/^Remove (.+) from playlist$/, 'Remove {name} from playlist', match => ({ name: match[1] })],
    [/^Delete (.+)$/, 'Delete {name}', match => ({ name: match[1] })],
    [/^Follow (.+)$/, 'Follow {name}', match => ({ name: match[1] })],
    [/^Unfollow (.+)$/, 'Unfollow {name}', match => ({ name: match[1] })],
    [/^Following (.+)$/, 'Following {name}', match => ({ name: match[1] })],
    [/^Unfollowed (.+)$/, 'Unfollowed {name}', match => ({ name: match[1] })],
    [/^Saved (.+) to your library$/, 'Saved {name} to your library', match => ({ name: match[1] })],
    [/^Removed (.+) from your library$/, 'Removed {name} from your library', match => ({ name: match[1] })],
    [/^Save (.+) to your library$/, 'Save {name} to your library', match => ({ name: match[1] })],
    [/^Remove (.+) from your library$/, 'Remove {name} from your library', match => ({ name: match[1] })],
    [/^Voice search language: (.+)$/, 'Voice search language: {language}', match => ({ language: match[1] })],
    [/^Switch voice search to (.+)$/, 'Switch voice search to {language}', match => ({ language: match[1] })],
    [/^Listening in (.+)…$/, 'Listening in {language}…', match => ({ language: match[1] })],
    [/^Sort: (.+)$/, 'Sort: {option}', match => ({ option: translatePhrase(match[1]) })],
    [/^View: (.+)$/, 'View: {option}', match => ({ option: translatePhrase(match[1]) })]
  ];

  function translatePhrase(source) {
    if (Object.prototype.hasOwnProperty.call(dictionary, source)) return dictionary[source];
    for (const [pattern, key, valuesForMatch] of templateRules) {
      const match = source.match(pattern);
      if (!match || !Object.prototype.hasOwnProperty.call(dictionary, key)) continue;
      const values = valuesForMatch(match);
      return dictionary[key].replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
    }
    const countMatch = source.match(/^(\d+) matching (tracks?|albums?|artists?|playlists?)\.$/);
    if (countMatch) {
      const key = `{count} matching ${countMatch[2]}.`;
      if (Object.prototype.hasOwnProperty.call(dictionary, key)) {
        return dictionary[key].replace('{count}', countMatch[1]);
      }
    }
    return source;
  }

  function translate(value) {
    const leading = value.match(/^\s*/)[0];
    const trailing = value.match(/\s*$/)[0];
    const phrase = value.trim();
    if (!phrase) return value;
    return leading + translatePhrase(phrase) + trailing;
  }

  async function loadLocale(code) {
    if (localeCache.has(code)) return localeCache.get(code);
    const response = await fetch(`/locales/${code}.json`);
    if (!response.ok) throw new Error(`Could not load the ${languages[code].name} language file.`);
    const messages = await response.json();
    if (!messages || typeof messages !== 'object' || Array.isArray(messages)) {
      throw new Error(`The ${languages[code].name} language file is invalid.`);
    }
    localeCache.set(code, messages);
    return messages;
  }

  function isUserContent(element) {
    return element.closest('.song-title, .song-artist, .song-album, .artist-name, .artist-profile-name, .album-profile-name, .playlist-links, #display-language, .music-language-grid, [data-no-translate]');
  }

  function applyTextNode(node) {
    const element = node.parentElement;
    if (!element || element.closest('script, style, svg, textarea, code, pre, [contenteditable="true"]') || isUserContent(element)) return;
    const current = node.nodeValue;
    let original = sourceText.get(node);
    if (original === undefined || current !== translatedText.get(node)) {
      original = current;
      sourceText.set(node, original);
    }
    const result = translate(original);
    translatedText.set(node, result);
    if (current !== result) node.nodeValue = result;
  }

  function applyAttributes(element) {
    if (isUserContent(element)) return;
    const attributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'];
    let originals = sourceAttributes.get(element);
    let applied = translatedAttributes.get(element);
    if (!originals) {
      originals = new Map();
      applied = new Map();
      sourceAttributes.set(element, originals);
      translatedAttributes.set(element, applied);
    }
    for (const name of attributes) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name);
      let original = originals.get(name);
      if (original === undefined || current !== applied.get(name)) {
        original = current;
        originals.set(name, original);
      }
      const result = translate(original);
      applied.set(name, result);
      if (current !== result) element.setAttribute(name, result);
    }
  }

  function applyTranslations(root = document.documentElement) {
    if (root.nodeType === Node.TEXT_NODE) applyTextNode(root);
    else if (root.nodeType === Node.ELEMENT_NODE) {
      applyAttributes(root);
      const elements = root.querySelectorAll('*');
      elements.forEach(applyAttributes);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) applyTextNode(node);
  }

  async function setLanguage(code) {
    if (!Object.prototype.hasOwnProperty.call(languages, code)) throw new Error('Choose a supported language.');
    const messages = await loadLocale(code);
    localStorage.setItem('dhun-display-language', code);
    dictionary = messages;
    activeLanguage = code;
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ur' ? 'rtl' : 'ltr';
    $('#display-language').value = code;
    $('#language-current').textContent = languages[code].short;
    applyTranslations();
    window.dispatchEvent(new CustomEvent('dhun:languagechange', { detail: { code } }));
  }

  function storedMusicLanguages() {
    try {
      const stored = JSON.parse(localStorage.getItem('dhun-music-languages') || '[]');
      return Array.isArray(stored) ? stored.filter(code => ['hi', 'en', 'pa', 'bho', 'mr', 'ta', 'te', 'ml', 'bn', 'kn', 'gu'].includes(code)) : [];
    } catch {
      return [];
    }
  }

  const languageButton = document.querySelector('#open-language');
  const languageDialog = document.querySelector('#language-dialog');
  const languageSelect = document.querySelector('#display-language');
  const languageError = document.querySelector('#language-error');

  languageButton.addEventListener('click', () => languageDialog.showModal());
  languageSelect.addEventListener('change', async () => {
    languageError.textContent = '';
    try {
      await setLanguage(languageSelect.value);
    } catch (error) {
      languageSelect.value = activeLanguage;
      languageError.textContent = error.message;
    }
  });

  const selectedMusicLanguages = new Set(storedMusicLanguages());
  document.querySelectorAll('input[name="music-language"]').forEach(input => {
    input.checked = selectedMusicLanguages.has(input.value);
    input.addEventListener('change', () => {
      const selected = [...document.querySelectorAll('input[name="music-language"]:checked')].map(item => item.value);
      try {
        localStorage.setItem('dhun-music-languages', JSON.stringify(selected));
        languageError.textContent = '';
      } catch {
        languageError.textContent = 'Could not save your music language preferences. Check browser storage settings.';
      }
    });
  });

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') applyTextNode(record.target);
      else if (record.type === 'attributes') applyAttributes(record.target);
      else record.addedNodes.forEach(node => {
        if (node.nodeType === Node.TEXT_NODE) applyTextNode(node);
        else if (node.nodeType === Node.ELEMENT_NODE) applyTranslations(node);
      });
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'],
    characterData: true,
    childList: true,
    subtree: true
  });

  let initialLanguage = localStorage.getItem('dhun-display-language') || 'en';
  if (!Object.prototype.hasOwnProperty.call(languages, initialLanguage)) initialLanguage = 'en';
  const ready = setLanguage(initialLanguage);

  window.DhunI18n = {
    ready,
    setLanguage,
    translate: translatePhrase,
    getLanguage: () => activeLanguage,
    getMusicLanguages: storedMusicLanguages
  };
})();
