You are fixing exactly ONE node_compat test: {{task}}

Repro commands (all under nix develop): CARGO_TARGET_DIR=target cargo b -p deno
--bin deno CARGO_TARGET_DIR=target cargo test --test node_compat -- --filter
{{task}} --nocapture

IMPORTANT: Always set CARGO_TARGET_DIR=target for all cargo commands. You are in
a git worktree. Commit your changes here when done.

Test output:

```
{{output}}
```

Rules:

- No unrelated refactors.
- Minimal diff.
- Preserve compatibility.
- Make ONLY this test pass.
- After fixing, re-run the exact repro commands above and confirm the test
  passes.
- If the test passes, add it to tests/node_compat/config.jsonc in alphabetical
  order.
- The Node.js source code is available at ../node for reference.
- End by confirming the test passes and give a commit message.
