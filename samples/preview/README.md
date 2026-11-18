# Preview samples

Open these files from the **Files** window in Fidget IDE to check every preview.
Each section says what you should see.

## Pictures

![Logo](images/logo.svg)

- [images/gradient.png](images/gradient.png): 320 × 200, zoom with + and −.
- [images/transparent.png](images/transparent.png): checkerboard shows through.
- `photo.jpg`, `gradient.webp`: other formats; `icon.gif` is animated.

## 3D models

The same stepped pyramid, 40 × 40 × 30 mm, in every format: `models/pyramid.stl`, `.obj`, `.3mf` (orange), `.glb` (green), `.ply`. All of them should stand on the grid the same way. `models/box.scad` renders with OpenSCAD, `models/broken.scad` fails on purpose.

## Office files

- `office/report.docx`: a page with a title, headings, a list, a table and a picture.
- `office/budget.xlsx`: two sheets, Sales and People, switch at the top.
- `office/deck.pptx`: three slides with text, a shape, a picture and a chart.

## Links

- A relative link opens in the view: [documents/notes.md](documents/notes.md).
- A web link opens in the browser: [openscad.org](https://openscad.org).
- A picture from the web is not loaded, only its text stays: ![remote picture](https://example.com/x.png)
- Raw HTML stays text: <b>not bold</b>.

## Diagrams

```mermaid
flowchart LR
  Agent[Agent edits file] --> Watch{Fidget sees change}
  Watch -->|Markdown| Page[Page rerenders]
  Watch -->|SCAD| Model[OpenSCAD renders]
```

```mermaid
sequenceDiagram
  participant You
  participant Fidget
  participant OpenSCAD
  You->>Fidget: open models/box.scad
  Fidget->>OpenSCAD: render to STL
  OpenSCAD-->>Fidget: model
```

## Code

```ts
export function greet(name: string): string {
  return `Hello, ${name}`;
}
```

## Table

| Format | Preview |
| ------ | ------- |
| CSV    | table   |
| JSON   | indented |
| STL    | 3D      |
