import type { APIRoute } from 'astro';
import { DOCS_URL, SITE_DESCRIPTION, SITE_URL, publishedPosts } from '../site';

// The site for AI agents, in the llms.txt format (https://llmstxt.org).
// The licensing lines must match pricing.astro.
export const GET: APIRoute = async () => {
  const posts = (await publishedPosts()).sort(
    (a, b) => b.data.publishDate.valueOf() - a.data.publishDate.valueOf(),
  );
  const day = (date: Date) => date.toISOString().slice(0, 10);

  const lines = [
    '# Barbacane',
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    'Licensing, in short:',
    '',
    '- Open source under the AGPLv3, with every feature. The software is the same under every license.',
    '- A commercial license, with no copyleft obligation, is free for startups (ARR up to €1M and up to 10 employees), non-profits, academic and open-source projects, and paid for other organisations.',
    "- The plugin SDK, its macros and the SigV4 signer are under the MIT License or the Apache License 2.0, and a WebAssembly plugin that uses only Barbacane's plugin interface is not subject to the AGPLv3, so a plugin may stay private. The official plugins are under the AGPLv3.",
    '- Consulting, support with SLAs and training are available under any license.',
    '',
    '## Documentation',
    '',
    `- [Documentation for agents](${DOCS_URL}/llms.txt): every documentation page in Markdown, and the JSON Schema of each plugin's configuration`,
    `- [Getting started](${DOCS_URL}/guide/getting-started.md): from an empty directory to a running gateway`,
    `- [Installation](${DOCS_URL}/guide/installation.md): release binaries, container images, crates.io or the source`,
    '- [Source code](https://github.com/barbacane-dev/barbacane): the gateway, the CLI, the control plane and the official plugins',
    '- [License terms](https://github.com/barbacane-dev/barbacane/blob/main/LICENSING.md): the full licensing terms',
    '',
    '## Pages',
    '',
    `- [Platform teams](${SITE_URL}/platform/): how the spec becomes the gateway's configuration, and what a platform team gets from it`,
    `- [Security model](${SITE_URL}/security/): what the gateway checks for requests, artifacts, plugins, egress, secrets, the control plane and the supply chain`,
    `- [Licensing and pricing](${SITE_URL}/pricing/): the licenses, who the free commercial license covers, and professional services`,
    `- [Founding customers](${SITE_URL}/founding/): the first ten organisations to license Barbacane commercially receive a perpetual licence for every 1.x release, in return for a public reference and regular feedback, until 31 March 2027`,
    '',
    '## Blog',
    '',
    "Barbacane 1.0 removed 0.12's AI gateway, MCP server and web UI; a post that describes them says so at its top.",
    '',
    ...posts.map(
      (post) =>
        `- [${post.data.title}](${SITE_URL}/blog/${post.id}.md): ${post.data.description} (${day(post.data.publishDate)})`,
    ),
    '',
    '## Optional',
    '',
    '- [Playground](https://github.com/barbacane-dev/playground): a demo environment with the gateway, the control plane and an observability stack',
    `- [Trademarks](${SITE_URL}/trademarks/): how to use the Barbacane name and logo`,
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
