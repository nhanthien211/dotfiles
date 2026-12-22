-- Make Mason-installed LSP servers available before the first file is opened.
local mason_bin = vim.fn.stdpath("data") .. "/mason/bin"
if vim.fn.isdirectory(mason_bin) == 1 and not vim.env.PATH:find(mason_bin, 1, true) then
  vim.env.PATH = mason_bin .. ":" .. vim.env.PATH
end

-- Use the user-local .NET SDK/runtime for Mason-installed .NET tools.
local dotnet_root = vim.env.HOME .. "/.dotnet"
if vim.fn.isdirectory(dotnet_root) == 1 then
  vim.env.DOTNET_ROOT = dotnet_root
end

local options = {
  clipboard = "unnamed,unnamedplus",     --- Copy-paste between vim and everything else
  cmdheight = 0,                         --- Give more space for displaying messages
  completeopt = "menu,menuone,preview,noselect", --- Better autocompletion
  autoread = true,                       --- Reload files changed outside Neovim (0.13 file watchers)
  cursorline = true,                     --- Highlight of current line
  emoji = false,                         --- Fix emoji display
  expandtab = true,                      --- Use spaces instead of tabs
  fillchars = [[eob: ,fold: ,foldopen:,foldsep: ,foldclose:]],
  foldenable = true,
  foldcolumn = "1",
  foldnestmax = 0,
  foldlevel = 99,                  --- Using ufo provider need a large value
  foldlevelstart = 99,             --- Expand all folds by default
  ignorecase = true,               --- Needed for smartcase
  laststatus = 3,                  --- Always have and show last window only
  mouse = "a",                     --- Enable mouse
  number = true,                   --- Shows current line number
  pumheight = 10,                  --- Max num of items in completion menu
  relativenumber = true,           --- Enables relative number
  scrolloff = 8,                   --- Always keep space when scrolling to bottom/top edge
  shiftwidth = 2,                  --- Change a number of space characters inserted for indentation
  showtabline = 0,                 --- Hide tabline
  signcolumn = "yes:1",            --- Add extra sign column next to line number
  smartcase = true,                --- Uses case in search
  smartindent = true,              --- Makes indenting smart
  smarttab = true,                 --- Makes tabbing smarter will realize you have 2 vs 4
  softtabstop = 2,                 --- Insert 2 spaces for a tab
  splitright = true,               --- Vertical splits will automatically be to the right
  swapfile = false,                --- Swap not needed
  tabstop = 2,                     --- Insert 2 spaces for a tab
  termguicolors = true,            --- Correct terminal colors
  timeoutlen = 200,                --- Faster completion (cannot be lower than 200 because then commenting doesn't work)
  undofile = true,                 --- Sets undo to file
  updatetime = 100,                --- Faster completion
  shada = "'1000",                  --- Increase the size of file history
  wildignore = "*node_modules/**", --- Don't search inside Node.js modules (works for gutentag)
  wrap = true,                     --- Display long lines as just one line
  writebackup = false,             --- Not needed
  -- Neovim defaults
  autoindent = true,               --- Good auto indent
  backspace = "indent,eol,start",  --- Making sure backspace works
  backup = false,                  --- Recommended by coc
  --- Concealed text is completely hidden unless it has a custom replacement character defined (needed for dynamically showing tailwind classes)
  conceallevel = 2,
  concealcursor = "",     --- Set to an empty string to expand tailwind class when on cursorline
  encoding = "utf-8",     --- The encoding displayed
  errorbells = false,     --- Disables sound effect for errors
  fileencoding = "utf-8", --- The encoding written to file
  incsearch = true,       --- Start searching before pressing enter
  showmode = false,       --- Don't show things like -- INSERT -- anymore

  winborder = 'rounded',
}

local globals = {
  mapleader = " ",             --- Map leader key to SPC
  maplocalleader = ";",        --- Map local leader key to comma
  speeddating_no_mappings = 1, --- Disable default mappings for speeddating
}

for k, v in pairs(options) do
  vim.opt[k] = v
end

for k, v in pairs(globals) do
  vim.g[k] = v
end
