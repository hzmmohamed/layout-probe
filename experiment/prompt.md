Find the layout bugs in the HTML pages in ./site (13 small static pages, one component each).
Some pages have bugs, some are clean. Consider viewport widths from 320px to 1440px.
TOOLS.md lists the tools you have for looking at the pages.

When done, write ./findings.json: a JSON array, one entry per distinct bug:
  {"file": "c01-example.html", "category": "<one of: overflow, wrapping, truncation, occlusion, contrast, spacing, alignment>",
   "element": "<CSS selector or short description>", "description": "<what is wrong, one sentence>"}
Only report real defects you have evidence for. A clean page gets no entries.
