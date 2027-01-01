-- Loaded by the Rex Changes installer or a manual Rex configuration.
local terminal = "com.superlogical.terminal"

local function checked(value, err)
  if err then error(err, 0) end
  return value
end

local function process(block_id)
  local p, err = rex.block.call(terminal, "process", {block_id = block_id})
  if err then return nil end
  return (p.foreground or {}).cwd and p.foreground or p.child
end

local function git_root(cwd)
  local result, err = rex.exec({"git", "rev-parse", "--show-toplevel"}, {
    cwd = cwd, timeout = 3,
    env = {GIT_DIR = false, GIT_WORK_TREE = false, GIT_COMMON_DIR = false},
  })
  if err or not result.ok then return nil end
  return (result.stdout:gsub("\n$", ""))
end

local function open(ctx, bun, panel)
  if not ctx.block_id or ctx.server then error("Focus a local Git terminal first", 0) end
  local blocks = checked(rex.session.list_blocks{}).blocks or {}
  local anchor
  for _, block in ipairs(blocks) do
    if block.block_id == ctx.block_id then anchor = block end
  end
  if not anchor or not anchor.window_id or anchor.creator_name ~= terminal then
    error("Focus a terminal pane first", 0)
  end
  if not anchor.host_id or anchor.host_id ~= checked(rex.call("server.status")).host_id then
    error("Git Changes only supports local terminals", 0)
  end

  local current = process(ctx.block_id)
  local cwd = current and current.cwd
  if not cwd then error("Cannot determine terminal directory", 0) end
  local root = git_root(cwd)
  if not root then error("Cannot open a Git worktree in " .. cwd, 0) end

  -- Same tab and worktree only. A label by itself does not identify the panel.
  for _, block in ipairs(blocks) do
    if block.window_id == anchor.window_id and block.host_id == anchor.host_id
        and block.creator_name == terminal then
      local p = block.block_id == ctx.block_id and current or process(block.block_id)
      if p and p.script == panel and p.cwd and (p.cwd == cwd or git_root(p.cwd) == root) then
        checked(rex.session.focus_block{block_id = block.block_id})
        return {block_id = block.block_id, reused = true}
      end
    end
  end

  local file = io.open(panel, "r")
  if not file then error("Cannot read Rex Changes at " .. panel, 0) end
  file:close()
  local split = checked(rex.session.new_split{
    anchor_id = ctx.block_id, direction = "horizontal", side = "after",
    ratio = 0.62, focus = true,
    layout = rex.layout.block{
      flavor = terminal .. ".shell", label = "Changes",
      options = {
        cwd = cwd, shell = "none", login = false, env = {NODE_ENV = "production"},
        command = {bun, "--smol", panel, cwd},
      },
    },
  })
  return {block_id = split.block_ids[1], reused = false}
end

return function(options)
  local panel = options.directory .. "/panel.mjs"
  local bun = options.bun or "bun"
  local function preview_key(key, name, title, data, fallback)
    if #rex.bindings{key = key} > 0 then return end
    rex.action{
      name = name,
      title = title,
      category = "Git",
      run = function(ctx)
        local p = ctx.block_id and not ctx.server and process(ctx.block_id)
        if p and p.script == panel then
          return checked(rex.block.call(terminal, "write", {
            block_id = ctx.block_id, data = data,
          }))
        end
        -- Returning false does not restore the client’s built-in Find action.
        if fallback then rex.client.queue(fallback) end
      end,
    }
    rex.bind(key, name)
  end
  if options.find then
    preview_key("cmd+f", "git_changes_find", "Find in Git Changes", string.char(6), "client.find.open")
  end
  if options.copy_location then
    -- Kitty CSI u encodes Alt+Super+C without colliding with plain C or Ctrl+C.
    preview_key("alt+cmd+c", "git_changes_copy_location", "Copy Selection Location in Git Changes",
      string.char(27) .. "[99;11u")
  end
  rex.action{
    name = "git_changes",
    title = "Git Changes",
    description = "Open or focus the current worktree's file and diff panel",
    category = "Git",
    keywords = "diff review changes files 变更 文件 预览",
    run = function(ctx) return open(ctx, bun, panel) end,
  }
end
