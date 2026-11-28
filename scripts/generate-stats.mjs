#!/usr/bin/env node
/**
 * Custom animated profile visuals for riccodilios.
 * Aggregates public + private stats. Never writes private repo names into SVGs.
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
        name
        isPrivate
        description
        stargazerCount
        forkCount
        updatedAt
        primaryLanguage { name color }
        languages(first: 20) {
          edges { size node { name color } }
        }
        defaultBranchRef {
          target {
            ... on Commit { history { totalCount } }
          }
        }
      }
    }
  }
}`;

/** Public project blurbs — only used for public repos. */
const PUBLIC_BLURBS = {
  gearvo: "Multi-tenant automotive business OS — CRM, inventory, repairs, payments.",
  capsule: "Medication adherence PWA — schedules, reminders, bilingual EN/AR.",
  "rakan-portfolio": "Personal engineering portfolio and product showcase.",
  riccodilios: "GitHub profile — engineering signal and authenticated stats.",
};

/** Confidential showcase (no private source, no sensitive naming beyond approved brands). */
const PRIVATE_CARDS = [
  {
    code: "IGRC",
    title: "Enterprise GRC",
    blurb: "Governance, risk & compliance platform for regulated orgs.",
    stack: "TS · Postgres · OpenAPI · AI",
    pct: 92,
  },
  {
    code: "HILM",
    title: "AI Workspace OS",
    blurb: "Personal + workspace operating system with hard domain boundaries.",
    stack: "React · Supabase · PWA · AI",
    pct: 94,
  },
  {
    code: "FIN",
    title: "Personal Finance",
    blurb: "Encrypted finance SaaS with regional payments and AI insights.",
    stack: "Next · Convex · Clerk · Pay",
    pct: 88,
  },
  {
    code: "RIV",
    title: "Competitor Intel",
    blurb: "URL/idea → crawl + LLM reports and actionable themes.",
    stack: "Next · Convex · Scraper",
    pct: 90,
  },
  {
    code: "PAB",
    title: "Autonomous Biz OS",
    blurb: "Agent command center with approvals and job queues.",
    stack: "Next · pgvector · AI SDK",
    pct: 87,
  },
  {
    code: "MED",
    title: "Health Data Eng",
    blurb: "Read-only medical DB analysis and migration evidence tooling.",
    stack: "Python · SQL Server",
    pct: 85,
  },
];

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
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return "updated just now";
  if (h < 48) return `updated ${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 60) return `updated ${d}d ago`;
  return `updated ${Math.floor(d / 30)}mo ago`;
}

function langShare(edges) {
  const total = edges.reduce((a, e) => a + e.size, 0) || 1;
  const top = [...edges].sort((a, b) => b.size - a.size)[0];
  return {
    name: top?.node?.name || "TypeScript",
    color: top?.node?.color || "#3b82f6",
    pct: Math.round(((top?.size || 0) / total) * 100),
  };
}

function aggregate(user) {
  const nodes = user.repositories.nodes;
  const langBytes = {};
  let stars = 0;
  let forks = 0;
  let commits = 0;
  let publicCount = 0;
  let privateCount = 0;
  const publicRepos = [];
  const allRepos = [];

  for (const r of nodes) {
    const commitsN = r.defaultBranchRef?.target?.history?.totalCount || 0;
    if (r.isPrivate) privateCount += 1;
    else {
      publicCount += 1;
      publicRepos.push(r);
    }
    allRepos.push({
      name: r.name,
      isPrivate: r.isPrivate,
      stargazerCount: r.stargazerCount,
      commits: commitsN,
      primaryLanguage: r.primaryLanguage,
      updatedAt: r.updatedAt,
      description: r.description,
      languages: r.languages,
    });
    stars += r.stargazerCount;
    forks += r.forkCount;
    commits += commitsN;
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
      color: LANG_COLORS[name] || "#64748b",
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
    publicList: publicRepos,
    allRepos,
  };
}

function shell(w, h, inner, aria) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(aria)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#05070f"/>
      <stop offset="50%" stop-color="#0a1222"/>
      <stop offset="100%" stop-color="#0c1020"/>
    </linearGradient>
    <linearGradient id="stroke" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.65"/>
      <stop offset="55%" stop-color="#6366f1" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#7c3aed" stop-opacity="0.55"/>
    </linearGradient>
    <radialGradient id="nebula" cx="70%" cy="45%" r="45%">
      <stop offset="0%" stop-color="#1e3a8a" stop-opacity="0.45"/>
      <stop offset="55%" stop-color="#312e81" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#05070f" stop-opacity="0"/>
    </radialGradient>
    <filter id="glow"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <style><![CDATA[
      .pulse { animation: pulse 2.8s ease-in-out infinite; }
      @keyframes pulse { 0%,100%{opacity:.55} 50%{opacity:1} }
      .spin { transform-origin: 610px 210px; animation: spin 48s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .float { animation: float 5s ease-in-out infinite; }
      @keyframes float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-4px)} }
      .draw { animation: draw 1.4s ease-out forwards; }
      @keyframes draw { from { stroke-dashoffset: 220 } to { stroke-dashoffset: 0 } }
    ]]></style>
  </defs>
  <rect width="${w}" height="${h}" rx="20" fill="url(#bg)"/>
  <rect width="${w}" height="${h}" rx="20" fill="url(#nebula)"/>
  <rect x="1.2" y="1.2" width="${w - 2.4}" height="${h - 2.4}" rx="18.5" fill="none" stroke="url(#stroke)" stroke-width="1.4"/>
  ${inner}
</svg>`;
}

