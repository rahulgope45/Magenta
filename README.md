# Magenta

A design canvas that runs on your computer and is shared by you and your coding agent. The agent draws through MCP; you watch, inspect and undo.

Early days: this is the browser version, and a Linux desktop app is on the way. See [docs/status.md](docs/status.md).

## Run it

Needs Node 24 or later.

```sh
npm install
npm run dev
```

Open http://127.0.0.1:4821. The design saves to `designs/untitled.json` after every change. To use another file:

```sh
MAGENTA_FILE=~/designs/brand.json npm run dev
```

## Connect Claude Code

Inside this folder, Claude Code finds the server through `.mcp.json` and asks you to approve it. To use it from any folder:

```sh
claude mcp add --scope user magenta -- node "$PWD/src/mcp/index.ts"
```

Magenta has to be running for the agent to draw.

## License

MIT
