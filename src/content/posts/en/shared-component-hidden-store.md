---
title: "Fix one screen, break the other: a hidden store dependency in a shared pagination component"
description: "Every time I fixed a table's pagination for one screen, another screen broke. The cause: the 'shared' component read from a specific global store instead of its props."
date: 2026-12-25
lang: en
translationKey: shared-component-hidden-store
tags: ["React", "MUI DataGrid", "State management", "Admin"]
---

An admin console I work on has two screens that both need a "who should receive this?" picker: one for sending notices, one for creating surveys. Each picker is a modal with a server-paginated table of buildings. The survey screen came later, and it reused some parts of the notice screen's modal as-is.

This is the story of how one of those parts, a pagination component, made me fix the same bug three times.

## The problem

During a rework of the survey screen, the modal's data moved into a survey-specific store. After that, the pagination under the table no longer matched the rows in it. It looked like a simple wrong reference, so I changed the pagination to read from the survey store. The survey screen was fine again.

About three months later, a pagination bug came in from the notice screen's modal. It turned out to be caused by my earlier fix. I pointed the component back at the notice store, and four days later the survey screen reported the same problem again.

A classic seesaw: fixing one side broke the other.

## The cause

The pagination was a custom component passed to MUI DataGrid via `slots.pagination`. Since the grid renders it, the parent can't just hand it whatever props it likes, so the component pulled the total page count **directly from a specific global store**. Simplified:

```tsx
// Looks shared, but is tied to one screen's store
function TablePagination({ page, onPageChange }) {
  const { paging } = useSelector((s: RootState) => s.noticeTargets);
  return (
    <Pagination
      count={paging.totalPages}
      page={page + 1}
      onChange={(e, p) => onPageChange(e, p - 1)}
    />
  );
}
```

Its name, location and props all said "generic table pagination." The only hint of what it actually depended on was a single import line. Once the survey modal moved its data to its own store, the table showed rows from the survey store while the page count came from the notice store: either its initial value or whatever the notice screen had last loaded.

Both of my fixes only looked at the screen that had just been reported. I never checked who else imported the file, so each fix quietly broke the other screen. And because nothing threw, the numbers were simply off, it didn't stand out right away.

## The fix

The final change was about stopping the seesaw. I created a separate pagination component in the survey screen's folder that reads the survey store, and pointed the survey modal at it. The notice screen's component went back to reading the notice store. Each screen's pagination now looks only at its own state.

That leaves two nearly identical files. Here I judged that two components with obvious dependencies beat one component pretending to be shared.

If I were building it today, I'd make it read no store at all. The grid already knows `rowCount` and the page size, so the page count can come from grid state:

```tsx
import {
  useGridApiContext,
  useGridSelector,
  gridPageCountSelector,
} from "@mui/x-data-grid";

function TablePagination({ page, onPageChange }) {
  const apiRef = useGridApiContext();
  const pageCount = useGridSelector(apiRef, gridPageCountSelector);
  return (
    <Pagination
      count={pageCount}
      page={page + 1}
      onChange={(e, p) => onPageChange(e, p - 1)}
    />
  );
}
```

If you need something the grid doesn't track, the parent can pass it through `slotProps.pagination`. Either way, the component no longer needs to know which screen it lives in.

## What I learned

- **A shared component that reads a global store directly isn't really shared.** It looks reusable but is bound to one screen's state, and that dependency doesn't show up in its props, so whoever reuses it is unlikely to notice.
- **Before fixing a file, find out who uses it.** One search for its imports would have prevented the second fix. When the same bug keeps hopping between screens, suspect the structure, not the bug.
- **Copying isn't always wrong.** When two screens with different dependencies are forced to share one component, a little duplication with clear boundaries can be safer. When you do make something truly shared, cut it off from outside state and feed it through props or grid state.
