<img src="assets/icon.png" width="96" alt="Potato">

# Potato

Say **"Hey Potato"** and control your Windows laptop by voice, in English, Hindi or Hinglish.

## Download for Windows

**[Download Potato-1.3.1-win-x64-Setup.exe](https://github.com/vamsi3126/potato/releases/latest/download/Potato-1.3.1-win-x64-Setup.exe)** (64-bit Windows)

Open the file to install it. The installer isn't code-signed, so Windows may show "Windows protected your PC". The [release page](https://github.com/vamsi3126/potato/releases/latest) lists its SHA-256 checksum so you can check your download.

Potato is a desktop app, not a website: a web page can't open other apps, click or press keys for you.

## What it can do

- Open apps, well-known websites and Windows Settings pages: "can you open YouTube for me", "open Bluetooth settings".
- Use the right shortcut for the app in front: "open a private window" is Ctrl+Shift+N in Chrome and Ctrl+Shift+P in Firefox.
- Control YouTube: volume, full screen, captions, next video.
- Stay small in the corner: a side bar with Potato, a video button and a screenshot button. Click Potato to open the big bar. Pull the corner of either one to change its size.
- Record the screen with its sound and your microphone until you stop it: "start recording", "stop recording". Videos are saved in Videos.
- Take a screenshot of the whole screen, or drag over the part you want.
- With an AI connected, edit videos and photos in the editor you use, such as CapCut, Premiere Pro, Photoshop or Google Vids. Potato measures your clips and music on this computer first, then cuts, colors and adds music on your screen.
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
3. Choose how Potato sounds under **Settings > Voices**: a young lady, a boy, a cat or a senior man with an Indian accent. Gemini Live sounds best. Other AIs use the closest Windows voice.
4. In **Settings**, turn on start at login if you want Potato ready when Windows starts (installed app only).

## How "Hey Potato" behaves

| Connected AI | After "Hey Potato" |
| --- | --- |
| None | Listens 30 seconds for the built-in commands listed under **Voice** |
| Text model | Asks "What should I do?" and takes one spoken request |
| Live voice model (such as Gemini Live) | Starts a conversation. Ask for anything on screen |

The wake word is recognized on this PC by Windows speech (English US). Potato listens for its name again after every task. **Delete** or "stop" ends a task.

## Code and GitHub

With an AI connected, Potato works on your screen in VS Code and in GitHub in Chrome. Try "Open GitHub in Chrome and fix the typo in my README" or "Open VS Code and write a Python program that prints prime numbers".

- Sign in to GitHub yourself, once. Potato never types a password or code.
- By default it asks before it commits, pushes, opens a pull request, deletes or runs code.
- It doesn't type terminal commands. It gives you the command instead.

## Email and other accounts

Open Gmail, Google Calendar, Google Drive, Outlook, GitHub, WhatsApp or LinkedIn under **Connections > Your accounts** and sign in once in Chrome. Then try "Check my email and tell me what is important" or "Add a dentist visit to my calendar on Friday at 4".

- Potato works on your screen with the account you signed in to. It holds no password or token.
- By default it asks before it sends, shares, invites or deletes.
- Your AI provider sees what is on the screen while it works, including open emails.

## Safety

- Potato asks before it pays, sends, deletes or runs something. Change this under **Connections > Permissions**.
- While an AI task runs, screenshots and your request go to the AI provider you chose. Voice goes there too with a live model. Close private windows first.
- API keys are encrypted with Windows secure storage.
- Potato answers anyone who says "Hey Potato" near the microphone, not only you.
- There are no analytics. The installed app checks GitHub for new versions once a day and asks before it installs one.

## Tests

```powershell
npm test
node scripts/start.js scripts/potato-check.js
```

The second command opens Potato with a temporary profile and simulated speech.
