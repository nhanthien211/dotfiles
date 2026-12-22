local uv = vim.uv

local cache = {}

local function expand_path(path)
  if type(path) ~= "string" or path == "" then
    return nil
  end
  path = vim.fs.normalize(vim.fn.expand(path))
  local stat = uv.fs_stat(path)
  if not stat then
    return nil
  end
  return stat.type == "directory" and path or vim.fs.dirname(path)
end

local function configured_solution()
  return expand_path(vim.g.roslyn_solution) or expand_path(vim.env.ROSLYN_SOLUTION)
end

local function nearest_solution(file)
  return vim.fs.root(file, function(name)
    return name:match("%.slnx?$") ~= nil
  end)
end

local function nearest_project(file)
  local project = vim.fs.find(function(name)
    return name:match("%.csproj$") ~= nil
  end, { path = file, upward = true, type = "file" })[1]
  if project then
    return vim.fs.dirname(project), project
  end
end

local function solution_contains_project(solution, project)
  local ok, lines = pcall(vim.fn.readfile, solution)
  if not ok then
    return false
  end
  local dir = vim.fs.dirname(solution)
  for _, line in ipairs(lines) do
    local rel = line:match('^Project%("[^"]+"%)%s*=%s*"[^"]+",%s*"([^"]+%.csproj)"')
    if rel then
      local full = vim.fs.normalize(vim.fs.joinpath(dir, (rel:gsub("\\", "/"))))
      if full == project then
        return true
      end
    end
  end
  return false
end

local function git_solutions(project)
  local root = vim.fs.root(project, ".git")
  if not root then
    return {}
  end
  local ok, out = pcall(vim.fn.systemlist, {
    "git",
    "-C",
    root,
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "*.sln",
  })
  if not ok or vim.v.shell_error ~= 0 then
    return {}
  end
  local solutions = {}
  for _, rel in ipairs(out) do
    if rel ~= "" then
      local full = vim.fs.normalize(vim.fs.joinpath(root, rel))
      if uv.fs_stat(full) then
        solutions[#solutions + 1] = full
      end
    end
  end
  return solutions
end

local function find_solution_dir(bufnr)
  local file = vim.api.nvim_buf_get_name(bufnr)
  local configured = configured_solution()
  if configured then
    return configured
  end
  if file == "" then
    return nil
  end

  local solution_dir = nearest_solution(file)
  if solution_dir then
    return solution_dir
  end

  local project_dir, project = nearest_project(file)
  if not project then
    return nil
  end

  local cached = cache[project]
  if cached and (not cached.solution or uv.fs_stat(cached.solution)) then
    return cached.root
  end

  local matches = {}
  for _, solution in ipairs(git_solutions(project)) do
    if solution_contains_project(solution, project) then
      matches[#matches + 1] = solution
    end
  end
  table.sort(matches, function(a, b)
    return #a < #b
  end)

  local chosen = matches[1]
  if chosen then
    local root = vim.fs.dirname(chosen)
    cache[project] = { root = root, solution = chosen }
    return root
  end

  cache[project] = { root = project_dir }
  return project_dir
end

return {
  root_dir = function(bufnr, on_dir)
    local root = find_solution_dir(bufnr)
    if root then
      on_dir(root)
    end
  end,
}
