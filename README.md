# 🏙️ Agent Town + 🤖 Hermes AI Bridge

> **Agent Town** — Simulación pixel-art de una oficina con agentes de IA trabajando, potenciada por **Hermes Agent**.

![Agent Town Screenshot](public/screenshots/agent-town-hermes.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![Ubuntu](https://img.shields.io/badge/Ubuntu-24.04-orange)
![Node](https://img.shields.io/badge/Node-v22.22-green)
![pnpm](https://img.shields.io/badge/pnpm-11.5-blue)

---

## ✨ Características

- **🎮 Oficina pixel-art** — Visualiza tus agentes trabajando en una oficina retro interactiva
- **🤖 Puente Hermes** — Conecta cualquier modelo de IA (DeepSeek, Claude, GPT, etc.) via Hermes Agent
- **👥 Múltiples agentes** — Cada asiento puede vincularse a un perfil de Hermes diferente
- **💬 Chat en tiempo real** — Habla con cualquier agente desde la interfaz del juego
- **📊 Dashboard en vivo** — Estado de conexión, uso de contexto, ocupación de asientos
- **🎵 Ambiente** — Música y efectos pixel-art incluidos

## 🖼️ Capturas

| Agent Town corriendo | Hermes Gateway Dashboard |
|:---:|:---:|
| ![Agent Town](public/screenshots/agent-town-hermes.png) | ![Hermes Dashboard](public/screenshots/hermes-gateway-dashboard.png) |

## 🚀 Requisitos

| Herramienta | Versión | Instalación |
|-------------|---------|-------------|
| **Node.js** | v22.x | [NodeSource](https://github.com/nodesource/distributions) o `nvm` |
| **pnpm** | 11.x | `npm install -g pnpm` |
| **Hermes Agent** | última | [Guía oficial](https://hermes-agent.nousresearch.com/docs) |

## 📦 Instalación Rápida

### 1. Clonar e instalar dependencias

```bash
git clone https://github.com/koday75/hermes-town.git
cd hermes-town
pnpm install
```

### 2. Configurar el puente Hermes

Copia y edita el archivo de configuración:

```bash
cp .env.template .env
```

**Variables de entorno:**

| Variable | Valor por defecto | Descripción |
|----------|-------------------|-------------|
| `AGENT_PROVIDER` | `hermes` | Provider (no cambiar) |
| `HERMES_HOME` | `$HOME/.hermes` | Ruta a la configuración de Hermes |

### 3. Asegurar que Hermes Gateway esté corriendo

```bash
# Verificar
systemctl --user status hermes-gateway.service

# Si no está activo, iniciarlo
systemctl --user start hermes-gateway.service
```

### 4. Iniciar Agent Town

```bash
AGENT_PROVIDER=hermes HERMES_HOME=$HOME/.hermes pnpm dev
```

¡Abre **http://localhost:3000** en tu navegador! 🎉

## ⚙️ Instalación como Servicio Permanente

Para que Agent Town arranque automáticamente y se reinicie si falla:

```bash
# Copiar el archivo de servicio
sudo cp agent-town.service /etc/systemd/system/agent-town.service

# Alternativa para usuario sin sudo:
mkdir -p ~/.config/systemd/user/
cp agent-town.service ~/.config/systemd/user/agent-town.service

# Habilitar e iniciar
systemctl --user daemon-reload
systemctl --user enable agent-town.service
systemctl --user start agent-town.service

# Verificar
systemctl --user status agent-town.service
journalctl --user -u agent-town.service -f
```

## 🧠 ¿Cómo funciona el puente Hermes?

Agent Town originalmente usa el protocolo **OpenClaw** para comunicarse con agentes. Este fork añade un **puente Hermes** (`lib/hermes-bridge.ts`) que:

1. **Emula** el protocolo OpenClaw (handshake, RPCs, eventos)
2. **Ejecuta** `hermes chat -q "..."` en segundo plano para cada petición
3. **Limpia** la respuesta (sin banners ni metadatos)
4. **Soporta perfiles** — cada asiento puede usar un perfil de Hermes diferente (ej: `-p guionista`, `-p seo`)

### 📡 Diagrama de Arquitectura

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

## 🔧 Configuración Avanzada

### Vincular asientos a perfiles específicos

Edita `lib/hermes-bridge.ts` para asignar perfiles a cada worker:

```typescript
const workerProfiles: Record<string, string> = {
  "worker_1": "guionista",  // Bob - escritor de guiones
  "worker_2": "seo",        // Alice - analista SEO
  "worker_3": "dev",        // Carol - programadora
  "worker_4": "research",   // Dave - investigador
};
```

### Cambiar el puerto

```bash
PORT=4000 AGENT_PROVIDER=hermes pnpm dev
```

## 🗺️ Roadmap

- [x] Puente Hermes funcional
- [x] Soporte para perfiles de agente
- [x] Servicio systemd
- [ ] Selector de asientos en UI
- [ ] Historial de conversaciones persistente
- [ ] Temas visuales adicionales
- [ ] Soporte para múltiples gateways

## 📄 Licencia

MIT License — basado en [Agent Town](https://github.com/matthewhand/agent-town) por Matthew Hand.

## 🙏 Agradecimientos

- [Matthew Hand](https://github.com/matthewhand) — Creador de Agent Town
- [Nous Research](https://nousresearch.com) — Hermes Agent

---

*¿Te gusta este proyecto? ¡Dale una ⭐ en [GitHub](https://github.com/koday75/hermes-town)!*
