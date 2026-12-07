---
"@vscx/core": patch
"@vscx/cli": patch
"vscode-vscx": patch
---

Move the default macOS discovery registry to the operating-system account home's Library/Application Support/vscx/runtime directory so temporary-file cleanup doesn't hide running bridges. Preserve explicit runtime-directory overrides, user-only permissions, and cleanup of entries whose recorded PID no longer exists. Update both CLI and extension, reload VS Code windows, and recreate terminals retaining the old injected VSCX_RUNTIME_DIR when upgrading from the temporary default.
