local M = {}

M.setup_diagnostic_icons = function()
  local lsp_icons = require("config.icons").diagnostics

  vim.diagnostic.config({
    signs = {
      text = {
        [vim.diagnostic.severity.ERROR] = lsp_icons.error,
        [vim.diagnostic.severity.WARN] = lsp_icons.warn,
        [vim.diagnostic.severity.HINT] = lsp_icons.hint,
        [vim.diagnostic.severity.INFO] = lsp_icons.info,
      },
    },
    update_in_insert = false,
    virtual_lines = false,
    virtual_text = false,
    severity_sort = true,
    float = {
      focusable = false,
      source = true,
      prefix = " ",
      border = "rounded",
    },
  })
end

M.setup_lsp = function()
  -- blink.cmp is loaded at startup so its capabilities are available before
  -- the first language server attaches.
  local capabilities = require("blink.cmp").get_lsp_capabilities()
  vim.lsp.config("*", {
    capabilities = capabilities,
  })

  -- Keep local server configs in nvim/lsp/ while giving them priority over
  -- same-named configs shipped by nvim-lspconfig.
  for _, name in ipairs({ "lua_ls", "sourcekit", "vtsls", "roslyn_ls" }) do
    local chunk = loadfile(vim.fs.joinpath(vim.fn.stdpath("config"), "lsp", name .. ".lua"))
    if chunk then
      vim.lsp.config(name, chunk())
    end
  end

  local group = vim.api.nvim_create_augroup("UserLspAttach", { clear = true })
  vim.api.nvim_create_autocmd("LspAttach", {
    group = group,
    callback = function(args)
      local client = vim.lsp.get_client_by_id(args.data.client_id)
      if not client then
        return
      end

      -- Formatting is handled by conform.nvim for TypeScript/JavaScript and C#.
      if client.name == "vtsls" or client.name == "roslyn_ls" then
        client.server_capabilities.documentFormattingProvider = false
        client.server_capabilities.documentRangeFormattingProvider = false
      end

      if client:supports_method("textDocument/inlayHint") then
        vim.lsp.inlay_hint.enable(true, { bufnr = args.buf })
      end

      if client:supports_method("textDocument/codeLens") then
        vim.lsp.codelens.enable(true, { bufnr = args.buf })
      end
    end,
  })

  vim.lsp.enable({ "lua_ls", "yamlls", "vtsls", "sourcekit", "roslyn_ls" })
end

M.setup = function()
  M.setup_diagnostic_icons()
  M.setup_lsp()
end

M.setup()

return M
