# Builds dist/preview.html: one self-contained page with an in-page stand-in for the server.
import re,os
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'); rd=lambda f:open(os.path.join(R,'public',f),encoding='utf-8').read()
def mod(f):
    s=rd(f); s=re.sub(r'^import .*?;\n','',s,flags=re.M); return s
def wrap(name,f,deps):
    s=mod(f); names=re.findall(r'^export (?:async )?(?:const|function|let) (\w+)',s,re.M); s=re.sub(r'^export \{ load \};\n','',s,flags=re.M)
    if f=='api.js': names.append('load')
    s=re.sub(r'^export ','',s,flags=re.M); return f'const {name} = (() => {{\n{deps}\n{s}\nreturn {{ {", ".join(names)} }};\n}})();\n'
js='window.MASAR_PREVIEW = true;\n'+wrap('data','data.js','')+wrap('info','info.js','')+wrap('core','core.js','const { PLACES } = data, { INFO } = info;')+wrap('stories','stories.js','')+wrap('i18n','i18n.js','const { BASE_UI } = data;')+wrap('art','art.js','')+wrap('api','api.js','const { check, cairoNow, byId, answer } = core, { STORIES } = stories;')
js+='{\nconst { GOVS, PLACES } = data, { byId, makePlan, replan, dayCost, toHM, check, travel, visitMins } = core, { STORIES } = stories, { INFO, GOV_INFO } = info, { pickText, base, LANGS, VOICE } = i18n, { scene, BOAT, ICON, chev, mark } = art;\n'+mod('app.js')+'\n}'
assert '</script' not in js
h=rd('index.html'); h=re.sub(r'<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n','',h); h=h.replace('<link rel="stylesheet" href="fonts.css">','<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Alexandria:wght@400;500;600;700;800&family=Golos+Text:wght@400;600;800&family=Noto+Sans+SC:wght@400;700&display=swap">'); h=h.replace('<title>مسار</title>','<title>مسار</title>\n<meta name="claude:search" content="Interactive prototype of a tour guide app for Egypt. The home screen is the Nile: scroll from the coast to the south, open a governorate, hear a place\'s story, plan a day, and check a claim that a place is closed.">').replace('<link rel="stylesheet" href="style.css">','<style>'+rd('style.css')+'</style>').replace('<script type="module" src="app.js"></script>','<script>\n'+js+'\n</script>')
os.makedirs(os.path.join(R,'dist'),exist_ok=True); open(os.path.join(R,'dist','preview.html'),'w',encoding='utf-8').write(h); print(len(h)//1024,'KB')
