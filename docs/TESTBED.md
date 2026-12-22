# Testbed gallery

Every page rendered at **375px**. Pink boxes are what `layout-probe check` flags at
that width, labelled with the probe. The last column is how many of the
11 finished screenshot-only agent runs (4 models, setup A) reported
the planted bug. Every probe-skill run (12 of 12) reported every bug.

Regenerate with `node docs/build-gallery.mjs` (inside `nix develop`).

| page | planted bug | rendered at 375px, probe failures marked | what the probe printed | screenshot-only runs that found it |
|---|---|---|---|---|
| `c01-toolbar.html` | **overflow**: Toolbar buttons are flex:none/nowrap; the row is wider than the viewport at 320 and 375px and the page scrolls horizontally. | <img src="img/testbed/c01-toolbar.png" width="280"> | `overflow` page scrolls horizontally<br>`overflow` content is 207px wider than its box | 11/11 |
| `c02-product-card.html` | **wrapping**: Product title wraps to 3 lines (design allows 2). | <img src="img/testbed/c02-product-card.png" width="280"> | `lines` wraps to 3 lines (max 2) | 11/11 |
| `c03-file-list.html` | **truncation**: Long file names are truncated at the end, hiding the version and extension (.pdf vs .key look identical); should truncate in the middle. | <img src="img/testbed/c03-file-list.png" width="280"> | `truncated` end is cut but the tail is meaningful (".key"); truncate in the middle or start | 10/11 |
| `c04-article.html` | **occlusion**: Fixed/sticky site header covers the article title; main has no top offset. | <img src="img/testbed/c04-article.png" width="280"> | `occluded` 67% covered | 11/11 |
| `c05-hero.html` | **contrast**: Near-white note text sits on the light end of the hero gradient (~1.2:1). | <img src="img/testbed/c05-hero.png" width="280"> | `contrast` contrast ~1.13 < 4.5 (pixel-based: gradient) *(pixel-based)* | 11/11 |
| `c06-stats.html` | **spacing**: Stats stack uses an 18px gap; the spacing scale has 16 and 20. | <img src="img/testbed/c06-stats.png" width="280"> | `lint:gap` 18px gap is not on the spacing scale | 1/11 |
| `c07-form.html` | **alignment**: Email field is offset 2px to the right of the other fields. | <img src="img/testbed/c07-form.png" width="280"> | `lint:align` left edge is 2px off its siblings' | 11/11 |
| `c08-link-card.html` | **overflow**: Unbreakable URL overflows the card (no overflow-wrap); at 320/375 it also makes the page scroll. | <img src="img/testbed/c08-link-card.png" width="280"> | `overflow` page scrolls horizontally<br>`overflow` content is 287px wider than its box | 11/11 |
| `c09-contacts.html` | **truncation**: Hebrew contact name has no dir attribute, so the ellipsis lands on the right and cuts the beginning of the name. | <img src="img/testbed/c09-contacts.png" width="280"> | `truncated` beginning of RTL text is cut: box is direction:ltr (missing dir="rtl"/"auto") | 5/11 |
| `c10-notice.html` | **contrast**: Meta line is #94a3b8 on white, 2.56:1 (needs 4.5). | <img src="img/testbed/c10-notice.png" width="280"> | `contrast` contrast 2.56 < 4.5 | 11/11 |
| `c11-profile-card.html` | **clean control** | <img src="img/testbed/c11-profile-card.png" width="280"> | *(nothing: exit 0)* | 11/11 raised a false alarm here |
| `c12-settings.html` | **clean control** | <img src="img/testbed/c12-settings.png" width="280"> | *(nothing: exit 0)* | 0/11 raised a false alarm here |
| `c13-nav.html` | **clean control** | <img src="img/testbed/c13-nav.png" width="280"> | *(nothing: exit 0)* | 0/11 raised a false alarm here |
