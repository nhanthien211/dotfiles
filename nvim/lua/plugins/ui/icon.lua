return {
  {
    "nvim-tree/nvim-web-devicons",
    enabled = false,
    config = function()
      require('nvim-web-devicons').setup({
        override = {
          zsh = {
            icon = "",
            color = "#428850",
            cterm_color = "65",
            name = "Zsh"
          }
        },
      })
    end
  },
  {
    'echasnovski/mini.icons',
    version = false,
    opts = {
      -- Match nvim-web-devicons glyphs/colors for coding-related types that
      -- mini.icons does not cover specifically, while keeping mini.icons
      -- as the primary provider and palette.
      extension = {
        yaml = { glyph = '', hl = 'MiniIconsRed' },
        yml = { glyph = '', hl = 'MiniIconsRed' },
        asmdef = { glyph = '󰐱', hl = 'MiniIconsCyan' },
        azcli = { glyph = '', hl = 'MiniIconsCyan' },
        bqn = { glyph = '', hl = 'MiniIconsGrey' },
        cljd = { glyph = '', hl = 'MiniIconsCyan' },
        cobol = { glyph = '', hl = 'MiniIconsGrey' },
        coffee = { glyph = '', hl = 'MiniIconsOrange' },
        cson = { glyph = '', hl = 'MiniIconsOrange' },
        ejs = { glyph = '', hl = 'MiniIconsOrange' },
        fsscript = { glyph = '', hl = 'MiniIconsCyan' },
        godot = { glyph = '', hl = 'MiniIconsGrey' },
        mdx = { glyph = '', hl = 'MiniIconsCyan' },
        qrc = { glyph = '', hl = 'MiniIconsGreen' },
        qss = { glyph = '', hl = 'MiniIconsGreen' },
        slim = { glyph = '', hl = 'MiniIconsRed' },
        xaml = { glyph = '󰙳', hl = 'MiniIconsGrey' },
        xcplayground = { glyph = '', hl = 'MiniIconsOrange' },
        xcstrings = { glyph = '', hl = 'MiniIconsCyan' },
      },
      file = {
        ['.codespellrc'] = { glyph = '󰓆', hl = 'MiniIconsGreen' },
        ['.eslintignore'] = { glyph = '', hl = 'MiniIconsGrey' },
        ['.nuxtrc'] = { glyph = '󱄆', hl = 'MiniIconsCyan' },
        ['bun.lockb'] = { glyph = '', hl = 'MiniIconsYellow' },
        ['containerfile'] = { glyph = '󰡨', hl = 'MiniIconsBlue' },
        ['gradlew'] = { glyph = '', hl = 'MiniIconsGrey' },
        ['gruntfile.coffee'] = { glyph = '', hl = 'MiniIconsOrange' },
        ['gulpfile.coffee'] = { glyph = '', hl = 'MiniIconsRed' },
        ['py.typed'] = { glyph = '', hl = 'MiniIconsOrange' },
        ['webpack'] = { glyph = '󰜫', hl = 'MiniIconsCyan' },
      },
      filetype = {
        yaml = { glyph = '', hl = 'MiniIconsRed' },
        apl = { glyph = '', hl = 'MiniIconsGrey' },
        bicepparam = { glyph = '', hl = 'MiniIconsPurple' },
        bqn = { glyph = '', hl = 'MiniIconsGrey' },
        coffee = { glyph = '', hl = 'MiniIconsOrange' },
        cson = { glyph = '', hl = 'MiniIconsOrange' },
        eex = { glyph = '', hl = 'MiniIconsPurple' },
        ejs = { glyph = '', hl = 'MiniIconsOrange' },
        env = { glyph = '', hl = 'MiniIconsYellow' },
        fsi = { glyph = '', hl = 'MiniIconsCyan' },
        fsscript = { glyph = '', hl = 'MiniIconsCyan' },
        fsx = { glyph = '', hl = 'MiniIconsCyan' },
        gd = { glyph = '', hl = 'MiniIconsGrey' },
        godot = { glyph = '', hl = 'MiniIconsGrey' },
        gql = { glyph = '', hl = 'MiniIconsRed' },
        hbs = { glyph = '', hl = 'MiniIconsOrange' },
        ino = { glyph = '', hl = 'MiniIconsCyan' },
        ipynb = { glyph = '', hl = 'MiniIconsOrange' },
        mdx = { glyph = '', hl = 'MiniIconsCyan' },
        mint = { glyph = '󰌪', hl = 'MiniIconsGreen' },
        motoko = { glyph = '', hl = 'MiniIconsPurple' },
        psd1 = { glyph = '󰨊', hl = 'MiniIconsCyan' },
        psm1 = { glyph = '󰨊', hl = 'MiniIconsCyan' },
        razor = { glyph = '󱦘', hl = 'MiniIconsGrey' },
        slim = { glyph = '', hl = 'MiniIconsRed' },
        sln = { glyph = '', hl = 'MiniIconsPurple' },
        styl = { glyph = '', hl = 'MiniIconsGreen' },
        webpack = { glyph = '󰜫', hl = 'MiniIconsCyan' },
        xcplayground = { glyph = '', hl = 'MiniIconsOrange' },
      },
    },
    config = function(_, opts)
      require('mini.icons').setup(opts)
      require('mini.icons').mock_nvim_web_devicons()
    end,
  },
}
