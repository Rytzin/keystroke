# keystroke

Records my own typing on Windows, then shows which words I type the most and which ones I struggle with.

**[Try the live demo](https://keystroke-dashboard.vercel.app)** (works on phones too)

![Insights tab of the keystroke dashboard, with the second most typed word at 45% of the first](assets/insights.png)

_Every screenshot here comes from the demo, which runs on made-up data. None of it is my real typing._

## Why I built it

One day while doomscrolling, I stumbled across a phenomenon called Zipf's Law, which states that a word's frequency is inversely proportional to its ranking. It basically says the second most used word is used half as much as the most used, with the 10th being used about a tenth as much.
I wondered if this fit my own typing... So I developed a program that allowed me to see if it did.

I believe what I've built has allowed me to observe this phenomenon and more.

## What it records

This is a keylogger, so it's worth being upfront about what that means. It records every key I press and release, when it happened and whether Shift, Ctrl, Alt or Win was held. It also records the name and window title of the program I was typing in. Nothing gets filtered out, so **passwords and private messages are recorded as well**.

Everything is saved in the `sessions/` folder on my own computer, and none of it is encrypted. Along with the recordings, that folder holds a cache of the words I've typed and the locations of the programs I use. None of it gets uploaded, the dashboard can only be opened from the same computer, and it makes no outside requests at all. Even its fonts are included in this repo.

To stop recording, press `Ctrl+C` or run `npm run stop`. To delete everything it has recorded, stop it first and then delete the `sessions/` folder.

> [!WARNING]
> Only run this on your own computer, and keep `sessions/` out of anything that syncs or gets shared. Anyone who can open that folder can read everything you typed.

## Platform support

|                          | Windows | macOS / Linux |
| ------------------------ | ------- | ------------- |
| Capture                  | Yes     | No            |
| Dashboard and CLI viewer | Yes     | Yes           |
| Tests and typecheck      | Yes     | Yes           |

Capture is Windows-only because working out which program I'm typing in relies on Windows' own functions. The key presses might still come through on a Mac, but every one of them would be listed under "Unknown". If you're not on Windows, the [live demo](https://keystroke-dashboard.vercel.app) is the easiest way to see it with data in it.

## Getting started

You'll need [Node.js](https://nodejs.org) 22 or newer. On Windows, clone it to a normal local folder instead of a WSL one, otherwise capture won't run.

### Install

```sh
git clone https://github.com/Rytzin/keystroke.git
cd keystroke
npm install
```

Newer versions of npm don't run a package's install script until you approve it. Capture needs two packages that rely on theirs, so if npm warns you about install scripts, run this as well:

```sh
npm approve-scripts koffi uiohook-napi esbuild
npm install
```

This adds an `allowScripts` section to your `package.json`, which is expected.

On Windows, `scripts\setup-and-run-windows.ps1` does the installing and approving for you. It starts recording as soon as it's done.

### Capture (Windows)

```sh
npm start
```

Then just use your computer like normal, and press `Ctrl+C` when you want to stop. Each run makes one new file in `sessions/`, named after the time it started (in UTC).

### View

```sh
npm run dashboard   # http://localhost:5347
npm run viewer      # summary in the terminal
```

On Windows you can also double-click `View Dashboard.bat`. To see every event in a single recording, run `npm run viewer -- sessions/<file>.klog`.

### Run at login (optional, Windows)

```powershell
scripts\install-startup.ps1     # start capture at login
scripts\stop-capture.ps1        # stop it now
scripts\uninstall-startup.ps1   # remove it from login
```

This starts recording every time you log in, with no window open to remind you that it's running. Any messages or errors go to `keystroke.log`, and starting it a second time tells you it's already going. Uninstalling only stops it from starting next time, so run `stop-capture.ps1` too if it's already going.

If Windows refuses to run the scripts, put `powershell -ExecutionPolicy Bypass -File` in front of them.

## The dashboard

The wheel at the bottom switches between the five tabs. **Insights** is the one at the top of this page, and it's where I went looking for Zipf's Law. It ranks my most typed words, and hovering over one shows how often I typed it compared to the top word. It can also rank single keys, hide common words like "the", or only look at certain dates.

### Graph

![Graph tab, words clustered around the words they are typed beside](assets/graph.png)

This shows which words I tend to type next to each other. The big circles are my 12 most typed words, and I call these hubs. Every other word sits around the one hub it's typed beside the most, and the closer it is, the more often that happens. Bigger circles mean the word was typed more.

A word can only belong to one hub. I lose some connections this way, but when I showed all of them it was just a hairball.

### Struggle

![Struggle tab, words ranked by struggle index](assets/struggle.png)

This ranks the words that give me the most trouble. The struggle index goes from 0 to 100, with half of it coming from how long I pause between letters and the other half from how often I hit backspace. Both are compared to my worst word for that half, so a word only scores 100 if it's the worst at both.

A word has to be typed at least 10 times to show up, otherwise one bad typo would put it at the top. Holding a letter down doesn't count either, since that's usually me walking around in a game.

### Programs

![Programs tab, key presses and top words per program](assets/programs.png)

This shows how much I type in each program and what I type there the most. It can be sorted by the most used or the most recently used.

### Sessions

![Sessions tab, a capture file expanded into its window log](assets/sessions.png)

This one shows the recordings themselves. Each row is one file, with a strip showing when I was typing and when I wasn't. Opening a row lists the windows I went through and how many keys I pressed in each.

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

- [`src/`](src) listens to the keyboard, checks which window is focused every 3 seconds, and writes both to a `.klog` file.
- [`viewer/`](viewer) reads those files back and turns the key presses into words, struggle scores and the word graph.
- [`web/`](web) takes those results and draws the dashboard.

These only depend on each other in one direction. `src/` never imports from `viewer/` or `web/`, and `viewer/` never imports from `web/`. So I can change how the dashboard looks without any chance of breaking the part that records.

## The `.klog` format

I could've saved everything as JSON, but writing out the same field names for every single key press adds up fast. So I made my own binary format, where a key press or release usually takes 4 or 5 bytes. The six months of demo data has 2.7 million key presses and comes to about 43 MB.

Each file starts with a 12-byte header:

| Bytes | What it holds                                      |
| ----- | -------------------------------------------------- |
| 3     | The letters `KLG`, to show what kind of file it is |
| 1     | Format version, currently 2                        |
| 8     | Start time, in milliseconds since 1970             |

After that, it's one record for every key press or release:

| Bytes  | What it holds                                                     |
| ------ | ----------------------------------------------------------------- |
| 1      | Flags for press or release, auto-repeat, Shift, Ctrl, Alt and Win |
| 2      | Which key it was                                                  |
| 1 to 5 | Milliseconds since the last record                                |

The time is a varint, which means small numbers take up fewer bytes. Most keys come right after the last one, so it's usually a single byte. There's also a second kind of record for when the window changes, which holds the program's name and the window title.

Version 2 is what added the window records, and version 1 files can still be read. If a file is from a version newer than the code knows about, it gets skipped instead of guessed at. And if a crash cuts a file short, everything before the cut is still read.

Source: [`src/binaryFormat.ts`](src/binaryFormat.ts), [`src/varint.ts`](src/varint.ts)

## Design decisions

### Store raw events, analyse later

The recordings only hold key events and window changes. Words and struggle scores are all worked out when I open the dashboard. This means that when I change how something is calculated, it applies to everything I've ever typed and not just what I type from then on. The cost is that the files have to keep everything, passwords included.

### Keep the capture path minimal

When a key is pressed, the program only adds it to a list in memory. That list is saved every 50 events or every second, whichever comes first, so a crash loses about a second of typing at most. Checking the focused window happens separately so it doesn't get in the way of a key press. The cost is that it can be up to 3 seconds late to notice I've switched programs.

### Cache per session file

Reading months of recordings every time would be slow, so the results for each file are saved and only worked out again if that file changes. An old recording never changes, so it's only read once. The cost is a second file with my words in it, and a version number I have to bump whenever the saved results change shape.

### No build step to run

The TypeScript runs directly through `tsx`, so there's nothing to compile first and what's in the repo is what runs. The dashboard's browser code is TypeScript too. The server bundles it with esbuild when it starts and puts it straight into the page, which has no framework. This way the browser and the server share the same chart maths and types. The cost is one more dependency.

## Testing

```sh
npm test             # unit tests
npm run test:e2e     # the dashboard in a real browser (needs Chrome)
npm run typecheck
npm run lint
```

The unit tests use Node's built-in test runner. They cover the file format, how words are put together, the struggle scores, the cache, the graph layout and the page itself, and they run on any operating system. The browser tests use Playwright to click through each tab, on a made-up recording. GitHub Actions is set up to run all of it on Linux, and everything but the browser tests on Windows as well.

The keyboard hook and the code that starts everything up aren't covered, because they need a real keyboard on a real Windows machine. I check those by hand.

## Limitations

- **Words that end with Enter don't count.** This leaves out the last word of a chat message, but it also keeps passwords typed at a login prompt off the dashboard. They're still in the recording itself.
- **Only the letters A to Z and apostrophes make up a word.** Anything with a digit or an accent in it gets left out.
- **It assumes a QWERTY keyboard.** Keys are recorded by their position, so words will come out wrong on something like AZERTY or Dvorak.
- **Typing can be credited to the wrong program** for up to 3 seconds after switching windows.
- **You can't pause it or leave out certain programs.** It's either recording everything or it's off.
- **The date filter only works on Insights,** and it goes by the day a recording started.
- **The struggle index can't tell why I deleted something.** If I erase a whole word, its pauses and backspaces aren't counted against the next word, even if I was retyping the same one.

## What's next

- Restart capture by itself if it crashes
- Notice when Windows silently drops the keyboard hook, and put it back
- Package it as a single `.exe` so Node isn't needed

## License

There's no license on this yet, so all rights are reserved for now. The program icons belong to their owners and are listed in [`viewer/icons/SOURCES.md`](viewer/icons/SOURCES.md). The fonts, Fira Sans and Fira Code, are under the SIL Open Font License, with a copy of each license in [`web/fonts/`](web/fonts).
