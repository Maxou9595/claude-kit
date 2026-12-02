#!/bin/bash
# Chrome with remote debugging on port 9222 and a dedicated profile, driven by the chrome-devtools MCP.
open -na "Google Chrome" --args --remote-debugging-port=9222 \
  --user-data-dir="$HOME/Library/Application Support/Google/Chrome-MCP-Profile" \
  --no-first-run --no-default-browser-check
