import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { langs, t, type Lang } from '../../i18n/ui';
import { getPosts, urlOf } from '../../i18n/posts';

export function getStaticPaths() {
  return langs.map((lang) => ({ params: { lang } }));
}

export async function GET(context: APIContext) {
  const lang = context.params.lang as Lang;
  const posts = await getPosts(lang);
  return rss({
    title: t(lang).siteTitle,
    description: t(lang).siteDescription,
    site: context.site!,
    items: posts.map((p) => ({ title: p.data.title, description: p.data.description, pubDate: p.data.date, link: urlOf(p) })),
    customData: `<language>${lang === 'ko' ? 'ko-kr' : 'en-us'}</language>`,
  });
}
