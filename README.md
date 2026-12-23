<img src="assets/icon.png" width="96" alt="Potato">

# Potato

Say **"Hey Potato"** and control your Windows laptop by voice, in English, Hindi or Hinglish.

## Download for Windows

**[Download Potato-1.0.0-win-x64-Setup.exe](https://github.com/vamsi3126/potato/releases/latest/download/Potato-1.0.0-win-x64-Setup.exe)** (64-bit Windows)

Open the file to install it. The installer isn't code-signed, so Windows may show "Windows protected your PC". The [release page](https://github.com/vamsi3126/potato/releases/latest) lists its SHA-256 checksum so you can check your download.

Potato is a desktop app, not a website: a web page can't open other apps, click or press keys for you.

## What it can do

- Open apps, well-known websites and Windows Settings pages: "can you open YouTube for me", "open Bluetooth settings".
- Use the right shortcut for the app in front: "open a private window" is Ctrl+Shift+N in Chrome and Ctrl+Shift+P in Firefox.
- Control YouTube: volume, full screen, captions, next video.
- With an AI connected, carry out other requests on your screen.

## Run from source

Needs [Node.js](https://nodejs.org/) 22.13 or newer.

```powershell
npm install
npm start
```

Build an installer into `dist/` with `npm run dist`.

## First-time setup

1. Click **Enable "Hey Potato"** on Home and allow the microphone. It stays on after a restart until you turn it off.
2. Open **Connections > Add API key** to connect an AI. Without one, only the built-in commands work.
3. In **Settings**, turn on start at login if you want Potato ready when Windows starts (installed app only).

## How "Hey Potato" behaves

| Connected AI | After "Hey Potato" |
| --- | --- |
| None | Listens 30 seconds for the built-in commands listed under **Voice** |
| Text model | Asks "What should I do?" and takes one spoken request |
| Live voice model (such as Gemini Live) | Starts a conversation. Ask for anything on screen |

The wake word is recognized on this PC by Windows speech (English US). Potato listens for its name again after every task. **Esc** or "stop" ends a task.

## Safety

- Potato asks before it pays, sends, deletes or runs something. Change this under **Connections > Permissions**.
- While an AI task runs, screenshots and your request go to the AI provider you chose. Voice goes there too with a live model. Close private windows first.
- API keys are encrypted with Windows secure storage.
- There is no analytics and no update server.

## Tests

```powershell
npm test
node scripts/start.js scripts/potato-check.js
```

The second command opens Potato with a temporary profile and simulated speech.

## Credits

Potato is based on [Jiwa](https://github.com/AryaBandhu/jiwa) by Aryabandhu and Yashu Developer, which is based on [Opensky](https://github.com/saadkamal/opensky) by Saad Kamal and contributors. MIT licensed; keep [LICENSE](LICENSE) when sharing it.
