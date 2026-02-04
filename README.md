<img width="1593" height="1068" alt="image" src="https://github.com/user-attachments/assets/c8d4c849-acd5-4446-b8a7-588d93f15452" />

## `./workq`

workq spawns fast claude tmux sessions in swarms and provides a way to manage it
remotely via web.

generic template-based claude spawner. one task runs claude directly. multiple
tasks spawn a tmux session with one window per task.

```
./workq "fix the off-by-one in parser.ts"
./workq -t template.md task-a task-b task-c
./workq -t template.md -f tasks.txt
./workq -t template.md -e "npm test {{task}}" -f tasks.txt
./workq --print -t template.md -f tasks.txt
```

template variables: `{{task}}`, `{{output}}`, `{{i}}`, `{{n}}`, `{{cwd}}`,
`{{task_slug}}`.

flags:

    -t FILE          prompt template file
    -e CMD           pre-command per task, output goes to {{output}}
    -d DIR           base working directory
    -D TEMPLATE      per-task directory (e.g., ./builds/{{task_slug}})
    -f FILE          read tasks from file, one per line
    -s NAME          tmux session name (default: workq)
    -y               --dangerously-skip-permissions
    --model MODEL    claude model
    --setup CMD      shell to run before claude in each tmux window
    --print          dry run, print rendered prompts

## `./workq-rampage`

worktree version of workq. each task gets its own git worktree and branch, then
delegates to workq for the swarm. run it from inside a git repo.

```
./workq-rampage task1 task2 task3
./workq-rampage -t template.md -e "cargo test -- {{task}}" -f tasks.txt
./workq-rampage -s mybatch --setup "export FOO=bar" task1 task2
```

worktrees go in `.worktrees/<session>/`. branches are named
`<session>/<task_slug>`. existing worktrees are reused.

extra flags on top of workq:

    --base DIR       worktree base dir (default: .worktrees)

## web ui

monitors all tmux sessions from the browser. live-updating grid of panes, click
to open an interactive terminal, type into panes, kill sessions.

```
nix develop
deno task dev
```

open http://localhost:8080. or without nix, just `deno task start` with deno and
tmux in PATH.

`PORT` and `TMUX_BIN` env vars available if needed.

## usage

```
./workq-rampage \
  -t templates/fix-test.md \
  -e "npm test -- --filter {{task}}" \
  -y \
  test-a test-b test-c
```
