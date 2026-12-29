# يضيف رقم نسخة لكل ملف (?v=…) في صفحات المنصة، حتى لا يخلط المتصفح ملفًا قديمًا بصفحة جديدة
import hashlib, re, sys, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
ver = lambda f: hashlib.md5(open(f, 'rb').read()).hexdigest()[:8]
# رقم نسخة لكل صفحة درس، حتى يُحمَّل الدرس بعد تعديله لا نسخته القديمة من ذاكرة المتصفح
import glob, json
lv = {os.path.basename(f): ver(f) for f in sorted(glob.glob('../lesson*.html')) + ['../basmala.html']}
L = open('../lessons.js', encoding='utf-8').read()
L = re.sub(r'\n?/\* LESSON_V \*/.*\Z', '', L, flags=re.S).rstrip() + '\n/* LESSON_V */ window.LESSON_V = ' + json.dumps(lv) + ';\n'
open('../lessons.js', 'w', encoding='utf-8').write(L)
R = open('../index.html', encoding='utf-8').read()
R = re.sub(r'src="lessons\.js(\?v=[0-9a-f]+)?"', 'src="lessons.js?v=%s"' % ver('../lessons.js'), R)
open('../index.html', 'w', encoding='utf-8').write(R)
for page in ('index.html', 'display.html', 'written.html'):
    s = open(page, encoding='utf-8').read()
    for f in ('config.js', 'api.js', 'frame.js', 'cert.js', 'xlsx.js'):
        s = re.sub(r'src="' + re.escape(f) + r'(\?v=[0-9a-f]+)?"', 'src="%s?v=%s"' % (f, ver(f)), s)
    s = re.sub(r'src="\.\./lessons\.js(\?v=[0-9a-f]+)?"', 'src="../lessons.js?v=%s"' % ver('../lessons.js'), s)
    open(page, 'w', encoding='utf-8').write(s)
print('stamped')
