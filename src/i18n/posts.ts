import { getCollection, type CollectionEntry } from 'astro:content';
import type { Lang } from './ui';

export type Post = CollectionEntry<'posts'>;

export const slugOf = (p: Post) => p.id.split('/').pop()!;
export const urlOf = (p: Post) => `/${p.data.lang}/posts/${slugOf(p)}/`;

export async function getPosts(lang: Lang) {
  const all = await getCollection('posts', (p) => p.data.lang === lang && !p.data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

export async function getTranslation(post: Post, lang: Lang) {
  const all = await getCollection('posts', (p) => !p.data.draft);
  return all.find((p) => p.data.lang === lang && p.data.translationKey === post.data.translationKey);
}
