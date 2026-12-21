export const languages = { ko: '한국어', en: 'English' } as const;
export type Lang = keyof typeof languages;
export const langs = Object.keys(languages) as Lang[];

export const ui = {
  ko: {
    siteTitle: '김정환 개발 블로그',
    siteDescription: '프론트엔드 개발자 김정환이 서비스를 만들며 부딪힌 문제와 해결 과정을 기록합니다.',
    posts: '글',
    about: '소개',
    recent: '최근 글',
    readOther: 'Read in English',
    noTranslation: '이 글은 아직 영어판이 없습니다.',
    backToList: '← 글 목록',
    minRead: '분 분량',
    rss: 'RSS',
  },
  en: {
    siteTitle: 'Junghwan Kim · Dev Notes',
    siteDescription: 'Notes from a frontend engineer on the problems hit while building real products, and how they were solved.',
    posts: 'Posts',
    about: 'About',
    recent: 'Recent posts',
    readOther: '한국어로 읽기',
    noTranslation: 'This post is not available in Korean yet.',
    backToList: '← All posts',
    minRead: 'min read',
    rss: 'RSS',
  },
} as const;

export function t(lang: Lang) {
  return ui[lang];
}

export function formatDate(date: Date, lang: Lang) {
  return date.toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul',
  });
}

export function readingMinutes(body: string, lang: Lang) {
  // Korean reads by characters, English by words.
  const n = lang === 'ko' ? body.replace(/\s/g, '').length / 500 : body.split(/\s+/).length / 220;
  return Math.max(1, Math.round(n));
}
