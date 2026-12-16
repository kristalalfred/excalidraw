default:
    @just --list

# Run the app and the drawings server with live reload
dev port="3033":
    cd excalidraw-app && VITE_APP_ENABLE_ESLINT=false pnpm exec vite --port {{port}} --strictPort --open false

build:
    pnpm --dir excalidraw-app build:app:docker
    pnpm --dir drawings-server build

# Run the production build
serve port="3033": build
    NODE_ENV=production PORT={{port}} pnpm --dir drawings-server start

check:
    pnpm test:typecheck
    pnpm test:code
    pnpm test:other
    pnpm --dir drawings-server test
    pnpm test:app --watch=false
