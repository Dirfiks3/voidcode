![VoidCode banner](.github/assets/voidcode-banner.png)

<div align="center">
  <img src=".github/assets/voidcode-logo.png" alt="VoidCode logo" width="120">
  <h1>VoidCode</h1>
  <p><strong>Desktop app for coding with AI, running locally.</strong> The app and the CLI come in one package. No extra runtime needed.</p>
  <p>
    <img alt="Windows" src="https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square&logo=windows">
    <img alt="Linux" src="https://img.shields.io/badge/Linux-x64-FCC624?style=flat-square&logo=linux&logoColor=black">
    <img alt="License" src="https://img.shields.io/badge/license-MIT-8c7cff?style=flat-square">
    <img alt="Version" src="https://img.shields.io/badge/version-2.1.5-8c7cff?style=flat-square">
  </p>
</div>

VoidCode is a desktop fork of OpenCode. It gives you a simple place to chat with AI about code, review changes, and keep your files on your own machine. The desktop package includes a standalone CLI/server binary, so it works on a clean system without Node.js or Bun.

## What you get

- **Tauri v2 + Rust desktop shell** instead of Electron. The installer is smaller (about 150 MB).
- **No extra setup.** You don't need Bun, Node.js, a dev server, or batch files.
- **Linux packages.** AppImage, `.deb`, and `.rpm` for x64.
- **Bundled CLI.** `opencode-cli` starts in the background on a free local port and stops when you close VoidCode.
- **Window effects and wallpapers.** Blur, transparency, built-in wallpapers, or your own image with dimming and blur.
- **Theme settings.** Live theme preview, OpenCode JSON theme import/export, custom CSS with a quick disable switch, and shortcut editing.
- **Privacy controls.** Privacy Shield can block frontend network calls. Auto-wipe can clear local app data.
- **English and Russian UI.**
- **Simple first-run screen.**

## Screenshots

These are from the packaged Windows build.

![VoidCode desktop](.github/assets/voidcode-app-real.png)

![VoidCode terminal](.github/assets/voidcode-terminal.png)

## Download

Linux packages for v2.1.5 are on the [GitHub release page](https://github.com/Dirfiks3/voidcode/releases/tag/v2.1.5):

| Platform | File |
| --- | --- |
| Linux x64 (portable) | `VoidCode_2.1.5_amd64.AppImage` |
| Debian / Ubuntu x64 | `VoidCode_2.1.5_amd64.deb` |
| Fedora / openSUSE x64 | `VoidCode-2.1.5-1.x86_64.rpm` |

The Windows installer is still on the [v2.1.4 release page](https://github.com/Dirfiks3/voidcode/releases/tag/v2.1.4) (`voidcode-setup-tauri-win-x64.exe`).

On Windows, run the installer and open **VoidCode** from the Start menu. On Linux, install the `.deb` or `.rpm`, or make the AppImage executable and run it. The background service starts automatically.

## What's inside

- Tauri v2 + Rust desktop shell
- SolidJS UI
- Standalone Bun-compiled CLI, version `2.4.1`
- Local sidecar on `127.0.0.1`
- Native window effects, dialogs, clipboard, notifications, and terminal (PTY) support

You don't need to start a server on port `4096` before opening the app. That is only for development.

## Development

```bash
bun install
bun run dev:live
```

Useful checks:

```bash
bun run typecheck        # in packages/app, packages/ui, or packages/desktop
bun run typecheck:tsc
bun test src             # in packages/desktop
```

Build the standalone CLI, frontend, and Tauri package for your current platform.

Windows x64 (NSIS installer):

```bash
cd packages/cli
OPENCODE_TARGET=windows-x64-baseline OPENCODE_CHANNEL=latest OPENCODE_VERSION=2.4.1 \
  bun run script/build.ts --skip-install

# copy CLI to the Tauri sidecar location (target-triple name)
cp dist/cli-windows-x64-baseline/bin/opencode.exe \
  ../desktop-tauri/src-tauri/binaries/opencode-cli-x86_64-pc-windows-msvc.exe

cd ../app
VITE_OPENCODE_SERVER_MODE=none bun run build

cd ../desktop-tauri
bun run script/copy-frontend.mjs
bun run tauri build --bundles nsis
```

Linux x64 (AppImage, deb and rpm):

```bash
cd packages/cli
OPENCODE_TARGET=linux-x64-baseline OPENCODE_CHANNEL=latest OPENCODE_VERSION=2.4.1 \
  bun run script/build.ts --skip-install

cp dist/cli-linux-x64-baseline/bin/opencode \
  ../desktop-tauri/src-tauri/binaries/opencode-cli-x86_64-unknown-linux-gnu

cd ../app
VITE_OPENCODE_SERVER_MODE=none bun run build

cd ../desktop-tauri
bun run script/copy-frontend.mjs
bun run tauri build --bundles appimage,deb,rpm
```

The Linux build needs Tauri system packages (`webkit2gtk-4.1`, `gtk3`, `librsvg`, `patchelf`, `rpm-build`). On Fedora:

```bash
sudo dnf install webkit2gtk4.1-devel gtk3-devel librsvg2-devel patchelf rpm-build
```

## Credits

VoidCode is based on the open-source [OpenCode](https://github.com/anomalyco/opencode) project. OpenCode is a trademark of its owners. VoidCode is a separate local fork and is not connected to or endorsed by the OpenCode project.

## License

MIT. See [LICENSE](LICENSE).
