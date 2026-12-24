# PPT Archive (PPT 아카이브)

> **First version.** Under the [MIT licence](LICENSE) anyone may use, change and share it. Decks made with this tool need no credit and no copyright notice.

Pick one of 93 designs, make a slide deck with the charts and infographics that fit what it says, and save it as a **PowerPoint file whose words, numbers and boxes stay editable**. It also turns PowerPoint files into HTML.

![The first slides of twelve sample decks](docs/cover.webp)

Download this repository and open `docs/gallery.html` in a browser to see all of them: 93 decks, 704 slides. 57 are familiar kinds of presentation, such as reports and pitch decks; 36 borrow the look of web pages, such as a magazine feature, a service status page or a public notice. Every company, person and number in the samples is made up.

The samples, the guide and the messages of the commands are in Korean. The conversion itself works for any language that PowerPoint and Chrome can show, but only Korean and Latin letters were tested.

[한국어](README.md)

## Four uses

**Attach and make.** Drop Word, PowerPoint, Excel, PDF or HTML files on a screen. It shows **five sample designs** that suit them first; you can also open all 93 and see any of them with your own material. Pick one, and the deck is written in that design and saved as PowerPoint. The writing is done by the LLM you connect. [How to](#attach-and-make) is below.

**Ask your AI.** Tell your AI (Claude Code, Codex and the like) the topic. It reads [SKILL.md](SKILL.md), picks a design, writes the deck, checks it and saves it as PowerPoint. It is the AI you already use.

**Convert.** HTML decks become `.pptx`, and `.pptx` becomes HTML. Slides are not baked into pictures. Words stay words, tables stay tables, and charts carry their Excel sheet.

**Check.** Finds words that leave the slide, burst out of their box, overlap or lie hidden under something, or are too small or too faint, slide by slide. It leaves a picture of every slide and one sheet with all of them.

## Attach and make

You need [bun](https://bun.sh) 1.2 or later and Chrome.

```bash
git clone https://github.com/bourbaki-lab/ppt-archive
cd ppt-archive && bun install
bun src/cli.ts app
```

The screen opens in your browser. On a Mac, `bun app/build.ts --install` makes an app of it. That needs Apple silicon, macOS 13.3 or later and Apple's developer tools (`xcode-select --install`); on an Intel Mac, use the browser. The screen is in Korean.

1. **Attach.** Several files at once are fine. Say who will listen and why, and the deck follows that. A file that is a presentation already, such as a company profile or an old PowerPoint, **stays the same presentation**: its order, words, photographs, logos and company colour are kept, and only the design is new. Choose "새 발표로 짜기" to have a new talk made from its contents instead.
2. **Pick.** It plans the talk and shows five samples. After a while the cover and one slide of each are written from your own material. You need not wait. "다른 샘플 보러 가기" opens all 93: click a picture to page through that sample, and press "내 자료로 바꾸기" to have just that one written from your material. A model running on your own computer is slow, so with one the first five are written only when you press the button too.
3. **Take it.** Each slide is written, photographed and mended, where words burst out or a number is not in your material. You get PPTX and HTML, and a list of what could not be mended.

### Connecting an LLM

Pick one at the top right of the screen. **Codex or an API key is recommended.** Before using a Claude subscription, read the warning below the table.

| Link | What it uses |
|---|---|
| ChatGPT | your ChatGPT plan, after signing in with the browser |
| Codex | the `codex` program installed and signed in on this computer |
| Claude Code | the `claude` program installed and signed in on this computer |
| Anthropic, OpenAI, Gemini | an API key, billed by use |
| Another address | a server that answers in the OpenAI way, such as Ollama or LM Studio |

Google AI Pro and Ultra subscriptions cannot be connected: Google [does not allow](https://antigravity.google/terms) other apps to use them and may suspend the account. Use an API key for Gemini. The ChatGPT link is the way OpenAI keeps open for [open-source and locally run apps](https://developers.openai.com/siwc/token-sharing-open-source).

> [!WARNING]
> **Using a Claude subscription (OAuth sign-in) is not recommended.** In its [legal notes](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) Anthropic says that it does not permit other developers' apps to offer a Claude sign-in, or to send requests on a user's Free, Pro, Max or Ultra plan. Such apps are to use API keys, and Anthropic may enforce this without notice.
>
> The Claude Code link here runs the `claude` program that you installed and signed in to yourself, as it is. It neither stores your sign-in nor sends it anywhere. That does not mean Anthropic has approved it. Your account may be restricted, and whether to use it is your own decision and responsibility. Read the [legal notes](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) and the [Consumer Terms](https://www.anthropic.com/legal/consumer-terms) first.
>
> **Use Codex, or an API key from Anthropic, OpenAI or Gemini.** If you want Claude models, an [Anthropic API key](https://platform.claude.com/settings/keys) is the clear way.


### What it reads and what it does not

Words, tables, the numbers in charts, speaker notes and pictures are read. Scanned PDFs are read by an LLM that can see. `.doc`, `.xls`, `.ppt` and Hangul files are not read; save them in a new format or as PDF.

To keep an original, an LLM that can see looks at every page and reads the names that stand there only as logos, and which words belong to which photograph. This happens with a single file of up to 60 pages that is a PPTX, or a PDF with fewer than 600 letters to a page. Anything else becomes a new talk. A model without eyes keeps the order, words and photographs, but not the logos and the colour. Up to 150 pictures are taken. If words or photographs of the original are missing from a finished slide, you are told which.

## A picture that fits

![Twelve infographics in the sample decks](docs/diagrams.webp)

Seventeen kinds of infographic (flowchart, timeline, org chart, Sankey and so on) draw themselves from **what is in them and what leads to what**. Nobody writes a coordinate. They take the colours and shapes of the chosen design. In PowerPoint each is a group of shapes and connectors: move a box and its lines follow.

```html
<figure style="width:1136px;height:420px" aria-label="Three steps from application to payment"
  data-diagram='{"type":"steps","items":["Apply",{"name":"Review","on":true},"Pay"]}'></figure>
```

The AI picks a form by **what the title says**, from a table in [SKILL.md](SKILL.md): "four in ten" becomes a row of people, "these causes added up" a fishbone, and a single number just stands there large, with no picture at all. How to write them is in [guide/diagrams.md](guide/diagrams.md) and [guide/charts.md](guide/charts.md).

## Install

You need [Bun](https://bun.sh) 1.2 or later and Chrome (Edge and Chromium work too).

```bash
git clone https://github.com/bourbaki-lab/ppt-archive ~/.claude/skills/hanjang
```

```bash
cd ~/.claude/skills/hanjang && bun install
```

For Codex, put it in `~/.codex/skills/hanjang`. For any other AI, tell it to read `SKILL.md` in this folder. If Chrome is somewhere unusual, put the path of its program in `HANJANG_CHROME`.

## Ask your AI

- "Make an 8-slide PowerPoint for the library board about three months of evening opening. The numbers are in this note."
- "Show me on one slide where refunds get stuck, from request to payment. I want to edit it in PowerPoint."
- "Change this deck to our colour #0b5fff and save it as PowerPoint."
- "Turn this pptx into HTML and tell me which slides have small type."

## Commands

`hanjang` below is short for `bun src/cli.ts`. Run `bun link` once in this folder to get the real command.

| Command | What it does |
|---|---|
| `hanjang app` | Opens the upload screen |
| `hanjang list` | Lists the 93 designs. `list charts`: 76 charts, infographics and drawings, `list stories`: orders of telling, `list palettes`: colour sets |
| `hanjang show swiss` | One of them in detail, with what to keep and what to avoid |
| `hanjang start swiss talk.html` | Starts a new deck from a sample. Add `--colors "#0b5fff"` to change its colour too |
| `hanjang put talk.html slides.html` | Puts slides you wrote into a deck. The sample's slides go, its colours, fonts and paging stay |
| `hanjang check talk.html` | Measures the words and photographs every slide. Charts and infographics are drawn here too |
| `hanjang pptx talk.html` | Saves it as PowerPoint |
| `hanjang html talk.pptx` | Turns it into HTML |
| `hanjang recolor talk.html carbon` | Changes only the colours, keeping words readable |

An HTML deck is one file. Open it in a browser and use the arrow keys. Printing gives one page per slide.

## What becomes what

| HTML | PowerPoint |
|---|---|
| Words | Text boxes. The first heading of a slide goes into the title placeholder. On a slide that shows none, its `aria-label` becomes a hidden title |
| Boxes, SVG shapes and lines | Shapes and lines |
| `data-chart` | A chart. Change a number under Edit Data and the bar moves |
| `data-diagram` | A group of shapes and connectors. Words can be edited and boxes moved, and the lines tied to them follow |
| `<table>` | A table |
| `<aside class="notes">` | Speaker notes |
| A picture's description (`aria-label`) or its mark as decoration (`aria-hidden`) | Alt text, or "decorative". Screen readers use both |
| The deck's colours | Theme colours. Change them on the Design tab and the lighter and darker shades follow. Decks full of drawings keep the colours of the drawings |
| Blur, blend modes, masks | A photograph. Words on top of it stay words. You are told how many |
| Motion | The still picture after everything has moved |

Fonts are replaced by ones that Office has on both Windows and Mac (Malgun Gothic, Batang and so on), and letter widths are fitted so that lines do not run over. Fonts with no near relative there, such as handwriting, keep their names and look different on a computer that lacks them. `--fonts keep` keeps all the font names of the machine the deck was made on.

From PowerPoint to HTML, themes, layouts, shapes, tables and bar, line, pie, area and scatter charts are carried over. Infographics made with this tool come back as shapes and lines. To redraw one from its content, keep the HTML deck it was made in. Charts that could not be drawn faithfully (radar, bubble, stock, logarithmic axes) become a table of their numbers. Of a video only its first frame is kept. Motion, slide transitions and review comments are left out. Whatever was left out is named and counted.

## What was tested and what was not

- **Compared by photograph.** All 93 samples were saved as PowerPoint and turned back into HTML: 95.3 to 99.9% alike on average per deck, and every returned HTML passes the check.
- **Tried in PowerPoint 16 for Mac.** All 704 sample slides open without a repair prompt. They were photographed in PowerPoint and compared with the browser's pictures by program, and the 99 least alike were looked at side by side. Each of the 17 infographics was looked at in full size. Letters differ a little because the fonts do: the heaviest Korean gets thinner, and the dots of LED lettering are lost. Changing a chart number moves the bar, changing the theme colours changes their shades too, and a file that PowerPoint saved again reads back the same.
- **Tried in company colours.** Blue, brown, yellow and green were each put on all 93 designs. No words became too faint to read. 61 to 71 designs took the colour exactly as given, and the rest took a darker or lighter shade of it so that no words were lost. A few designs of only black and white have no place for one. The command says which of these happened.
- **Tried with an AI.** Claude was given this guide and a memo, and asked for a deck. Eight different memos were used, among them a bakery's new menu, an outage report and a science lesson. All eight decks passed the check and were saved as PowerPoint.
- **Decks were made from attached files.** A Word report, an Excel file of 2,500 rows, a PDF, an old PowerPoint and an HTML page, all made up, each went the whole way. With Codex, 6 to 10 slides took 3 to 5 minutes. With a model running on the same computer (qwen3.8-flash-next), 5 slides took 5 minutes and 10 slides took 12, and the layout was rougher. A scanned two-page notice was read correctly, table and numbers included.
- **Only two links were used for real:** Codex and an address that answers the way OpenAI does. ChatGPT sign-in, Claude Code and the Anthropic, OpenAI and Gemini keys were tested only against stand-ins written from the official documents.
- **Not tested.** PowerPoint for Windows, Keynote, Google Slides and LibreOffice. Running this tool on Windows or Linux. Real PowerPoint files from offices: only the themes that come with PowerPoint and files made by this tool were tried. No AI other than Claude has been asked to make a deck by reading `SKILL.md`.

## What leaves your computer

The commands send nothing. If a deck calls an outside address, the call is blocked and reported. The connections Chrome makes on its own are blocked too. If you ask an AI to use it, that AI does read your material.

`hanjang app` sends the words and pictures of your files **only to the LLM you chose**. There is no server of ours. The screen opens on this computer alone, and the files you attach are not saved. Finished decks, API keys and sign-ins stay in your user folder, readable by you only. What the LLM writes is not trusted: scripts and outside addresses do not get into the deck.

## Working on it

```bash
bun run check
```

Runs the type check and all tests. Without Chrome the tests that need a page are skipped, and it says so. After adding or changing a design, `bun docs/photos.ts` counts again what becomes a photograph and `bun run gallery` rebuilds the gallery.

## Licence

[MIT](LICENSE), the designs and diagrams included. Decks made with this tool need no copyright notice. Where things came from is in [NOTICE.md](NOTICE.md) (Korean).
