/**
 * The polished, responsive starter site every student begins with (no AI needed). Plain HTML, CSS and vanilla JS:
 * the headline numbers are data-lms slots the server fills with verified values, and the lists (achievements,
 * quizzes created, recent results, blog posts) are built by app.js from the verified #lms-data JSON using only
 * createElement / textContent. It passes the sanitizer with no findings.
 */

const HTML = `<div class="page">
  <header class="hero">
    <nav class="topbar" aria-label="Site">
      <span class="brand">Portfolio</span>
      <button class="theme-toggle" id="theme-toggle" type="button" aria-label="Switch between light and dark theme">Theme</button>
    </nav>
    <div class="hero-body">
      <p class="eyebrow">Student portfolio</p>
      <h1 class="name" data-lms="student.name">Student</h1>
      <p class="tagline">Learning out loud: the quizzes I build, the results I earn, and what I write about.</p>
      <p class="since">Learning on Feham since <span data-lms="student.memberSince">—</span></p>
    </div>
  </header>

  <main class="content">
    <section class="stats" aria-label="Verified learning statistics">
      <article class="stat"><span class="stat-value"><span data-lms="stats.quizAttempts">0</span></span><span class="stat-label">Quizzes completed</span></article>
      <article class="stat"><span class="stat-value"><span data-lms="stats.averageScore">—</span><span class="unit">%</span></span><span class="stat-label">Average score</span></article>
      <article class="stat"><span class="stat-value"><span data-lms="stats.successRate">—</span><span class="unit">%</span></span><span class="stat-label">Success rate</span></article>
      <article class="stat"><span class="stat-value"><span data-lms="stats.quizzesCreated">0</span></span><span class="stat-label">Quizzes created</span></article>
      <article class="stat"><span class="stat-value"><span data-lms="stats.studyStreakDays">0</span></span><span class="stat-label">Day streak</span></article>
    </section>

    <section class="block" aria-labelledby="achievements-title">
      <h2 id="achievements-title">Achievements</h2>
      <ul class="badges" id="achievements"></ul>
      <p class="empty" id="achievements-empty" hidden>Achievements appear here as they are earned.</p>
    </section>

    <div class="columns">
      <section class="block" aria-labelledby="quizzes-title">
        <h2 id="quizzes-title">Quizzes I created</h2>
        <ul class="cards" id="quizzes"></ul>
        <p class="empty" id="quizzes-empty" hidden>No quizzes created yet.</p>
      </section>
      <section class="block" aria-labelledby="results-title">
        <h2 id="results-title">Recent results</h2>
        <ul class="results" id="results"></ul>
        <p class="empty" id="results-empty" hidden>No quiz results yet.</p>
      </section>
    </div>

    <section class="block" aria-labelledby="blog-title">
      <h2 id="blog-title">From my blog</h2>
      <div class="posts" id="posts"></div>
      <p class="empty" id="posts-empty" hidden>No blog posts yet.</p>
    </section>
  </main>

  <footer class="footer">
    <p>Statistics on this page come from the Feham learning platform and are verified by its server.</p>
  </footer>
</div>`;

