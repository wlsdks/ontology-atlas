---
id: 5bb7acfd-e25f-418c-9ea2-592d91f672e9
date: 2026-12-30
---
## 2026-12-30 — A project in Work shows the icon it ships

**Why**: With several projects open, Work's list told them apart by the first letter of their names, on one grey square each. Two projects that begin alike looked the same, and the letter had to be read. The project's own icon is what its people already know it by.
**Prior**: Widens `d1ed501c`, under which any further command that gives the page a file's content needs a record. Stands on the project ground in Work's list (change `91ebd81a`).
**Decision**: One read, `project_picture`, answers with the icon a granted project ships. It looks at eight fixed names in ten fixed folders, in order, and lists no folder: at most 80 names asked of the file system. It opens a regular file of at most 1 MiB that no link leads to and that lies on this disk, and answers only for bytes that are an SVG, a PNG or an ICO. The page draws it once at 56 pixels as an image, where an SVG runs no script and loads nothing, keeps that small picture while it runs and stores nothing. A black figure without a ground gets a light one. A project without an icon keeps its letter.
**Dissent**: Listing the project's tracked files would also find the icons of iOS and Android apps and of packages in a monorepo. It costs a Git process a project and may show the icon of the wrong part, so those keep the letter until people ask. A person cannot choose a picture themselves yet.
**Falsifier**: Of the first ten projects people open that have an icon of their own, more than three still show the letter; or a project shows a picture its people do not take for its own, such as a framework's default.
**Owner**: Stark
