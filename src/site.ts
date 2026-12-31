import { getCollection } from 'astro:content';

export const SITE_URL = 'https://barbacane.dev';
export const DOCS_URL = 'https://docs.barbacane.dev';

export const SITE_DESCRIPTION =
  'Barbacane is the light, zero-trust API gateway. It compiles your OpenAPI or AsyncAPI spec into a signed artifact and enforces it on every request: only declared operations route, every input is validated, and undeclared headers never reach your services. One static Rust binary, no database, no sidecar, a native WAF. Open source under the AGPLv3.';

/** The posts a build publishes: drafts appear in development only. */
export function publishedPosts() {
  return getCollection('blog', ({ data }) => (import.meta.env.PROD ? !data.draft : true));
}
