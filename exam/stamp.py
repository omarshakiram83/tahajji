# يضيف رقم نسخة لكل ملف (?v=…) في صفحات المنصة، حتى لا يخلط المتصفح ملفًا قديمًا بصفحة جديدة
import hashlib, re, sys, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ver = lambda f: hashlib.md5(open(f, 'rb').read()).hexdigest()[:8]
for page in ('index.html', 'display.html', 'written.html'):
    s = open(page, encoding='utf-8').read()
    for f in ('config.js', 'api.js', 'frame.js', 'cert.js', 'xlsx.js'):
        s = re.sub(r'src="' + re.escape(f) + r'(\?v=[0-9a-f]+)?"', 'src="%s?v=%s"' % (f, ver(f)), s)
    s = re.sub(r'src="\.\./lessons\.js(\?v=[0-9a-f]+)?"', 'src="../lessons.js?v=%s"' % ver('../lessons.js'), s)
    open(page, 'w', encoding='utf-8').write(s)
print('stamped')
