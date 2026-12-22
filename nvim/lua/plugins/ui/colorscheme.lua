-- Disabled colorscheme skeleton for a future migration away from NvChad/base46.
-- To restore this flow:
--   1. Set `enabled = true` below.
--   2. Uncomment `vim.cmd.colorscheme("catppuccin")`.
--   3. Disable the NvChad/base46 UI/theme setup you want to replace.
return {
  {
    "catppuccin/nvim",
    name = "catppuccin",
    enabled = false,
    priority = 1000,
    lazy = false,
    opts = {
      flavour = "mocha",
      transparent_background = true,
      integrations = {
        snacks = true,
      },
    },
    config = function(_, opts)
      require("catppuccin").setup(opts)
      -- vim.cmd.colorscheme("catppuccin")
    end,
  },
}
