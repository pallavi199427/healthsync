#!/bin/bash

# Load nvm and use Node.js v22.21.1 (fixed version)
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

# Switch to fixed Node.js version
nvm use 22.21.1

# Display Node.js version for confirmation
echo "Using Node.js version: $(node --version)"
echo "Starting Vite HTTPS dev server..."
echo ""

# Start Vite dev server
npm run dev
