import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const blogsDir = path.join(__dirname, '../blogs');
const outputDir = path.join(__dirname, '../public/articles');
const publicDir = path.join(__dirname, '../public');

const SITE_URL = 'https://0xi6r.github.io';
const SITE_NAME = '0xi6r';
const DEFAULT_IMAGE = `${SITE_URL}/0xi6r.png`;

function parseFrontmatter(content) {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) return { metadata: {}, body: content };

  const metadata = {};
  match[1].split('\n').forEach(line => {
    const [key, ...parts] = line.split(':');
    if (key && parts.length) {
      metadata[key.trim()] = parts.join(':').trim().replace(/^["']|["']$/g, '');
    }
  });

  return { metadata, body: match[2] };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripMarkdown(value) {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderInlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/!\[([^\]]*)\]\(([^\s)]+)(?:\s+[^)]*)?\)/g, (_, alt, source) => {
      const image = toAbsoluteUrl(source);
      return `<figure><img src="${image}" alt="${alt}" loading="lazy"></figure>`;
    })
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderMarkdownArticle(markdown) {
  const lines = markdown.split('\n');
  const html = [];
  let paragraph = [];
  let code = [];
  let inCode = false;

  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${renderInlineMarkdown(paragraph.join(' '))}</p>`);
      paragraph = [];
    }
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^ {0,3}```/.test(line)) {
      flushParagraph();
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
        code = [];
      }
      inCode = !inCode;
      continue;
    }

    if (inCode) {
      code.push(line);
      continue;
    }

    const heading = line.match(/^(#{2,3})\s+(.+)$/);
    const cells = row => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/);
    const divider = lines[index + 1];
    if (line.includes('|') && divider?.includes('|') &&
        cells(divider).every(cell => /^:?-+:?$/.test(cell.trim())) &&
        cells(line).length === cells(divider).length) {
      flushParagraph();
      const renderRow = (row, tag) => '<tr>' + cells(row).map(cell =>
        `<${tag}>${renderInlineMarkdown(cell.trim().replace(/\\\|/g, '|'))}</${tag}>`
      ).join('') + '</tr>';
      const rows = [];
      index++;
      while (lines[index + 1]?.includes('|') && !lines[index + 1].trimStart().startsWith('```')) {
        rows.push(renderRow(lines[++index], 'td'));
      }
      html.push(`<div class="table-scroll"><table><thead>${renderRow(line, 'th')}</thead><tbody>${rows.join('')}</tbody></table></div>`);
      continue;
    }
    const image = line.match(/^!\[([^\]]*)\]\(([^\s)]+)(?:\s+[^)]*)?\)$/);
    const list = line.match(/^\s*(?:[-*+] |\d+\. )(.+)$/);

    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
    } else if (image) {
      flushParagraph();
      html.push(`<figure><img src="${toAbsoluteUrl(image[2])}" alt="${escapeHtml(image[1])}" loading="lazy"></figure>`);
    } else if (list) {
      flushParagraph();
      html.push(`<p>• ${renderInlineMarkdown(list[1])}</p>`);
    } else if (line.trim()) {
      paragraph.push(line.trim());
    } else {
      flushParagraph();
    }
  }

  flushParagraph();
  if (code.length) html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  return html.join('\n');
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toAbsoluteUrl(value) {
  if (!value) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(value)) return value;

  const localPath = value.replace(/^\/+/, '');
  return fs.existsSync(path.join(publicDir, localPath))
    ? `${SITE_URL}/${localPath}`
    : DEFAULT_IMAGE;
}

const files = fs.readdirSync(blogsDir).filter(file => file.endsWith('.md'));
const sitemapEntries = [
  { url: `${SITE_URL}/`, priority: '1.0' },
];

