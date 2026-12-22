return {
  {
    "gbprod/yanky.nvim",
    dependencies = { "folke/snacks.nvim" },
    opts = {
      highlight = {
        on_put = false,
        on_yank = true,
        timer = 300,
      },
    },
  },
}
