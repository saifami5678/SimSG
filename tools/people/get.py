import urllib.request,urllib.parse,os,sys
from concurrent.futures import ThreadPoolExecutor
B='https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/'
def get(f):
    o='src/'+f.split('/')[-1]
    if os.path.exists(o) and os.path.getsize(o)>0: return 0
    for _ in range(3):
        try:
            d=urllib.request.urlopen(B+urllib.parse.quote(f),timeout=90).read(); open(o+'.t','wb').write(d); os.replace(o+'.t',o); return len(d)
        except Exception as e: err=e
    print('fail',f,err); return 0
al=[l.strip() for l in open('all.txt')]
av=open('avatars.txt').read().split()
want=[f for a in av for f in al if f.startswith(f'Assets/Avatars/{a}/') and (f.endswith(f'Export/{a.split("/")[-1]}.fbx') or ('/Textures/' in f and f.lower().endswith('_color.tga')))]
A=['m_walk_neutral_01','f_walk_neutral_01','m_idle_neutral_01','f_idle_neutral_01','m_sit_chair_idle_neutral_01','f_sit_chair_idle_neutral_01','m_cell_phone_textmessage','f_cell_phone_textmessage','m_gestic_talk_neutral_02','f_gestic_talk_neutral_02','m_run_neutral','f_run_neutral','m_walk_fast_01','f_walk_fast_01','m_umbrella_idle_01','f_umbrella_idle_01']+[f'{x}_{n}' for x in 'mf' for n in ('walk_neutral_02','walk_neutral_03','walk_slow_01','walk_stroll_01','walk_stroll_02','walk_cool_01','walk_fast_02','cell_phone_talk_01','idle_look_around_01','idle_waiting_01','idle_waiting_02')]+['m_hold_bag_idle','f_hold_bag_idle_01']
for a in A:
    h=[f for f in al if f.split('/')[-1]==a+'.max.fbx']
    print(a,h[:3]); want+=h[:1]
want+=[f for f in al if 'Bird_Sparrow_01' in f and f.startswith('Assets') and not f.endswith('.mat')]
print(len(want))
with ThreadPoolExecutor(8) as ex: print(sum(ex.map(get,want))/1e6,'MB')
