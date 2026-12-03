import pathlib
src = pathlib.Path('src')
html = (src/'index.html').read_text()
core = (src/'core.js').read_text().replace('if (typeof module !== \'undefined\') module.exports = Core;', '')
app = (src/'app.js').read_text()
assert '</script' not in core and '</script' not in app
html = html.replace('/*CORE*/', core).replace('/*APP*/', app)
pathlib.Path('dist').mkdir(exist_ok=True)
(pathlib.Path('dist')/'index.html').write_text(html)
print('built', len(html), 'bytes,', html.count('\n'), 'lines')
