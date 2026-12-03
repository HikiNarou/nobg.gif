import json, pathlib
src = pathlib.Path('src')
html = (src/'index.html').read_text(encoding='utf-8')
core = (src/'core.js').read_text(encoding='utf-8').replace('if (typeof module !== \'undefined\') module.exports = Core;', '')
app = (src/'app.js').read_text(encoding='utf-8')
assert '</script' not in core and '</script' not in app
# The Web Workers are started from a Blob made of this string, so the page stays one file.
app = app.replace("/*CORE_SRC*/''", json.dumps(core))
html = html.replace('/*CORE*/', core).replace('/*APP*/', app)
pathlib.Path('dist').mkdir(exist_ok=True)
(pathlib.Path('dist')/'index.html').write_text(html, encoding='utf-8')
print('built', len(html), 'bytes,', html.count('\n'), 'lines')
