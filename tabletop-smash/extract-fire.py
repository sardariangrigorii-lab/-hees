"""Extract and key two independent slices of photographed flame from the CC0 film."""
from pathlib import Path
import subprocess,sys
import cv2,numpy as np
from PIL import Image
w=Path(__file__).parent
src=Path(sys.argv[1]) if len(sys.argv)>1 else w/'bonfire.ogv'
def smooth(a,b,x):
 q=np.clip((x-a)/(b-a),0,1);return q*q*(3-2*q)
def build(name,start,seconds):
 width,height=960,540;tile=288
 raw=subprocess.check_output(['ffmpeg','-v','error','-ss',str(start),'-i',str(src),'-vf',f'fps={36/seconds},scale={width}:{height}','-frames:v','36','-f','rawvideo','-pix_fmt','rgb24','-'])
 frames=np.frombuffer(raw,'uint8').reshape(-1,height,width,3)
 if len(frames)!=36:raise ValueError(len(frames))
 atlas=Image.new('RGBA',(tile*6,tile*6));prev=None
 for i,img in enumerate(frames):
  f=img.astype('f')/255;r,g,b=f.transpose(2,0,1);y,x=np.mgrid[0:height,0:width]
  # Retain radiance from the flame; reject reflected red light, fuel and cool scenery.
  thermal=smooth(.12,.55,r-b*.98)*smooth(.13,.33,g)*smooth(.38,.80,r)
  thermal*=smooth(.435,.49,x/width)*(1-smooth(.870,.91,x/width))*smooth(.24,.38,y/height)
  vy,vx=np.where(thermal>.68);X=np.percentile(vx,[2,99]);Y=np.percentile(vy,[.25,99])
  box=np.array([X.mean(),Y[1],max(X[1]-X[0],Y[1]-Y[0])*1.34])
  prev=box if prev is None else prev*.70+box*.30
  cx,base,span=prev
  u=(x-cx)/span+.5;v=(base-y)/span
  thermal*=smooth(-.02,.13,v)*(1-smooth(.87,1.,v))*smooth(.0,.08,u)*(1-smooth(.92,1.,u))
  # Preserve hue and fine exposure gradients, including thin, low-opacity edges.
  rgb=np.clip(f*np.array([1.0,1.02,.95],dtype='f'),0,1);rgba=np.dstack((rgb,thermal))
  im=Image.fromarray(np.uint8(rgba*255)).crop((int(cx-span/2),int(base-span*.96),int(cx+span/2),int(base+span*.04))).resize((tile,tile),Image.Resampling.LANCZOS)
  atlas.paste(im,((i%6)*tile,(i//6)*tile))
 atlas.save(w/name,quality=92,method=5)
build('filmed-flame.webp',.05,2.1)
build('filmed-burst.webp',2.22,2.1)
