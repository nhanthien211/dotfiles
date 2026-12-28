# PlantUML viewer

A small standalone Herdr pane mod for viewing `.puml` files as rendered
PlantUML diagrams, separate from the Chat mod (Chat can still render
` ```plantuml ` / ` ```puml ` fences inline; neither depends on the other's
code).

## Usage

- From the command palette: **Open PlantUML file** (runs `tab.new {mod:
  "plantuml", props:{pick:true}}`, opens a file picker).
- From a pane: `pane.split {direction:"right", mod:"plantuml", props:{file:"/abs/a.puml"}}`
  or `tab.new {name:"…", mod:"plantuml", props:{file:"/abs/a.puml"}}`.
- From Chat: clicking a `.puml` / `.plantuml` file link opens this viewer
  (splitting the tab, or updating the one viewer already in the tab through
  `shared("plantuml.open")` + `plantuml.open`).
- Toolbar: Source/Rendered toggle, **Export PNG** (native save dialog, chosen
  path, white background), Reload, Open… another file. The file is polled
  every 1.5 s so edits re-render automatically.

## Rendering

- Local only: `plantuml` on `PATH` or `java -jar <plantuml.jar>` from
  `data/chat/render/plantuml.jar`, `data/plantuml/plantuml.jar`,
  `/opt/homebrew/share/plantuml/plantuml.jar` or
  `/usr/local/share/plantuml/plantuml.jar` (never downloaded).
- Any `!theme` directive is stripped and a light prelude is injected:
  white background, `shadowing false`, `monochrome true`, sans-serif dark
  font — simple grey/black annotations and boxes, no colourful editor theme.
- SVG is converted to a 2× white-background PNG with `rsvg-convert -b
  #ffffff`, ImageMagick `magick` or `convert` when available; otherwise the
  SVG is shown. Cache lives under `data/plantuml/cache/<hash>.{puml,svg,png}`.
- The diagram sits on a white card in the viewer on the app background; the
  toolbar uses the app theme.
- `herdr-app check mods/plantuml` passes; errors show in a card with the
  PlantUML message and a Source toggle. `link.sh` links the mod folder.
