# monjTV

monjTV is a weekly TV schedule. One fullscreen [mpv](https://mpv.io/) window is the picture. The browser is the remote: **TV schedule** shows what is on, and **Admin** is where you build the week. A phone or another computer on the LAN can run the remote while the picture stays on the TV.

Video files stay where they already are. A slot points at a folder or a file on the machine running the server.

## What you need

| Tool                              | Why                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------- |
| Node.js `^20.19.0` or `>=22.12.0` | `node -v` should print v20.19+ or v22.12+.                                        |
| mpv on `PATH`                     | The picture. `mpv --version` should print a version.                              |
| ffprobe on `PATH`                 | Comes with FFmpeg. Measures each file. `ffprobe -version` should print a version. |
| A graphical session               | mpv opens a fullscreen window on the machine running the server.                  |

YouTube is optional. The first YouTube save or play downloads a current yt-dlp into `tools/yt-dlp`. A copy from apt or Homebrew is often too old for HD.

**macOS** (Homebrew):

```bash
brew install node mpv ffmpeg
```

**Debian, Ubuntu, and Raspberry Pi OS:**

```bash
sudo apt update
sudo apt install mpv ffmpeg
```

On a Raspberry Pi, use a terminal on the desktop so mpv opens on the HDMI screen, and install Node from the image:

```bash
sudo apt install nodejs npm
```

That Node is new enough on Raspberry Pi OS 64-bit with desktop (Debian 13 / Trixie). Bookworm ships Node 18, which is too old, so use the current image.

**Fedora:**

```bash
sudo dnf install mpv ffmpeg nodejs
```

On Linux, **Browse** opens `zenity`, `kdialog`, `qarma`, or `yad` when one of those is already installed. Otherwise type the folder path.

## Get the code

```bash
git clone https://github.com/marijadedic/monjTV.git
cd monjTV
npm install
```

## Run it

While working on it, `npm run dev` serves the UI at [http://127.0.0.1:5173](http://127.0.0.1:5173) and the API at [http://127.0.0.1:3000](http://127.0.0.1:3000). Leave the terminal running. Ctrl+C stops both. Another device on the LAN should use the production run below.

```bash
npm run dev
```

For the TV, `npm start` builds the UI and serves it with the API on port 3000:

```bash
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). From another device on the same network, open `http://<this-machine-ip>:3000`. **Shut down** in Options quits mpv, closes the monjTV browser tab on this machine, and exits the server. Ctrl+C stops a terminal session.

When that build already exists:

```bash
npm run start:server
```

`PORT` changes the listen port (the default is `3000`):

```bash
PORT=3001 npm start
```

mpv does not start with the server. Press **Start TV** on the TV schedule.

### Desktop icon

`npm run desktop` installs an icon for this checkout.

| System                          | What appears                                        |
| ------------------------------- | --------------------------------------------------- |
| Raspberry Pi OS and other Linux | `monjTV` on the desktop and in the application menu |
| macOS                           | `monjTV.app` on the Desktop                         |
| Windows                         | a Desktop shortcut                                  |

The icon builds the current source, starts the server, and opens the remote. On macOS it hands that to Terminal, because a Desktop app cannot read the project folder. Run it again after the folder or Node moves. The log is `logs/monjtv.log`.

## First session

1. Put a video in a folder the server can read.
2. Start the app.
3. Open **Admin** and click an empty stretch of a day.
4. Choose how it plays (one video, next episode, random file, or a playlist), then a folder, a file, or a YouTube URL.
5. Open **TV schedule** and press **Start TV**. mpv goes fullscreen and joins whatever is on at that minute.

**Intermission**, above the day columns, plays when nothing is scheduled. A slot cuts that off. **Options** holds the language (English or Croatian), the theme, and **Shut down**.

`npm run check` runs the typecheck, lint, Prettier check, and tests.

## When something fails

**mpv is not installed or not on PATH.** Install mpv and open a new terminal so `PATH` includes it. `which mpv` should print a path.

**mpv IPC socket did not appear.** The server has no display. Run it from the desktop session on the machine plugged into the TV. `logs/monjtv.log` has the mpv output when you used the desktop icon.

**mpv is a blue screen on the Pi.** Quit with **Shut down**, start the server again, and press **Start TV**.

**Browse on Linux asks you to type the path.** None of `zenity`, `kdialog`, `qarma`, or `yad` is installed. Type an absolute path, or install one of those. The dialog opens on the server's screen.

**YouTube fails, or the picture looks like 360p.** The download into `tools/yt-dlp` did not succeed, or mpv is still using an old binary. Check the network, delete `tools/yt-dlp`, save again, then **Shut down** and **Start TV**.

**Another computer cannot open the page.** Use `npm start`, then `http://<machine-ip>:3000`. Port 5173 is the dev UI on this machine. Allow inbound TCP 3000 if a firewall blocks it.

**Every duration is about 45 minutes.** `ffprobe` is missing or could not read the files. Install FFmpeg and save the schedule again.