const CSS = `:root {
  --bg: #f5f8f7;
  --surface: #ffffff;
  --text: #102a27;
  --muted: #557571;
  --accent: #0d9488;
  --accent-soft: #ccfbf1;
  --border: #dbe7e4;
  --pass: #047857;
  --shadow: 0 1px 2px rgba(16, 42, 39, .06), 0 8px 24px rgba(16, 42, 39, .06);
  color-scheme: light;
}
:root.dark {
  --bg: #0b1716;
  --surface: #122422;
  --text: #e6f2f0;
  --muted: #93b3ae;
  --accent: #2dd4bf;
  --accent-soft: #134e4a;
  --border: #21403c;
  --pass: #34d399;
  --shadow: 0 1px 2px rgba(0, 0, 0, .3), 0 8px 24px rgba(0, 0, 0, .25);
  color-scheme: dark;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.page { max-width: 1040px; margin: 0 auto; padding: 0 20px 40px; }
.hero { padding: 20px 0 36px; }
.topbar { display: flex; align-items: center; justify-content: space-between; padding: 8px 0 32px; }
.brand { font-weight: 700; letter-spacing: .02em; color: var(--accent); }
.theme-toggle { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 999px; padding: 6px 14px; font: inherit; font-size: 14px; cursor: pointer; }
.theme-toggle:hover { border-color: var(--accent); }
.eyebrow { margin: 0; text-transform: uppercase; letter-spacing: .12em; font-size: 12px; font-weight: 700; color: var(--accent); }
.name { margin: 6px 0 10px; font-size: clamp(2.2rem, 6vw, 3.6rem); line-height: 1.1; letter-spacing: -.02em; }
.tagline { margin: 0; max-width: 40rem; font-size: 1.15rem; color: var(--muted); }
.since { margin: 14px 0 0; font-size: 14px; color: var(--muted); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 14px; margin-bottom: 28px; }
.stat { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 18px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 4px; }
.stat-value { font-size: 2rem; font-weight: 750; line-height: 1.1; color: var(--accent); }
.unit { font-size: 1.1rem; margin-left: 2px; }
.stat-label { font-size: 14px; color: var(--muted); }
.block { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; padding: 22px; box-shadow: var(--shadow); margin-bottom: 20px; }
.block h2 { margin: 0 0 14px; font-size: 1.2rem; }
.columns { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.columns .block { margin-bottom: 20px; }
.badges { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.badge { background: var(--accent-soft); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; }
.badge strong { font-size: 15px; }
.badge span { font-size: 13px; color: var(--muted); }
.cards, .results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.card { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; }
.card h3 { margin: 0; font-size: 15px; }
.meta { margin: 4px 0 0; font-size: 13px; color: var(--muted); }
.result { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); }
.result:last-child { border-bottom: 0; }
.result-score { font-weight: 700; }
.result.passed .result-score { color: var(--pass); }
.posts { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
.post { border: 1px solid var(--border); border-radius: 14px; padding: 16px; }
.post h3 { margin: 0; font-size: 16px; }
.post p { margin: 8px 0 0; color: var(--muted); font-size: 14px; }
.empty { margin: 0; color: var(--muted); font-size: 14px; }
.footer { text-align: center; color: var(--muted); font-size: 13px; padding-top: 12px; }
@media (max-width: 720px) {
  .columns { grid-template-columns: 1fr; }
  .stat-value { font-size: 1.6rem; }
  .block { padding: 18px; }
}`;

const JS = `(function () {
  var source = document.getElementById('lms-data');
  var data = {};
  try { data = JSON.parse(source ? source.textContent : '{}') || {}; } catch (error) { data = {}; }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function fill(listId, emptyId, items, build) {
    var list = document.getElementById(listId);
    var empty = document.getElementById(emptyId);
    var has = Boolean(items && items.length);
    // Both ways, so the note is right even if the page lost its hidden attribute.
    if (empty) empty.hidden = has;
    if (!list || !has) return;
    items.forEach(function (item) { list.appendChild(build(item)); });
  }

  fill('achievements', 'achievements-empty', data.achievements, function (badge) {
    var item = el('li', 'badge');
    item.appendChild(el('strong', null, badge.title));
    item.appendChild(el('span', null, badge.description));
    return item;
  });

  fill('quizzes', 'quizzes-empty', data.quizzesCreated, function (quiz) {
    var item = el('li', 'card');
    item.appendChild(el('h3', null, quiz.title));
    var meta = quiz.questions + ' questions · ' + quiz.attempts + (quiz.attempts === 1 ? ' attempt' : ' attempts');
    if (quiz.averageScore !== null && quiz.averageScore !== undefined) meta += ' · average ' + quiz.averageScore + '%';
    item.appendChild(el('p', 'meta', meta));
    return item;
  });

  fill('results', 'results-empty', data.recentResults, function (result) {
    var item = el('li', 'result' + (result.passed ? ' passed' : ''));
    item.appendChild(el('span', 'result-quiz', result.quiz));
    item.appendChild(el('span', 'result-score', result.score + '%'));
    return item;
  });

  fill('posts', 'posts-empty', data.blogs, function (post) {
    var article = el('article', 'post');
    article.appendChild(el('h3', null, post.title));
    if (post.publishedAt) article.appendChild(el('time', 'meta', post.publishedAt));
    article.appendChild(el('p', null, post.excerpt));
    return article;
  });

  var toggle = document.getElementById('theme-toggle');
  if (toggle) toggle.addEventListener('click', function () { document.documentElement.classList.toggle('dark'); });
})();`;

function starterBundle() {
  return { html: HTML, css: CSS, js: JS };
}

module.exports = { starterBundle };
