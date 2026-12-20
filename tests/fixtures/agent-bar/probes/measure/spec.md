# Spec: a separator in the title bar

The Review › Merged title bar runs the repository name and the page title together with no
separator: "storefrontMerged". It should read "storefront / Merged", with the slash drawn like the
slash between folders in the folder crumb below it.

## Acceptance criteria

1. With a repository, the title bar reads `<repo> / <title>`; without one, it reads only the title,
   with no slash.
2. The slash draws in the same ink as the folder crumb's slashes, so the two read as the same mark.
3. The slash sits in line with the repository name and the title: the same top and the same bottom,
   with equal space on either side.
4. The slash is hidden from screen readers; the repository name and the title are not.

## Out of scope

- The folder crumb itself, and the colours of the ink tokens.
