# Dachshund Office

Your Claude Code agents, as dachshunds typing in a tiny 3D office.

**Just looking?** [Open the live demo](https://vlevkovych08.github.io/dachshund-office/). Nothing to install.

![A 3D office with eight neon rooms where dachshunds type at desks](preview.png)

When several agents run at once, it is hard to tell who is busy and who has been waiting for you for ten minutes. Here you see it at a glance:

- **typing**: the agent is working, and the label says on what
- **waving a paw**: it needs your permission or an answer (the browser tab says so too)
- **tongue out**: finished
- **napping**: free

Helpers sit in the room that fits their job: Explore in Research, Plan in Planning, reviewers in Review. Your other open projects get their own room. Every file the dogs change becomes a cell in the honeycomb.

[Українською](README.uk.md)

## Install

You need Node.js 20 or newer. In Claude Code:

```
/plugin marketplace add vlevkovych08/dachshund-office
/plugin install dachshund-office@dachshund-office
```

Start a new Claude Code session, then open the office from a terminal:

```
npx github:vlevkovych08/dachshund-office
```

Go to http://localhost:4848 and work as usual.


## Privacy

- Everything stays on your computer. The office listens on `127.0.0.1` only and cannot change anything.
- The plugin saves the event, tool name, agent type, project folder name and file name to `~/.dachshund-office/events.jsonl`.
- It never saves your prompts, commands, file contents or full paths.
- The page loads three.js from cdnjs and two fonts from Google Fonts, so the first visit needs internet.
- It uses no tokens: no model is called.

## Good to know

- This is version 0.1. The hooks are tested with real Claude Code start, prompt and end events. Tool and helper events are tested with sample data, so please open an issue if a dog behaves oddly.
- The page follows your browser language: English or Ukrainian.
- To remove everything: `/plugin uninstall dachshund-office@dachshund-office`, then delete `~/.dachshund-office`.

## Change it

There is no build step and there are no dependencies. `office.mjs` decides who sits where, `index.html` draws it. Run the tests with `npm test`.

Ideas for a first contribution: other breeds, other seasons, sounds, support for more coding agents.

## Credits

Drawn with [three.js](https://threejs.org) (MIT). Fonts: Unbounded and Onest (OFL). Made with Claude. Not an official Anthropic product.

MIT license.
