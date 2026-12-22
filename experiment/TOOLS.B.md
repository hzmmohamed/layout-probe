# Tools

- `layout-probe` measures the rendered DOM (see the layout-probe skill: `.claude/skills/layout-probe/SKILL.md`).
  `layout-probe shot ...` takes a cropped, node-labelled screenshot when you need one; view it with the Read tool.
- You cannot read the HTML/CSS source; judge the rendered result.
- The site's design system: spacing scale 0,2,4,8,12,16,20,24,32,40,48,64,80,96,128 px;
  titles should not wrap past 2 lines; text contrast must meet WCAG AA.
  (Also in site/layout-probe.config.json, which layout-probe reads automatically.)
