import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

const site = 'https://barbacane.dev';

// The sitemap's lastmod for each published post: its updatedDate, else its
// publishDate. The blog index takes the newest. Other pages carry none, since
// no date says when they last changed.
const blogDir = new URL('./src/content/blog/', import.meta.url);
const lastmod = new Map();
for (const file of readdirSync(blogDir).filter((name) => name.endsWith('.md'))) {
  const frontmatter = readFileSync(new URL(file, blogDir), 'utf8').split('\n---')[0];
  if (/^draft:\s*true\s*$/m.test(frontmatter)) continue;
  const field = (name) => frontmatter.match(new RegExp(`^${name}:\\s*["']?([0-9-]+)`, 'm'))?.[1];
  const date = field('updatedDate') ?? field('publishDate');
  if (date) lastmod.set(`${site}/blog/${file.slice(0, -'.md'.length)}/`, new Date(date).toISOString());
}
const newestPost = [...lastmod.values()].sort().at(-1);
if (newestPost) lastmod.set(`${site}/blog/`, newestPost);

export default defineConfig({
  integrations: [
    tailwind(),
    sitemap({
      serialize(item) {
        const date = lastmod.get(item.url);
        return date ? { ...item, lastmod: date } : item;
      },
    }),
  ],
  site,
  trailingSlash: 'always',
  redirects: {
    '/ai/': '/',
    '/mcp/': '/',
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      wrap: true,
    },
  },
});