function galaxySvg(stats) {
  const arms = stats.languages.slice(0, 4);
  const cx = 640;
  const cy = 210;
  const flatten = 0.52;
  const armColors = arms.length
    ? arms.map((a) => a.color)
    : ["#3b82f6", "#eab308", "#a78bfa", "#38bdf8"];

  // Faint starfield across the whole card
  const backdrop = Array.from({ length: 160 }, (_, i) => {
    const seed = (i * 47) % 89;
    const x = 12 + ((i * 53) % 876);
    const y = 12 + ((i * 31 + seed) % 406);
    const s = 0.35 + (seed % 5) * 0.22;
    const op = 0.12 + (seed % 6) * 0.06;
    return `<circle cx="${x}" cy="${y}" r="${s.toFixed(2)}" fill="#e2e8f0" opacity="${op.toFixed(2)}">
      <animate attributeName="opacity" values="${op.toFixed(2)};${Math.min(0.55, op + 0.25).toFixed(2)};${op.toFixed(2)}" dur="${(2.4 + (seed % 8) * 0.4).toFixed(1)}s" begin="${(seed % 11) * 0.15}s" repeatCount="indefinite"/>
    </circle>`;
  }).join("");

  // Logarithmic spiral arms (fixed formation — no full spin)
  const spiralDots = [0, 1, 2].flatMap((arm) => {
    const color = armColors[arm % armColors.length];
    return Array.from({ length: 95 }, (_, i) => {
      const t = i / 94;
      const angle = arm * ((Math.PI * 2) / 3) + t * Math.PI * 2.35;
      const radius = 18 + t * 195;
      const jitter = ((i * 13 + arm * 17) % 7) - 3;
      const x = cx + Math.cos(angle) * (radius + jitter);
      const y = cy + Math.sin(angle) * (radius * flatten + jitter * 0.4);
      const s = 0.7 + (i % 9 === 0 ? 1.6 : 0) + (i % 5) * 0.18;
      const op = 0.25 + (1 - t) * 0.45 + (i % 4) * 0.05;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.toFixed(2)}" fill="${color}" opacity="${Math.min(0.95, op).toFixed(2)}">
        <animate attributeName="opacity" values="${(op * 0.7).toFixed(2)};${Math.min(1, op + 0.2).toFixed(2)};${(op * 0.7).toFixed(2)}" dur="${(3 + (i % 6) * 0.45).toFixed(1)}s" begin="${(i % 9) * 0.12}s" repeatCount="indefinite"/>
      </circle>`;
    });
  }).join("");

  // Soft nebula haze along arms
  const haze = [0, 1, 2]
    .map((arm) => {
      const color = armColors[arm % armColors.length];
      const angle = arm * ((Math.PI * 2) / 3) + 1.2;
      const radius = 110;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius * flatten;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="48" fill="${color}" opacity="0.08" filter="url(#glow)"/>`;
    })
    .join("");

  const rings = [55, 95, 140, 185]
    .map(
      (r, i) =>
        `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${(r * flatten).toFixed(1)}" fill="none" stroke="#475569" stroke-opacity="${0.16 - i * 0.02}" stroke-dasharray="${3 + i} ${5 + i}"/>`,
    )
    .join("");

  // All repos as visible bodies on the spiral (public named, private unnamed but clear)
  const repos = [...stats.allRepos].sort((a, b) => b.commits - a.commits);
  const n = Math.max(repos.length, 1);
  const planets = repos
    .map((r, i) => {
      const arm = i % 3;
      const slot = Math.floor(i / 3);
      const slots = Math.ceil(n / 3);
      const t = 0.18 + (slot / Math.max(slots - 1, 1)) * 0.72;
      const angle = arm * ((Math.PI * 2) / 3) + t * Math.PI * 2.05 + 0.35;
      const radius = 48 + t * 168;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius * flatten;
      const body = r.isPrivate
        ? 6.5 + Math.min(3.2, Math.sqrt(r.commits || 1) * 0.2)
        : 7.5 + Math.min(3.5, Math.sqrt(r.commits || 1) * 0.28);
      const color = r.primaryLanguage?.color || armColors[arm % armColors.length];
      const bob = 1.8 + (i % 5) * 0.4;
      const dur = 4 + (i % 7) * 0.5;
      // Private = solid body + dashed halo (visible). Public = named label.
      const label = r.isPrivate
        ? `<circle cx="0" cy="0" r="${(body + 3).toFixed(1)}" fill="none" stroke="#f8fafc" stroke-width="1.4" stroke-opacity="0.55" stroke-dasharray="3 2.5"/>`
        : `<text x="${(body + 10).toFixed(1)}" y="4" fill="#f8fafc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11" font-weight="700">★ ${r.stargazerCount}  ${esc(r.name)}</text>`;
      return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <animateTransform attributeName="transform" type="translate" additive="sum" values="0 0; 0 ${(-bob).toFixed(1)}; ${(bob * 0.3).toFixed(1)} ${(bob * 0.35).toFixed(1)}; 0 0" dur="${dur.toFixed(1)}s" begin="${(i % 8) * 0.18}s" repeatCount="indefinite"/>
        <circle cx="0" cy="0" r="${(body * 2.4).toFixed(1)}" fill="${color}" opacity="0.28" filter="url(#glow)"/>
        <circle cx="0" cy="0" r="${body.toFixed(1)}" fill="${color}" stroke="#ffffff" stroke-width="1.15" stroke-opacity="0.55">
          <animate attributeName="opacity" values="0.88;1;0.92;1;0.88" dur="${(4.2 + (i % 5) * 0.35).toFixed(1)}s" repeatCount="indefinite"/>
        </circle>
        <circle cx="${(-body * 0.28).toFixed(1)}" cy="${(-body * 0.25).toFixed(1)}" r="${Math.max(1, body * 0.24).toFixed(1)}" fill="#fff" opacity="0.45"/>
        ${label}
      </g>`;
    })
    .join("");

  const armLegend = arms
    .map(
      (l, i) => `
      <circle cx="36" cy="${278 + i * 26}" r="4" fill="${l.color}"/>
      <text x="50" y="${282 + i * 26}" fill="#cbd5e1" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">${esc(l.name)}</text>
      <text x="168" y="${282 + i * 26}" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12">${l.pct}%</text>`,
    )
    .join("");

  const inner = `
  ${backdrop}
  <text x="36" y="42" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">REPO GALAXY</text>
  <text x="36" y="78" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="34" font-weight="700">@${esc(stats.login)}</text>
  <text x="36" y="108" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="14">${stats.stars} stars · ${stats.totalRepos} repositories</text>
  <text x="36" y="132" fill="#64748b" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${stats.publicRepos} named · ${stats.privateRepos} private bodies</text>

  <text x="36" y="258" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11" letter-spacing="1.5">ARMS</text>
  ${armLegend}

  ${haze}
  ${rings}
  ${spiralDots}
  ${planets}

  <circle cx="${cx}" cy="${cy}" r="13" fill="#bfdbfe" filter="url(#glow)" opacity="0.95">
    <animate attributeName="r" values="11;14;12;13;11" dur="6.5s" repeatCount="indefinite"/>
  </circle>
  <circle cx="${cx}" cy="${cy}" r="4.5" fill="#f8fafc"/>`;

  return shell(900, 430, inner, "Animated repository galaxy");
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
  const inner = `
  <text x="36" y="42" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">SIGNAL</text>
  <text x="36" y="74" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="26" font-weight="700">Engineering statistics</text>
  <text x="36" y="98" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">Authenticated aggregate · public + private · no private names</text>
  ${cells
    .map((c, i) => {
      const x = 36 + (i % 6) * 142;
      const y = 128;
      return `<g>
        <rect x="${x}" y="${y}" width="130" height="86" rx="14" fill="#0b1324" stroke="#1e293b"/>
        <text x="${x + 16}" y="${y + 40}" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="30" font-weight="700">${esc(c.value)}</text>
        <text x="${x + 16}" y="${y + 64}" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">${esc(c.label)}</text>
      </g>`;
    })
    .join("")}`;
  return shell(900, 250, inner, "Engineering statistics");
}

function languagesSvg(stats) {
  const top = stats.languages.slice(0, 6);
  const max = Math.max(...top.map((l) => l.pct), 1);
  const barX = 220;
  const barW = 640;
  const rows = top
    .map((l, i) => {
      const y = 128 + i * 36;
      const w = Math.max(8, Math.round((l.pct / max) * barW));
      return `
      <text x="36" y="${y}" fill="#e2e8f0" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="14">${esc(l.name)}</text>
      <text x="200" y="${y}" text-anchor="end" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12">${l.pct}%</text>
      <rect x="${barX}" y="${y - 10}" width="${barW}" height="12" rx="6" fill="#111827"/>
      <rect x="${barX}" y="${y - 10}" width="${w}" height="12" rx="6" fill="${l.color}">
        <animate attributeName="width" from="0" to="${w}" dur="${0.7 + i * 0.12}s" fill="freeze"/>
      </rect>`;
    })
    .join("");
  const inner = `
  <text x="36" y="40" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">ELEMENTS</text>
  <text x="36" y="70" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="26" font-weight="700">Language stack</text>
  <text x="36" y="96" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">Repository-weighted across public and private repos</text>
  ${rows}`;
  return shell(900, 360, inner, "Language stack");
}

function donut(cx, cy, r, pct, color) {
  const c = 2 * Math.PI * r;
  const dash = (pct / 100) * c;
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1e293b" stroke-width="8"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="8"
      stroke-linecap="round" stroke-dasharray="${dash} ${c}" transform="rotate(-90 ${cx} ${cy})">
      <animate attributeName="stroke-dasharray" from="0 ${c}" to="${dash} ${c}" dur="1.1s" fill="freeze"/>
    </circle>
    <text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="14" font-weight="700">${pct}%</text>`;
}

function projectsSvg(stats) {
  const pubs = stats.publicList
    .filter((r) => r.name !== "riccodilios")
    .concat(stats.publicList.filter((r) => r.name === "riccodilios"))
    .slice(0, 4);

  const cards = pubs
    .map((r, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 28 + col * 430;
      const y = 100 + row * 168;
      const share = langShare(r.languages?.edges || []);
      const blurb = PUBLIC_BLURBS[r.name] || r.description || "Public engineering project.";
      const live = Date.now() - new Date(r.updatedAt).getTime() < 1000 * 60 * 60 * 24 * 60;
      return `
      <g>
        <rect x="${x}" y="${y}" width="414" height="152" rx="16" fill="#0b1324" stroke="#1e293b"/>
        <circle cx="${x + 392}" cy="${y + 22}" r="5" fill="${live ? "#22c55e" : "#64748b"}">
          <animate attributeName="opacity" values="0.45;1;0.45" dur="2.2s" repeatCount="indefinite"/>
        </circle>
        <text x="${x + 22}" y="${y + 36}" fill="#f8fafc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="18" font-weight="700">${esc(r.name)} <tspan fill="#64748b">_</tspan></text>
        <text x="${x + 22}" y="${y + 64}" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(blurb.slice(0, 54))}</text>
        <text x="${x + 22}" y="${y + 82}" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(blurb.length > 54 ? blurb.slice(54, 108) : "")}</text>
        <rect x="${x + 22}" y="${y + 108}" width="88" height="24" rx="12" fill="#111827" stroke="#334155"/>
        <circle cx="${x + 36}" cy="${y + 120}" r="4" fill="${share.color}"/>
        <text x="${x + 46}" y="${y + 124}" fill="#cbd5e1" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="11">${esc(share.name)}</text>
        <text x="${x + 22}" y="${y + 142}" fill="#475569" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">★ ${r.stargazerCount} · ${esc(relativeTime(r.updatedAt))}</text>
        ${donut(x + 360, y + 88, 26, share.pct || 90, share.color)}
      </g>`;
    })
    .join("");

  const inner = `
  <text x="28" y="36" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">PROJECTS.LIST</text>
  <text x="28" y="68" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="26" font-weight="700">Brightest stars</text>
  <text x="720" y="64" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12">${pubs.length} projects</text>
  ${cards}`;
  return shell(900, 450, inner, "Brightest stars project cards");
}

function wrapBlurb(text, max = 46) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
    if (lines.length === 2) break;
  }
  if (cur && lines.length < 2) lines.push(cur);
  return [lines[0] || "", lines[1] || ""];
}

function advancedGridSvg(cards, opts) {
  const { kicker, title, meta, stroke = "#312e81", badge = "ADVANCED" } = opts;
  const cardH = 150;
  const body = cards
    .map((c, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 28 + col * 430;
      const y = 92 + row * (cardH + 14);
      const [line1, line2] = wrapBlurb(c.blurb, 44);
      const badgeW = Math.max(92, badge.length * 8 + 28);
      return `
    <g>
      <rect x="${x}" y="${y}" width="414" height="${cardH}" rx="16" fill="#0b1324" stroke="${stroke}"/>
      <rect x="${x + 18}" y="${y + 16}" width="${badgeW}" height="20" rx="6" fill="#1e1b4b"/>
      <text x="${x + 28}" y="${y + 30}" fill="#a5b4fc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="10">${esc(badge)}</text>
      <circle cx="${x + 392}" cy="${y + 26}" r="5" fill="#22c55e">
        <animate attributeName="opacity" values="0.45;1;0.45" dur="2.2s" repeatCount="indefinite"/>
      </circle>
      <text x="${x + 18}" y="${y + 58}" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="16" font-weight="700">${esc(c.code)} · ${esc(c.title)}</text>
      <text x="${x + 18}" y="${y + 82}" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(line1)}</text>
      <text x="${x + 18}" y="${y + 100}" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(line2)}</text>
      <text x="${x + 18}" y="${y + 130}" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">${esc(c.stack)}</text>
      ${donut(x + 372, y + 88, 22, c.pct, "#6366f1")}
    </g>`;
    })
    .join("");

  const rows = Math.ceil(cards.length / 2);
  const h = 92 + rows * (cardH + 14) + 20;
  const inner = `
  <text x="28" y="34" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">${esc(kicker)}</text>
  <text x="28" y="64" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="26" font-weight="700">${esc(title)}</text>
  <text x="680" y="60" text-anchor="end" fill="#64748b" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12">${esc(meta)}</text>
  ${body}`;
  return shell(900, h, inner, title);
}

function brightestSvg() {
  return advancedGridSvg(BRIGHTEST_ADVANCED, {
    kicker: "PROJECTS.LIST",
    title: "Brightest stars",
    meta: "highest technical depth",
    stroke: "#1e293b",
    badge: "ADVANCED",
  });
}

function privateSvg() {
  return advancedGridSvg(PRIVATE_CARDS, {
    kicker: "RESTRICTED",
    title: "Private engineering",
    meta: "source withheld",
    stroke: "#312e81",
    badge: "CONFIDENTIAL",
  });
}

function heroSvg(stats) {
  const inner = `
  <text x="450" y="88" text-anchor="middle" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="52" font-weight="700">Ricco</text>
  <text x="450" y="128" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="18">Full Stack Product Engineer</text>
  <text x="450" y="160" text-anchor="middle" fill="#64748b" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">${stats.totalRepos} systems · ${stats.commits} commits · ${stats.contributions} contributions</text>`;
  return shell(900, 200, inner, "Ricco hero");
}

