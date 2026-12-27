"""Packs jsonviewer/web/ into one file that needs nothing else.
   python3 build.py                 dist/json-view-plot.html, for a double-click or a USB stick
   python3 build.py --site FILE     the copy served at paul-h-kim.com/tools/json-viewer (adds search and sharing tags)"""
import base64, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE / "jsonviewer" / "web"
URL = "https://paul-h-kim.com/tools/json-viewer"
SITE_TITLE = "JSON View &amp; Plot: see JSON as a tree, table, chart or diagram"


def swap(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)


page = (WEB / "index.html").read_text()
page = swap(page, "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'",
            "default-src 'none'; script-src 'unsafe-inline'; img-src data: blob:; style-src 'unsafe-inline'")
page = swap(page, 'href="icon.svg"', 'href="data:image/svg+xml;base64,%s"' % base64.b64encode((WEB / "icon.svg").read_bytes()).decode())
site = "--site" in sys.argv
if site:
    about = re.search(r'<meta name="description" content="([^"]+)">', page)[1]
    page = swap(page, "<title>JSON View &amp; Plot</title>", f"""<title>{SITE_TITLE}</title>
<link rel="canonical" href="{URL}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Paul H. Kim">
<meta property="og:title" content="{SITE_TITLE}">
<meta property="og:description" content="{about}">
<meta property="og:url" content="{URL}">
<meta property="og:image" content="https://paul-h-kim.com/images/tools/json-viewer.jpg">
<meta name="twitter:card" content="summary_large_image">""")
page = swap(page, '<link rel="stylesheet" href="style.css">', "<style>\n%s</style>" % (WEB / "style.css").read_text())
page = re.sub(r'<script src="([\w.-]+)"></script>', lambda m: "<script>\n%s</script>" % (WEB / m[1]).read_text().replace("</script", "<\\/script"), page)
out = Path(sys.argv[sys.argv.index("--site") + 1]) if site else HERE / "dist" / "json-view-plot.html"
out.parent.mkdir(exist_ok=True)
out.write_text(page)
print(out, f"{len(page) / 1000:.0f} KB")
