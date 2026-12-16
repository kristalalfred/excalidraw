default:
    @just --list

# Run the app and the drawings server with live reload
dev port="3033":
    cd excalidraw-app && VITE_APP_ENABLE_ESLINT=false pnpm exec vite --port {{port}} --strictPort --open false

build:
    pnpm build

# Run the production build
serve port="3033": build
    NODE_ENV=production PORT={{port}} pnpm start

# Let the app's Do command use the Claude Code on this Mac
install-bridge:
    pnpm --dir claude-bridge build
    mkdir -p ~/.local/share/excalidraw-claude-bridge
    cp claude-bridge/dist/main.js ~/.local/share/excalidraw-claude-bridge/main.mjs
    chezmoi apply ~/Library/LaunchAgents/com.alfred.excalidraw-claude-bridge.plist
    launchctl bootout gui/$(id -u)/com.alfred.excalidraw-claude-bridge 2>/dev/null || true
    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.alfred.excalidraw-claude-bridge.plist

uninstall-bridge:
    launchctl bootout gui/$(id -u)/com.alfred.excalidraw-claude-bridge 2>/dev/null || true
    rm -rf ~/.local/share/excalidraw-claude-bridge
    chezmoi apply ~/Library/LaunchAgents/com.alfred.excalidraw-claude-bridge.plist

check:
    pnpm test:typecheck
    pnpm test:code
    pnpm test:other
    pnpm --dir drawings-server test
    pnpm --dir claude-bridge test
    pnpm test:app --watch=false