function linkButtonSvg(label) {
  // Compact chips — readable on desktop, less dominant on mobile profile width
  return shell(
    108,
    32,
    `<rect x="1" y="1" width="106" height="30" rx="15" fill="#0b1324" stroke="#334155"/>
     <text x="54" y="21" text-anchor="middle" fill="#93c5fd" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="11" font-weight="600">${esc(label)}</text>`,
    label,
  );
}

/**
 * Most technically advanced systems for Brightest stars (not “public popularity”).
 * Shown as confidentiality cards — no private repo links.
 */
const BRIGHTEST_ADVANCED = [
  {
    code: "HILM",
    title: "AI Workspace OS",
    blurb: "Dual Personal/Workspace OS with RLS, boundary enforcement, push, and production AI flows.",
    stack: "React · Supabase · PWA · Netlify",
    pct: 96,
  },
  {
    code: "IGRC",
    title: "Enterprise GRC",
    blurb: "Monorepo GRC platform — OpenAPI contracts, Postgres, RBAC, AI assistant + RAG workflows.",
    stack: "TS · Express · Drizzle · OpenAPI",
    pct: 95,
  },
  {
    code: "PABOS",
    title: "Autonomous Biz OS",
    blurb: "Multi-agent command center with approval queues, pgvector, and Postgres job workers.",
    stack: "Next · pg-boss · AI SDK · Stripe",
    pct: 93,
  },
  {
    code: "RIVAL",
    title: "Competitor Intel",
    blurb: "Crawl + LLM report pipeline with dedicated scraper service and Convex-backed boards.",
    stack: "Next · Convex · OpenRouter · Scraper",
    pct: 92,
  },
];

