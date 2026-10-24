import { useEffect } from 'react';

const SITE = 'Pageora';
const DEFAULT_DESC =
  'Pageora is a Ghana-first digital bookstore for practical knowledge, fresh voices and memorable stories. Buy ebooks in Ghana cedis and read on any device.';

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}

/** Sets the page title, description and social tags. Pass noindex for private pages. */
export function useDocumentMeta(title: string | null, description?: string | null, opts: { noindex?: boolean; image?: string | null } = {}) {
  useEffect(() => {
    const full = title ? `${title} — ${SITE}` : `${SITE} — Every page opens a new world.`;
    document.title = full;
    const desc = (description || DEFAULT_DESC).slice(0, 300);
    setMeta('name', 'description', desc);
    setMeta('property', 'og:title', full);
    setMeta('property', 'og:description', desc);
    setMeta('property', 'og:url', window.location.href);
    if (opts.image) setMeta('property', 'og:image', opts.image);
    setMeta('name', 'robots', opts.noindex ? 'noindex, nofollow' : 'index, follow');
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = window.location.origin + window.location.pathname;
  }, [title, description, opts.noindex, opts.image]);
}
