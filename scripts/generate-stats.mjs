#!/usr/bin/env node
/**
 * Aggregates public + private repository stats for riccodilios.
 * Writes SVG cards only — never private repo names or per-repo private detail.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "assets", "stats");
const TOKEN = process.env.STATS_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const LOGIN = process.env.STATS_LOGIN || "riccodilios";

if (!TOKEN) {
  console.error("Missing STATS_TOKEN / GH_TOKEN / GITHUB_TOKEN");
  process.exit(1);
}

const QUERY = `
query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar { totalContributions }
    }
    repositories(first: 100, ownerAffiliations: OWNER, orderBy: { field: PUSHED_AT, direction: DESC }) {
      totalCount
      nodes {
        isPrivate
        stargazerCount
        forkCount
        primaryLanguage { name }
        languages(first: 20) {
          edges { size node { name } }
        }
        defaultBranchRef {
          target {
            ... on Commit {
              history { totalCount }
            }
          }
        }
      }
    }
  }
}`;

async function ghGraphql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "riccodilios-profile-stats",
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) {
    throw new Error(JSON.stringify(body.errors || body, null, 2));
  }
  return body.data;
}

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const LANG_COLORS = {
  TypeScript: "#3b82f6",
  JavaScript: "#eab308",
  Python: "#38bdf8",
  PLpgSQL: "#818cf8",
  CSS: "#a78bfa",
  HTML: "#f97316",
  Shell: "#94a3b8",
  PowerShell: "#64748b",
  Dockerfile: "#60a5fa",
};

function aggregate(user) {
  const nodes = user.repositories.nodes;
  const langBytes = {};
  let stars = 0;
  let forks = 0;
  let commits = 0;
  let publicCount = 0;
  let privateCount = 0;
  const categories = new Set();

  for (const r of nodes) {
    if (r.isPrivate) privateCount += 1;
    else publicCount += 1;
    stars += r.stargazerCount;
    forks += r.forkCount;
    commits += r.defaultBranchRef?.target?.history?.totalCount || 0;
    if (r.primaryLanguage?.name) categories.add(r.primaryLanguage.name);
    for (const e of r.languages?.edges || []) {
      langBytes[e.node.name] = (langBytes[e.node.name] || 0) + e.size;
    }
  }

  const totalBytes = Object.values(langBytes).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(langBytes)
    .map(([name, bytes]) => ({
      name,
      bytes,
      pct: Math.round((bytes / totalBytes) * 1000) / 10,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  return {
    generatedAt: new Date().toISOString(),
    login: LOGIN,
    publicRepos: publicCount,
    privateRepos: privateCount,
    totalRepos: publicCount + privateCount,
    commits,
    stars,
    forks,
    contributions: user.contributionsCollection.contributionCalendar.totalContributions,
    languageCount: languages.length,
    languages,
  };
}

function panel(w, h, title, subtitle, inner) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#070b14"/>
      <stop offset="55%" stop-color="#0b1220"/>
      <stop offset="100%" stop-color="#10182b"/>
    </linearGradient>
    <linearGradient id="stroke" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.55"/>
      <stop offset="50%" stop-color="#6366f1" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#7c3aed" stop-opacity="0.45"/>
    </linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="18" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="${w}" height="${h}" rx="18" fill="url(#bg)"/>
  <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="17" fill="none" stroke="url(#stroke)" stroke-width="1.5"/>
  <circle cx="${w - 90}" cy="40" r="70" fill="#1d4ed8" opacity="0.08" filter="url(#soft)"/>
  <circle cx="80" cy="${h - 30}" r="60" fill="#7c3aed" opacity="0.07" filter="url(#soft)"/>
  <text x="28" y="42" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="20" font-weight="700">${esc(title)}</text>
  <text x="28" y="64" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(subtitle)}</text>
  ${inner}
  <text x="${w - 24}" y="${h - 16}" text-anchor="end" fill="#475569" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="10">authenticated aggregate · no private names</text>
</svg>`;
}

function overviewSvg(stats) {
  const cells = [
    { label: "Repositories", value: stats.totalRepos },
    { label: "Public", value: stats.publicRepos },
    { label: "Private", value: stats.privateRepos },
    { label: "Commits", value: stats.commits },
    { label: "Contributions", value: stats.contributions },
    { label: "Languages", value: stats.languageCount },
  ];
  const gap = 18;
  const startX = 28;
  const startY = 92;
  const cellW = 124;
  const cellH = 78;
  const inner = cells
    .map((c, i) => {
      const col = i % 6;
      const x = startX + col * (cellW + gap);
      const y = startY;
      return `
  <g transform="translate(${x},${y})">
    <rect width="${cellW}" height="${cellH}" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
    <text x="16" y="34" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" font-weight="700">${esc(c.value)}</text>
    <text x="16" y="58" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11">${esc(c.label)}</text>
  </g>`;
    })
    .join("");

  return panel(
    900,
    210,
    "Engineering statistics",
    `Account-wide verified metrics · @${stats.login}`,
    inner,
  );
}

function languagesSvg(stats) {
  const top = stats.languages.slice(0, 6);
  const maxPct = Math.max(...top.map((l) => l.pct), 1);
  const rows = top
    .map((l, i) => {
      const y = 92 + i * 36;
      const barW = Math.max(8, Math.round((l.pct / maxPct) * 620));
      const color = LANG_COLORS[l.name] || "#64748b";
      return `
  <text x="28" y="${y}" fill="#e2e8f0" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">${esc(l.name)}</text>
  <text x="150" y="${y}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="12">${esc(l.pct)}%</text>
  <rect x="210" y="${y - 12}" width="620" height="14" rx="7" fill="#111827"/>
  <rect x="210" y="${y - 12}" width="${barW}" height="14" rx="7" fill="${color}"/>`;
    })
    .join("");

  return panel(
    900,
    340,
    "Language stack",
    "Repository-weighted bytes across public and private repositories",
    rows,
  );
}

function metaJson(stats) {
  return {
    generatedAt: stats.generatedAt,
    login: stats.login,
    publicRepos: stats.publicRepos,
    privateRepos: stats.privateRepos,
    totalRepos: stats.totalRepos,
    commits: stats.commits,
    stars: stats.stars,
    forks: stats.forks,
    contributions: stats.contributions,
    languageCount: stats.languageCount,
    languages: stats.languages.map(({ name, pct }) => ({ name, pct })),
  };
}

const data = await ghGraphql(QUERY, { login: LOGIN });
const stats = aggregate(data.user);
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "overview.svg"), overviewSvg(stats));
writeFileSync(join(OUT, "languages.svg"), languagesSvg(stats));
writeFileSync(join(OUT, "stats.json"), JSON.stringify(metaJson(stats), null, 2) + "\n");
console.log(
  `Wrote stats for @${stats.login}: ${stats.totalRepos} repos (${stats.publicRepos} public / ${stats.privateRepos} private), ${stats.commits} commits, ${stats.contributions} contributions`,
);
