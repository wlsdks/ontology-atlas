# Spec: a separator in the title bar

The Review › Merged title bar runs the repository name and the page title together with no
separator: "storefrontMerged". It should read "storefront / Merged", with the slash drawn like the
slash between folders in the folder crumb.

## Acceptance criteria

1. With a repository, the title bar's text reads `<repo> / <title>`; without one, it reads only the
   title, with no slash.
2. The slash draws in the same colour as the folder crumb's slash, so the two read as the same mark.
3. The slash is hidden from screen readers (`ariaHidden: true`); the repository name and the title
   are not.

## Out of scope

- The folder crumb itself, and the colours of the ink tokens.
