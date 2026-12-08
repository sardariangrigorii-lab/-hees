"""Bake local plastic displacement and abrasive wear for six metal impact shapes."""
import base64, json, math
from pathlib import Path
size=48
tiles=[]
for kind in range(6):
    tile=bytearray()
    for j in range(size):
        for i in range(size):
            x=2*i/(size-1)-1
            y=2*j/(size-1)-1
            y+=.13*math.sin(2.4*x+kind)*x
            d=x*x+y*y
            mask=max(0,1-d)**2
            fold=y*(1+kind*.04)+.19*x*x-.09*math.sin(2*x+kind)
            ridge=math.exp(-fold*fold*(11+kind*7))
            if kind==0: profile=mask*(.81+.19*ridge)
            elif kind in (1,2): profile=mask*(.34+.66*ridge)
            elif kind==3: profile=mask*(.38+.62*math.exp(-abs(x+y)*2.8))
            elif kind==4: profile=mask*(.59+.41*math.exp(-((x+.38)**2+(y-.1)**2)*7))
            else: profile=mask*(.35+.65*max(ridge,math.exp(-(fold-.24)**2*25)*.66))
            profile-=.105*math.exp(-((math.sqrt(d)-.76)/.125)**2)*max(0,1-d)**.65
            wear=min(1,mask*(.30+ridge*.63)*(.48+.52*abs(math.sin(78*x+19*y+3*math.sin(7*y)))))
            tile.extend([max(0,min(255,round(16+231*profile))),round(255*wear)])
    tiles.append(base64.b64encode(tile).decode())
Path(__file__).with_name('dent-shapes.json').write_text(json.dumps({'size':size,'tiles':tiles},separators=(',',':')))
