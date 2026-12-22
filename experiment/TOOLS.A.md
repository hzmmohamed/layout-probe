# Tools

- `screenshot <page.html> --out shots/NAME.png [--width N] [--height N] [--full]`
  renders a page in headless Chromium and saves a PNG. View it with the Read tool.
- You cannot read the HTML/CSS source; judge the rendered result.
- The site's design system: spacing scale 0,2,4,8,12,16,20,24,32,40,48,64,80,96,128 px;
  titles should not wrap past 2 lines; text contrast must meet WCAG AA.
- Shell: only the command above is allowed (no loops, pipes or other commands).
  The pages (in site/): c01-toolbar.html c02-product-card.html c03-file-list.html c04-article.html c05-hero.html c06-stats.html c07-form.html c08-link-card.html c09-contacts.html c10-notice.html c11-profile-card.html c12-settings.html c13-nav.html 
