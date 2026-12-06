# Issue tracker

Track specs and implementation work in [GitHub Issues](https://github.com/david-guerra/logic-sim-on-steroids/issues). The [product scope](../product-scope.md) records the durable direction. Use `gh` from the checkout so it resolves the repository from the Git remote.

- Create an issue with `gh issue create --title <title> --body-file <file>`.
- Read an issue with `gh issue view <number> --json number,title,body,labels,comments`.
- Find open work with `gh issue list --state open` and optional label filters.
- Add and remove labels with `gh issue edit`. Use the names in [Triage labels](triage-labels.md).
- Close resolved work with `gh issue close <number>`.

**PRs as a request surface: no.** Use issues as the triage queue.

## Planning with Wayfinder

Write the map in an issue labeled `wayfinder:map`. Link each ticket as a sub-issue, with `wayfinder:<type>` for its type. Use GitHub issue dependencies for blockers. When the repository or CLI can't create those links, record `Part of #<parent>` and `Blocked by: #<issue>` in the ticket body.

Choose the first open, unblocked, unassigned ticket in map order. Assign it before working. Record the outcome on the issue, close it, and add a link and a short decision note to the map.