const data = await ghGraphql(QUERY, { login: LOGIN });
const stats = aggregate(data.user);
mkdirSync(OUT, { recursive: true });

function projectCardSvg(r) {
  const share = langShare(r.languages?.edges || []);
  const blurb = PUBLIC_BLURBS[r.name] || r.description || "Public engineering project.";
  const live = Date.now() - new Date(r.updatedAt).getTime() < 1000 * 60 * 60 * 24 * 60;
  const inner = `
  <circle cx="400" cy="24" r="5" fill="${live ? "#22c55e" : "#64748b"}">
    <animate attributeName="opacity" values="0.45;1;0.45" dur="2.2s" repeatCount="indefinite"/>
  </circle>
  <text x="24" y="36" fill="#f8fafc" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="20" font-weight="700">${esc(r.name)} <tspan fill="#64748b">_</tspan></text>
  <text x="24" y="68" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">${esc(blurb.slice(0, 58))}</text>
  <text x="24" y="88" fill="#94a3b8" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="13">${esc(blurb.length > 58 ? blurb.slice(58, 110) : "")}</text>
  <rect x="24" y="112" width="96" height="26" rx="13" fill="#111827" stroke="#334155"/>
  <circle cx="40" cy="125" r="4" fill="${share.color}"/>
  <text x="50" y="129" fill="#cbd5e1" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="12">${esc(share.name)}</text>
  <text x="24" y="158" fill="#475569" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="11">★ ${r.stargazerCount} · ${esc(relativeTime(r.updatedAt))}</text>
  ${donut(380, 120, 28, share.pct || 90, share.color)}`;
  return shell(440, 180, inner, r.name);
}

