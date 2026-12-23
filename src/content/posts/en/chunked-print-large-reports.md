---
title: "Don't print everything at once: splitting a bulk print into 100-item chunks"
description: "An admin's 'print all' got heavier the more data there was. Here is how I changed it to render and print 100 records at a time, in order."
date: 2026-12-23
lang: en
translationKey: chunked-print-large-reports
tags: ["React", "Printing", "Performance", "Admin"]
---

An admin console I work on lets managers print inspection results as one form per household. Printing a handful of selected forms was fine. But for sites with many inspections, "print all" meant rendering everything in one go, and the amount of work grew with the data.

## The problem

Printing followed a common pattern: render a print-only DOM in a hidden container, then hand just that container to the browser's print dialog (in React, libraries such as `react-to-print` do this).

The catch was that "print all" rendered **every** form at once. Each form is a table of categories, sub-items and answers, so it carries a lot of DOM nodes. Rendering all of them, and then having the browser lay the whole thing out again for print, made both memory use and wait time grow with the number of records.

## Root cause

Two things were behind it:

1. **The rendering unit was too large.** The print DOM grew without limit as the data grew.
2. **Filling answers into the form template was inefficient.** For every item in the template, the code searched the answer list from the start, so the work grew quickly with the number of records.

## The fix

### 1. Print in chunks of 100, one after another

I split the data into chunks of 100 and render and print only one chunk at a time.

```ts
function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}
```

The flow:

1. Fetch everything to print and split it into chunks.
2. If there are more than 100 records, first show "This will be printed as N separate PDFs", so the user knows what is about to happen.
3. Render only the current chunk into the print container, and open the print dialog once it is rendered.
4. After printing, clear the container and move to the next chunk. After the last one, reset all state.

```tsx
const [chunks, setChunks] = useState<Item[][]>([]);
const [index, setIndex] = useState(0);
const [ready, setReady] = useState(false);

// Print once the current chunk has rendered
useEffect(() => {
  if (ready) print();
}, [ready]);

function onAfterPrint() {
  setReady(false);
  if (index + 1 < chunks.length) setIndex(index + 1);
  else reset();
}
```

Each file also gets a sequence number (`report_1`, `report_2`, …) so the PDFs don't get mixed up when saved.

### 2. Never process the same chunk twice

If the effect ran again while a chunk was being prepared, the same chunk could render twice or two print dialogs could overlap. So I added a flag for "currently processing" and don't start the next step while processing or once a chunk is ready to print. If anything fails mid-way, all state is reset so the next print never starts from a half-finished state.

### 3. Look up answers with a Map

When building a form, the answers are first turned into an `item id → answer` Map, and the template is filled by lookups.

```ts
const responseById = new Map<number, string>();
for (const category of result.categories)
  for (const sub of category.subcategories)
    for (const item of sub.items) responseById.set(item.id, item.response);

const filled = form.categories.map((c) => ({
  ...c,
  subcategories: c.subcategories.map((s) => ({
    ...s,
    items: s.items.map((it) => ({ ...it, response: responseById.get(it.id) ?? "" })),
  })),
}));
```

Instead of rescanning the answers for every template item, the answers are scanned once and everything else is a lookup.

### 4. Block printing where it can't work

The same screen also opens inside the mobile app's web view, where the browser print dialog isn't usable. There, printing doesn't start at all; the user sees a note that forms can only be printed from a PC.

## What I learned

- **Design "all" buttons for your largest customer.** A few rows of dev data hide problems that show up all at once at scale.
- **When you split work, tell the user first.** Several print dialogs in a row look like a bug without an explanation, so the screen now says how many parts there will be before it starts.
- **For UI with several async steps, keep "which step are we in" explicit in state.** Without a clear processing flag and reset points, something as small as an effect re-running can make the same work run twice.
