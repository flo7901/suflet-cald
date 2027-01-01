# Face pergamentul cu filigran, pielea de copertă și logo-urile micșorate.
import sys, numpy as np
from PIL import Image, ImageFilter
logo=Image.open(sys.argv[1]).convert('RGBA'); logo=logo.crop(logo.getchannel('A').getbbox())
out=sys.argv[2]; W,H=1654,2339; rng=np.random.default_rng(7)
def noise(s):
    n=Image.fromarray((rng.random((H//s+2,W//s+2))*255).astype('uint8')).resize((W,H),Image.BICUBIC)
    return np.asarray(n,float)/255-.5
y,x=np.mgrid[0:H,0:W]; d=np.hypot((x-W/2)/(W/2),(y-H/2)/(H/2))/1.414
a,b=np.array([0xF6,0xEA,0xCD]),np.array([0xE6,0xD3,0xAC])
t=np.clip(d**1.8+noise(160)*.25,0,1)[...,None]
p=a*(1-t)+b*t+(noise(9)*7+noise(2)*7)[...,None]
im=Image.fromarray(np.clip(p,0,255).astype('uint8')).convert('RGBA')
w=int(W*.80); l=logo.resize((w,int(w*logo.height/logo.width)),Image.LANCZOS)
l.putalpha(l.getchannel('A').point(lambda v:int(v*.15)))
im.alpha_composite(l,((W-w)//2,(H-l.height)//2)); im.convert('RGB').save(out+'/pergament.jpg',quality=86)
# piele visinie
g=noise(5)+noise(11)*.8; g=np.asarray(Image.fromarray((g*90+128).clip(0,255).astype('uint8')).filter(ImageFilter.EMBOSS),float)-128
glow=np.exp(-(((x-W/2)/(W*.5))**2+((y-H*.37)/(H*.27))**2))[...,None]
p=np.array([70,10,16])*(1-.45*(d[...,None]**2))+glow*np.array([88,26,20])+(g*.16)[...,None]
Image.fromarray(np.clip(p,0,255).astype('uint8')).save(out+'/piele.jpg',quality=86)
for n,w in(('logo',1300),('logo-mic',520)):
    logo.resize((w,int(w*logo.height/logo.width)),Image.LANCZOS).save(f'{out}/{n}.png',optimize=True)
