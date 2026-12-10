---
"@vscx/core": patch
"@vscx/cli": patch
"vscode-vscx": patch
---

Preserve fields in plain evaluation records that resemble VS Code values, while retaining tagged representations for supported class instances. Process RPC request lines as they arrive so clients can wait for each response before sending the next request without closing stdin.
