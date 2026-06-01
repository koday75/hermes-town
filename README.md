# 🏙️ Agent Town + 🤖 Hermes AI Bridge

> **Agent Town** — A pixel-art office simulation where AI agents work together, powered by **Hermes Agent**.

![Agent Town Screenshot](public/screenshots/agent-town-hermes.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![Ubuntu](https://img.shields.io/badge/Ubuntu-24.04-orange)
![Node](https://img.shields.io/badge/Node-v22.22-green)
![pnpm](https://img.shields.io/badge/pnpm-11.5-blue)

> 🇪🇸 **[Leer en español](README.es.md)**

---

## ✨ Features

- **🎮 Pixel-art office** — Visualize your AI agents working in a retro interactive office
- **🤖 Hermes Bridge** — Connect any AI model (DeepSeek, Claude, GPT, etc.) via Hermes Agent
- **👥 Multiple agents** — Each seat can link to a different Hermes profile
- **💬 Real-time chat** — Talk to any agent directly from the game interface
- **📊 Live dashboard** — Connection status, context usage, seat occupancy
- **🎵 Atmosphere** — Built-in pixel-art music and effects

## 📸 Screenshots

| Agent Town Running | Hermes Gateway Dashboard |
|:---:|:---:|
| ![Agent Town](public/screenshots/agent-town-hermes.png) | ![Hermes Dashboard](public/screenshots/hermes-gateway-dashboard.png) |

## 🚀 Requirements

| Tool | Version | Installation |
|------|---------|-------------|
| **Node.js** | v22.x | [NodeSource](https://github.com/nodesource/distributions) or `nvm` |
| **pnpm** | 11.x | `npm install -g pnpm` |
| **Hermes Agent** | latest | [Official guide](https://hermes-agent.nousresearch.com/docs) |

## 📦 Quick Start

### 1. Clone and install dependencies

```bash
git clone https://github.com/koday75/hermes-town.git
cd hermes-town
pnpm install
```

### 2. Configure the Hermes Bridge

```bash
cp .env.template .env
```

**Environment variables:**

| Variable | Default | Description |
|----------|---------|-------------|
| `AGENT_PROVIDER` | `hermes` | Provider (do not change) |
| `HERMES_HOME` | `$HOME/.hermes` | Path to Hermes Agent config |

### 3. Make sure Hermes Gateway is running

```bash
# Check status
systemctl --user status hermes-gateway.service

# Start if not running
systemctl --user start hermes-gateway.service
```

### 4. Start Agent Town

```bash
AGENT_PROVIDER=hermes HERMES_HOME=$HOME/.hermes pnpm dev
```

Open **http://localhost:3000** in your browser! 🎉

## ⚙️ Install as a Permanent Service

To make Agent Town start automatically on boot and restart on failure:

```bash
# Copy the service file
mkdir -p ~/.config/systemd/user/
cp agent-town.service ~/.config/systemd/user/agent-town.service

# Or for system-wide installation (requires sudo):
# sudo cp agent-town.service /etc/systemd/system/agent-town.service

# Enable and start
systemctl --user daemon-reload
systemctl --user enable agent-town.service
systemctl --user start agent-town.service

# Verify
systemctl --user status agent-town.service
journalctl --user -u agent-town.service -f
```

## 🧠 How the Hermes Bridge Works

Agent Town originally uses the **OpenClaw** protocol to communicate with agents. This fork adds a **Hermes Bridge** (`lib/hermes-bridge.ts`) that:

1. **Emulates** the OpenClaw protocol (handshake, RPCs, events)
2. **Runs** `hermes chat -q "..."` in background for each request
3. **Cleans** responses (removes banners and metadata)
4. **Supports profiles** — each seat can use a different Hermes profile (e.g., `-p writer`, `-p researcher`)

### 📡 Architecture Diagram

```
┌─────────────┐     WebSocket      ┌──────────────┐      CLI       ┌──────────┐
│  Agent Town  │ ◄──────────────► │ Hermes Bridge │ ◄──────────► │ Hermes   │
│  (Next.js)   │                   │ (ws-proxy)    │              │ Agent    │
│  :3000       │                   │ :3000/api/gw  │              │ CLI      │
└─────────────┘                    └──────────────┘              └──────────┘
                                                                       │
                                                                  ┌────▼────┐
                                                                  │  DeepSeek│
                                                                  │  Claude  │
                                                                  │  GPT-4o  │
                                                                  └─────────┘
```

## 🔧 Advanced Configuration

### Link seats to specific profiles

Edit `lib/hermes-bridge.ts` to assign profiles to each worker:

```typescript
const workerProfiles: Record<string, string> = {
  "worker_1": "writer",      // Bob - script writer
  "worker_2": "seo",         // Alice - SEO analyst
  "worker_3": "dev",         // Carol - developer
  "worker_4": "researcher",  // Dave - researcher
};
```

### Change the port

```bash
PORT=4000 AGENT_PROVIDER=hermes pnpm dev
```

### Keep the token available for automated backups

The backup repo stores the GitHub token in its git remote URL. To push to your own fork:

```bash
# Clone your fork
git clone https://github.com/YOUR_USERNAME/hermes-town.git
cd hermes-town
git remote add upstream https://github.com/koday75/hermes-town.git

# Stay up to date
git fetch upstream
git rebase upstream/main
```

## 🗺️ Roadmap

- [x] Functional Hermes Bridge
- [x] Agent profile support
- [x] Systemd service
- [ ] Seat selector in UI
- [ ] Persistent chat history
- [ ] Additional visual themes
- [ ] Multi-gateway support

## 📄 License

MIT License — based on [Agent Town](https://github.com/matthewhand/agent-town) by Matthew Hand.

## 🙏 Credits

- [Matthew Hand](https://github.com/matthewhand) — Creator of Agent Town
- [Nous Research](https://nousresearch.com) — Hermes Agent

---

*⭐ If you like this project, give it a star on [GitHub](https://github.com/koday75/hermes-town)!*