files.forEach(filename => {
  const content = fs.readFileSync(path.join(blogsDir, filename), 'utf-8');
  const { metadata, body } = parseFrontmatter(content);
  const id = filename.replace('.md', '');
  const title = metadata.title || id.replace(/-/g, ' ');
  const description = stripMarkdown(metadata.excerpt || `${body.substring(0, 300)}...`);
  const category = metadata.category || 'General';
  const image = toAbsoluteUrl(metadata.image);
  const articleUrl = `${SITE_URL}/articles/${encodeURIComponent(id)}/`;
  const readerUrl = `${SITE_URL}/#/blog?post=${encodeURIComponent(id)}`;
  const outputPath = path.join(outputDir, id, 'index.html');
  const articleBody = stripMarkdown(body);
  const structuredData = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': articleUrl,
    mainEntityOfPage: articleUrl,
    headline: title,
    description,
    image,
    datePublished: metadata.date || undefined,
    dateModified: metadata.date || undefined,
    articleSection: category,
    keywords: category,
    articleBody,
    author: { '@id': `${SITE_URL}/#isaac` },
    publisher: { '@id': `${SITE_URL}/#isaac` },
    isPartOf: { '@id': `${SITE_URL}/#blog` },
    inLanguage: 'en',
  }).replace(/</g, '\\u003c');

  sitemapEntries.push({ url: articleUrl, lastmod: metadata.date, priority: '0.8' });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)} | ${SITE_NAME}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
    <meta name="author" content="Isaac">
    <link rel="canonical" href="${articleUrl}">
    <link rel="alternate" type="application/rss+xml" title="0xi6r Security Research RSS Feed" href="${SITE_URL}/rss.xml">
    <meta property="og:site_name" content="${SITE_NAME}">
    <meta property="og:type" content="article">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <meta property="og:url" content="${articleUrl}">
    <meta property="og:image" content="${image}">
    <meta property="article:published_time" content="${escapeHtml(metadata.date || '')}">
    <meta property="article:section" content="${escapeHtml(category)}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeHtml(title)}">
    <meta name="twitter:description" content="${escapeHtml(description)}">
    <meta name="twitter:image" content="${image}">
    <script type="application/ld+json">${structuredData}</script>
    <style>body{max-width:760px;margin:0 auto;padding:48px 24px;color:#18202c;background:#f2efe8;font:18px/1.65 system-ui,sans-serif}h1,h2,h3{font-family:Georgia,serif;line-height:1.05}h1{font-size:clamp(2.5rem,8vw,4.5rem)}h2{margin-top:2.3em}a{color:#1d4ed8}img{max-width:100%;height:auto}pre{overflow:auto;padding:1rem;background:#e3ddd0}code{font-size:.85em}.meta{color:#5d6567;font-size:.85rem}.category{color:#a63e2f;font-weight:700;text-transform:uppercase;letter-spacing:.08em}</style>
    <style>
      article pre, article table { background: #000; color: #fff; }
      article table { border-collapse: collapse; width: 100%; }
      article table a { color: inherit; }
      article th, article td { padding: .5rem; text-align: left; border: 1px solid #666; }
      .table-scroll { overflow-x: auto; }
    </style>
  </head>
  <body>
    <main>
      <article>
        <p class="category">${escapeHtml(category)}</p>
        <h1>${escapeHtml(title)}</h1>
        <p class="meta"><time datetime="${escapeHtml(metadata.date || '')}">${escapeHtml(metadata.date || '')}</time> · By Isaac</p>
        <p>${escapeHtml(description)}</p>
        ${renderMarkdownArticle(body)}
      </article>
      <p><a href="${readerUrl}">Read this article in the 0xi6r research archive</a></p>
    </main>
  </body>
</html>
`);
});

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries.map(({ url, lastmod, priority }) => `  <url>
    <loc>${escapeXml(url)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ''}
    <changefreq>monthly</changefreq>
    <priority>${priority}</priority>
  </url>`).join('\n')}
</urlset>`;

fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), sitemap);

console.log(`✅ Search-ready article pages generated: ${files.length} articles`);
