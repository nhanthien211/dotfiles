-- Auto show diagnostic on hover
local function show_diagnostics_on_hover()
  local current_cursor = vim.api.nvim_win_get_cursor(0)
  local last_popup_cursor = vim.w.lsp_diagnostics_last_cursor or { nil, nil }

  if current_cursor[1] ~= last_popup_cursor[1] or current_cursor[2] ~= last_popup_cursor[2] then
    vim.w.lsp_diagnostics_last_cursor = current_cursor

    vim.diagnostic.open_float(nil, {
      scope = "cursor",
    })
  end
end

vim.api.nvim_create_augroup("LSPDiagnosticsOnHover", { clear = true })
vim.api.nvim_create_autocmd("CursorHold", {
  group = "LSPDiagnosticsOnHover",
  pattern = "*",
  callback = show_diagnostics_on_hover,
})

-- Auto linting
local lint = require("lint")
local lint_augroup = vim.api.nvim_create_augroup("lint", { clear = true })
vim.api.nvim_create_autocmd({ "BufEnter", "BufWritePost", "InsertLeave", "TextChanged" }, {
  group = lint_augroup,
  callback = function()
    lint.try_lint()
  end,
})

-- Auto format on save (except node_modules)
vim.api.nvim_create_autocmd("BufWritePre", {
  pattern = "*",
  callback = function(args)
    local bufname = vim.api.nvim_buf_get_name(0)
    if bufname:match("/node_modules/") then
      vim.notify("Never format node modules", vim.log.levels.WARN)
      return
    end

    -- skip .swift files
    if bufname:match("%.swift$") then
      return
    end

    require("conform").format({
      bufnr = args.buf,
      lsp_fallback = true,
      async = false,
      timeout_ms = 500,
    })
  end,
})

-- Restore cursor to last edition session position
vim.api.nvim_create_autocmd("BufReadPost", {
  callback = function(event)
    local exclude = { "gitcommit" }
    local buf = event.buf
    if vim.tbl_contains(exclude, vim.bo[buf].filetype) or vim.b[buf].lazyvim_last_loc then
      return
    end
    vim.b[buf].lazyvim_last_loc = true
    local mark = vim.api.nvim_buf_get_mark(buf, '"')
    local lcount = vim.api.nvim_buf_line_count(buf)
    if mark[1] > 0 and mark[1] <= lcount then
      pcall(vim.api.nvim_win_set_cursor, 0, mark)
    end
  end,
})

-- Close on "q" for some popup
vim.api.nvim_create_autocmd("FileType", {
  pattern = { "help", "startuptime", "lspinfo", "checkhealth", "lazy", "mason", "snacks_notif_history" },
  callback = function()
    vim.api.nvim_buf_set_keymap(0, "n", "q", ":close<CR>", { noremap = true, silent = true })
    vim.api.nvim_buf_set_keymap(0, "n", "<ESC>", ":close<CR>", { noremap = true, silent = true })

    -- for win with input
    -- vim.api.nvim_buf_set_keymap(0, "i", "<ESC>", "<C-o>:close<CR>", { noremap = true, silent = true })
    vim.bo.buflisted = false
  end,
})

-- Help split auto to right
vim.api.nvim_create_autocmd("FileType", {
  desc = "Automatically Split help Buffers to the right with 30% width",
  pattern = "help",
  callback = function()
    vim.cmd("wincmd L")                                             -- Move the help buffer to the right
    vim.cmd("vertical resize " .. math.floor(vim.o.columns * 0.35)) -- Resize to 30% of total width
  end,
})

vim.treesitter.language.register("c_sharp", "cs")

vim.api.nvim_create_autocmd("FileType", { -- enable treesitter highlighting and indents
  callback = function(args)
    local filetype = args.match
    local lang = vim.treesitter.language.get_lang(filetype)
    if lang and vim.treesitter.language.add(lang) then
      vim.bo.indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
      vim.treesitter.start()
    end
  end
})

