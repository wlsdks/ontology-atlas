# scripts/vite

Vite plugins of the app build. `atlas-index-html.ts` writes the boot script and the boot frame, the
bare canvas the app paints before its script runs, into `index.html` (the document may hold no
`<style>`). `atlas-app-folder.ts` removes the website-only files, and the repository-only ones, from the
folder the installed app loads. `atlas-markdown-body.ts` serves `*.md?body`, a file's Markdown without its
frontmatter, for the website's guide chapters.
