Fix this failing test: {{task}}

Repro:
  Run the test and observe the failure.

Test output:
```
{{output}}
```

Rules:
- Minimal diff.
- Make ONLY this test pass.
- No unrelated refactors.
- After fixing, re-run the test and confirm it passes.
- End by confirming the test passes and give a commit message.