function sectionTitle(kicker, title, w = 900, h = 72) {
  return shell(
    w,
    h,
    `<text x="28" y="30" fill="#60a5fa" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12" letter-spacing="2">${esc(kicker)}</text>
     <text x="28" y="56" fill="#f8fafc" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="24" font-weight="700">${esc(title)}</text>`,
    title,
  );
}

writeFileSync(join(OUT, "hero.svg"), heroSvg(stats));
writeFileSync(join(OUT, "btn-portfolio.svg"), linkButtonSvg("Portfolio"));
writeFileSync(join(OUT, "btn-linkedin.svg"), linkButtonSvg("LinkedIn"));
writeFileSync(join(OUT, "btn-github.svg"), linkButtonSvg("GitHub"));
writeFileSync(join(OUT, "galaxy.svg"), galaxySvg(stats));
writeFileSync(join(OUT, "overview.svg"), overviewSvg(stats));
writeFileSync(join(OUT, "languages.svg"), languagesSvg(stats));
writeFileSync(join(OUT, "projects.svg"), projectsSvg(stats));
writeFileSync(join(OUT, "brightest.svg"), brightestSvg());
writeFileSync(join(OUT, "section-brightest.svg"), sectionTitle("PROJECTS.LIST", "Brightest stars"));
writeFileSync(join(OUT, "section-private.svg"), sectionTitle("RESTRICTED", "Private engineering"));
writeFileSync(join(OUT, "private.svg"), privateSvg());

writeFileSync(
  join(OUT, "stats.json"),
  JSON.stringify(
    {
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
      publicProjects: stats.publicList.map((r) => r.name),
    },
    null,
    2,
  ) + "\n",
);

console.log(
  `Generated visuals for @${stats.login}: galaxy + projects + private cards + stats (${stats.totalRepos} repos, ${stats.commits} commits)`,
);
