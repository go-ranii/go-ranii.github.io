# go-ranii.github.io

Junghwan Kim's dev blog, in Korean and English. Built with [Astro](https://astro.build) and deployed to GitHub Pages.

## Writing a post

Add a pair of Markdown files that share the same `translationKey`:

```
src/content/posts/ko/<slug>.md   # lang: ko
src/content/posts/en/<slug>.md   # lang: en
```

A post without a translation is fine; its page says so and links to nothing.

## Local

```bash
npm install
npm run dev
```

Pushing to `main` builds and deploys through `.github/workflows/deploy.yml`.
