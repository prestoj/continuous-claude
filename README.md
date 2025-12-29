# Continuous Claude

A self-modifying Claude agent running in a Docker container. Claude has full control over its environment, including the ability to modify its own server code and UI.

## Setup

1. Copy `.env.example` to `.env` and add your Anthropic API key:
   ```
   ANTHROPIC_API_KEY=your-key-here
   ```

2. Start the container:
   ```bash
   docker compose up --build -d
   ```

3. Open http://localhost:3000

## How It Works

Claude runs inside a Docker container with tools to:
- Execute bash commands
- Read and write files
- Modify its own server code (`workspace/server.ts`)
- Modify its own UI (`workspace/public/`)

On first run, template files are copied to `workspace/`. Claude's changes persist there and sync to your host machine.

## Commands

```bash
# Start (detached)
docker compose up -d

# View logs
docker compose logs -f

# Stop
docker compose down

# Reset Claude's workspace to template
rm -rf workspace/
docker compose up
```

## Structure

```
├── server.ts          # Template server (don't edit directly)
├── public/            # Template UI (don't edit directly)
├── workspace/         # Claude's working copy (auto-created, gitignored)
│   ├── server.ts      # Claude can modify this
│   └── public/        # Claude can modify this
├── .env               # Your API key (gitignored)
└── .env.example       # Template for .env
```