-- Dim inactive windows
local dim_group = "DimInactiveWindows"
local dim_mapping = nil
local saved_winhighlight = {}

local function setup_dim_highlight()
    local dimmed = vim.api.nvim_get_hl(0, { name = "Dimmed", link = false })
    if dimmed and dimmed.fg then
        vim.api.nvim_set_hl(0, dim_group, { fg = dimmed.fg })
    else
        vim.api.nvim_set_hl(0, dim_group, { link = "Comment" })
    end
end

local function build_dim_mapping()
    if dim_mapping then
        return dim_mapping
    end

    local excluded = {
        "^St_", "^StatusLine", "^TabLine", "^WinBar", "^Pmenu", "^NormalFloat",
        "^Float", "^NvDash", "^Snacks", "^Trouble",
    }
    local mappings = {}
    for name in pairs(vim.api.nvim_get_hl(0, {})) do
        local skip = name == dim_group or name:find("[,:]") ~= nil
        if not skip then
            for _, prefix in ipairs(excluded) do
                if name:match(prefix) then
                    skip = true
                    break
                end
            end
        end
        if not skip then
            mappings[#mappings + 1] = name .. ":" .. dim_group
        end
    end
    table.sort(mappings)
    dim_mapping = table.concat(mappings, ",")
    return dim_mapping
end

local function is_dimable_window(win)
    if not vim.api.nvim_win_is_valid(win) then
        return false
    end
    if vim.api.nvim_win_get_config(win).relative ~= "" then
        return false
    end
    local buftype = vim.bo[vim.api.nvim_win_get_buf(win)].buftype
    return buftype ~= "terminal" and buftype ~= "prompt"
end

local function dim_window(win)
    if not is_dimable_window(win) or saved_winhighlight[win] ~= nil then
        return
    end
    local current = vim.wo[win].winhighlight or ""
    saved_winhighlight[win] = current
    local mapping = build_dim_mapping()
    vim.wo[win].winhighlight = current ~= "" and (current .. "," .. mapping) or mapping
end

local function restore_window(win)
    local previous = saved_winhighlight[win]
    if previous == nil then
        return
    end
    saved_winhighlight[win] = nil
    if vim.api.nvim_win_is_valid(win) then
        vim.wo[win].winhighlight = previous
    end
end

local dim_augroup = vim.api.nvim_create_augroup("DimInactiveWindows", { clear = true })

vim.api.nvim_create_autocmd("WinLeave", {
    group = dim_augroup,
    callback = function()
        dim_window(vim.api.nvim_get_current_win())
    end,
})

vim.api.nvim_create_autocmd("WinEnter", {
    group = dim_augroup,
    callback = function()
        restore_window(vim.api.nvim_get_current_win())
    end,
})

vim.api.nvim_create_autocmd("WinClosed", {
    group = dim_augroup,
    callback = function(args)
        saved_winhighlight[tonumber(args.match)] = nil
    end,
})

local function refresh_dim_windows()
    setup_dim_highlight()
    dim_mapping = nil
    for win, previous in pairs(saved_winhighlight) do
        saved_winhighlight[win] = nil
        if vim.api.nvim_win_is_valid(win) then
            vim.wo[win].winhighlight = previous
        end
    end
    local current = vim.api.nvim_get_current_win()
    for _, win in ipairs(vim.api.nvim_list_wins()) do
        if win ~= current then
            dim_window(win)
        end
    end
end

vim.api.nvim_create_autocmd("ColorScheme", {
    group = dim_augroup,
    callback = refresh_dim_windows,
})

vim.api.nvim_create_autocmd("User", {
    group = dim_augroup,
    pattern = "NvThemeReload",
    callback = refresh_dim_windows,
})

vim.api.nvim_create_autocmd("VimEnter", {
    group = dim_augroup,
    once = true,
    callback = function()
        setup_dim_highlight()
        local current = vim.api.nvim_get_current_win()
        for _, win in ipairs(vim.api.nvim_list_wins()) do
            if win ~= current then
                dim_window(win)
            end
        end
    end,
})

setup_dim_highlight()
