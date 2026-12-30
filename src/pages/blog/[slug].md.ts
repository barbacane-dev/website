import type { APIRoute, GetStaticPaths } from 'astro';
import type { CollectionEntry } from 'astro:content';
import { SITE_URL, publishedPosts } from '../../site';

// Each post in Markdown, at /blog/<slug>.md, for AI agents.
export const getStaticPaths = (async () => {
  const posts = await publishedPosts();
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => {
  const { post } = props as { post: CollectionEntry<'blog'> };
  const { title, description, author, publishDate, updatedDate } = post.data;
  const day = (date: Date) => date.toISOString().slice(0, 10);
  const dates = updatedDate ? `${day(publishDate)}, updated ${day(updatedDate)}` : day(publishDate);
  // Links to the site's own pages are made absolute, so they work outside it.
  const body = (post.body ?? '').replace(/\]\(\//g, `](${SITE_URL}/`).trim();

  const text = [
    `# ${title}`,
    '',
    `> ${description}`,
    '',
    `${author}, ${dates}. ${SITE_URL}/blog/${post.id}/`,
    '',
    body,
    '',
  ].join('\n');

  return new Response(text, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
