import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'mszylkowski';
const TOKEN = process.env.GITHUB_TOKEN;
const OUT_DIR = process.env.OUT_DIR || 'dist';

if (!TOKEN) {
  console.error('GITHUB_TOKEN is required');
  process.exit(1);
}

const query = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar { totalContributions }
    }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
      }
    }
  }
}
`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
    'User-Agent': 'mszylkowski-profile-metrics',
  },
  body: JSON.stringify({ query, variables: { login: USERNAME } }),
});

if (!res.ok) {
  console.error('GitHub GraphQL error:', res.status, await res.text());
  process.exit(1);
}

const json = await res.json();
if (json.errors) {
  console.error('GraphQL errors:', JSON.stringify(json.errors, null, 2));
  process.exit(1);
}

const user = json.data.user;
const repos = user.repositories.nodes || [];
const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);
const totalForks = repos.reduce((sum, r) => sum + (r.forkCount || 0), 0);
const publicRepos = user.repositories.totalCount || repos.length;
const totalContribs = user.contributionsCollection.contributionCalendar.totalContributions || 0;
const totalCommits = user.contributionsCollection.totalCommitContributions || 0;
const totalPRs = user.contributionsCollection.totalPullRequestContributions || 0;

// Aggregate languages across non-fork public repos (exclude HTML/CSS boilerplate bias slightly? No, keep honest)
const langMap = new Map();
for (const repo of repos) {
  for (const edge of repo.languages?.edges || []) {
    const { name, color } = edge.node;
    const prev = langMap.get(name) || { name, color: color || '#FBBC04', size: 0 };
    prev.size += edge.size;
    langMap.set(name, prev);
  }
}

const totalBytes = [...langMap.values()].reduce((s, l) => s + l.size, 0) || 1;
const topLangs = [...langMap.values()]
  .sort((a, b) => b.size - a.size)
  .slice(0, 6)
  .map((l) => ({
    ...l,
    pct: Math.max(0.5, (l.size / totalBytes) * 100),
  }));

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderCard(theme) {
  const isDark = theme === 'dark';
  const bg = isDark ? '#202124' : '#F8F9FA';
  const surface = isDark ? '#303134' : '#FFFFFF';
  const border = isDark ? '#3C4043' : '#E8EAED';
  const text = isDark ? '#E8EAED' : '#202124';
  const muted = isDark ? '#9AA0A6' : '#5F6368';
  const accent = isDark ? '#FBBC04' : '#F9A825';

  const stats = [
    { label: 'Total Stars', value: totalStars },
    { label: 'Yearly Contributions', value: totalContribs },
    { label: 'Commits (1y)', value: totalCommits },
    { label: 'Pull Requests (1y)', value: totalPRs },
    { label: 'Original Repos', value: publicRepos },
    { label: 'Repo Forks', value: totalForks },
  ];

  // Stacked language bar
  const barX = 472;
  const barY = 66;
  const barW = 396;
  const barH = 12;
  let curX = barX;
  const topSum = topLangs.reduce((s, l) => s + l.pct, 0) || 100;
  const barSegments = topLangs
    .map((l) => {
      const w = (l.pct / topSum) * barW;
      const seg = `<rect x="${curX.toFixed(1)}" y="${barY}" width="${Math.max(2, w).toFixed(1)}" height="${barH}" fill="${esc(l.color)}" />`;
      curX += w;
      return seg;
    })
    .join('\n      ');

  const langLegend = topLangs
    .map((l, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 472 + col * 204;
      const y = 104 + row * 28;
      return `
    <circle cx="${x + 5}" cy="${y - 4}" r="5" fill="${esc(l.color)}" />
    <text x="${x + 16}" y="${y}" font-size="13" font-weight="600" fill="${text}">${esc(l.name)}</text>
    <text x="${x + 186}" y="${y}" text-anchor="end" font-size="12.5" font-weight="500" fill="${muted}">${l.pct.toFixed(1)}%</text>`;
    })
    .join('');

  const statCells = stats
    .map((s, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 28 + col * 134;
      const y = 58 + row * 66;
      return `
    <rect x="${x}" y="${y}" width="124" height="56" rx="12" fill="${surface}" stroke="${border}" stroke-width="1" />
    <text x="${x + 12}" y="${y + 26}" font-size="20" font-weight="700" fill="${accent}">${esc(s.value)}</text>
    <text x="${x + 12}" y="${y + 44}" font-size="10.5" font-weight="500" fill="${muted}">${esc(s.label)}</text>`;
    })
    .join('');

  const updated = new Date().toISOString().slice(0, 10);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="205" viewBox="0 0 900 205" role="img" aria-label="GitHub Metrics for ${esc(USERNAME)}">
  <defs>
    <clipPath id="lang-bar-clip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" />
    </clipPath>
  </defs>
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif">
    <!-- Left Panel: GitHub Activity -->
    <rect x="1" y="1" width="438" height="203" rx="20" fill="${bg}" stroke="${border}" stroke-width="1.5" />
    <circle cx="28" cy="30" r="4.5" fill="#FBBC04" />
    <text x="40" y="34.5" font-size="14" font-weight="700" fill="${text}">GitHub Activity</text>
    <text x="416" y="34" text-anchor="end" font-size="11" fill="${muted}">Updated ${updated}</text>
    ${statCells}

    <!-- Right Panel: Top Languages -->
    <rect x="451" y="1" width="448" height="203" rx="20" fill="${bg}" stroke="${border}" stroke-width="1.5" />
    <circle cx="478" cy="30" r="4.5" fill="#FBBC04" />
    <text x="490" y="34.5" font-size="14" font-weight="700" fill="${text}">Top Languages</text>
    <text x="874" y="34" text-anchor="end" font-size="11" fill="${muted}">Public Original Repos</text>

    <g clip-path="url(#lang-bar-clip)">
      ${barSegments}
    </g>
    ${langLegend}
  </g>
</svg>
`;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'metrics-dark.svg'), renderCard('dark'), 'utf8');
fs.writeFileSync(path.join(OUT_DIR, 'metrics-light.svg'), renderCard('light'), 'utf8');
console.log(`Generated metrics-dark.svg and metrics-light.svg in ${OUT_DIR}`);
