local function find_root(filename, markers)
  return vim.fs.root(filename, markers)
end

return {
  cmd = { vim.trim(vim.fn.system("xcrun -f sourcekit-lsp")) },
  filetypes = { 'swift', 'objc', 'objcpp', 'c', 'cpp' },
  root_dir = function(bufnr, on_dir)
    local filename = vim.api.nvim_buf_get_name(bufnr)
    local root = find_root(filename, { 'buildServer.json', '.bsp' })
      or find_root(filename, function(name)
        return name:match('%.xcodeproj$') or name:match('%.xcworkspace$')
      end)
      -- Keep this last: modularized apps can contain multiple Package.swift files.
      or find_root(filename, { 'compile_commands.json', 'Package.swift' })
      or find_root(filename, '.git')
    on_dir(root)
  end,
  get_language_id = function(_, ftype)
    local t = { objc = 'objective-c', objcpp = 'objective-cpp' }
    return t[ftype] or ftype
  end,
  capabilities = {
    workspace = {
      didChangeWatchedFiles = {
        dynamicRegistration = true,
      },
    },
    textDocument = {
      diagnostic = {
        dynamicRegistration = true,
        relatedDocumentSupport = true,
      },
    },
  },
}
