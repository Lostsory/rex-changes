-- Standalone Rex action. No global key binding needed.
rex.action{
  name = "git_changes",
  title = "Git Changes",
  run = function(ctx)
    local p, err = rex.block.call("com.superlogical.terminal", "process", {block_id = ctx.block_id})
    if err then error(err, 0) end
    local cwd = (p.foreground or {}).cwd or (p.child or {}).cwd
    if not cwd then error("Cannot determine terminal directory", 0) end
    local split, problem = rex.session.new_split{
      anchor_id = ctx.block_id, direction = "horizontal", side = "after",
      ratio = 0.62, focus = true,
      layout = rex.layout.block{
        flavor = "com.superlogical.terminal.shell", label = "Changes",
        options = {
          cwd = cwd, shell = "none",
          command = {"/path/to/bun", "/path/to/rex-changes/panel.mjs", cwd},
        },
      },
    }
    if problem then error(problem, 0) end
    return split
  end,
}
