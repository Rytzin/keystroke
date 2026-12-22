# keystroke

`[WRITE: one-line description, under 120 characters]`

![Insights tab of the keystroke dashboard](assets/insights.png)

`[WRITE: caption, say the data shown is synthetic]`

## Why I built it

`[WRITE: motivation, what I wanted to find out about my typing]`

`[WRITE: project status in one line]`

## What it records

`[WRITE: what is captured, including passwords and window titles]`

`[WRITE: where it is stored, that it is unencrypted, what leaves the machine]`

`[WRITE: how to stop capture and delete the data]`

## Platform support

| | Windows | macOS / Linux |
|---|---|---|
| Capture | Yes | No |
| Dashboard and CLI viewer | Yes | Yes |
| Tests and typecheck | Yes | Yes |

`[WRITE: why capture is Windows-only]`

## Getting started

`[WRITE: prerequisites, Node version]`

### Install

```sh
git clone https://github.com/Rytzin/keystroke.git
cd keystroke
npm install
```

`[WRITE: note on approving native install scripts with npm 11+]`

```sh
npm approve-scripts koffi uiohook-napi esbuild
npm install
```

### Capture (Windows)

```sh
npm start
```

`[WRITE: how to stop it, where the session file goes]`

### View

```sh
npm run dashboard   # http://localhost:5347
npm run viewer      # summary in the terminal
```

### Run at login (optional, Windows)

```powershell
scripts\install-startup.ps1     # start capture at login
scripts\stop-capture.ps1        # stop it now
scripts\uninstall-startup.ps1   # remove it from login
```

`[WRITE: what running in the background means, where the log goes]`

## The dashboard

### Graph

![Graph tab, words clustered around the words they are typed beside](assets/graph.png)

`[WRITE: how to read the graph, what hubs are]`

### Struggle

![Struggle tab, words ranked by struggle index](assets/struggle.png)

`[WRITE: how the struggle index is worked out]`

### Programs

![Programs tab, key presses and top words per program](assets/programs.png)

`[WRITE: what this tab shows]`

### Sessions

![Sessions tab, a capture file expanded into its window log](assets/sessions.png)

`[WRITE: what this tab shows]`

## How it works

```mermaid
flowchart LR
    KB([Keyboard]) --> SRC["src/<br/>capture"]
    WIN([Focused window]) --> SRC
    SRC --> KLOG[("sessions/*.klog")]
    KLOG --> VIEWER["viewer/<br/>decode + analyse"]
    VIEWER <--> CACHE[("per-file cache")]
    VIEWER --> CLI["CLI summary"]
    VIEWER --> WEB["web/<br/>dashboard"]
```

`[WRITE: walkthrough of the data flow]`

`[WRITE: layering rule, which folders never import from which]`

## The `.klog` format

`[WRITE: why I designed my own format]`

`[WRITE: header and record layout, size per keystroke]`

`[WRITE: versioning, and what happens to a file cut short by a crash]`

Source: [`src/binaryFormat.ts`](src/binaryFormat.ts), [`src/varint.ts`](src/varint.ts)

## Design decisions

### Store raw events, analyse later

`[WRITE: decision, reason, cost]`

### Keep the capture path minimal

`[WRITE: decision, reason, cost]`

### Cache per session file

`[WRITE: decision, reason, cost]`

### No build step

`[WRITE: decision, reason, cost]`

## Testing

```sh
npm test
npm run typecheck
```

`[WRITE: what is covered, what is checked by hand and why]`

## Limitations

- `[WRITE: keyboard layout and which characters count as words]`
- `[WRITE: window tracking delay]`
- `[WRITE: no pause, exclusions or redaction]`
- `[WRITE: known bugs]`

## What's next

- `[WRITE: planned item]`
- `[WRITE: planned item]`

## License

`[WRITE: license name, link to LICENSE file]`
