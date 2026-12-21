from PIL import Image,ImageFilter,ImageDraw
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
(ROOT/"tmp").mkdir(exist_ok=True)
im=Image.open(ROOT/'public/necropolis.png').convert('RGB')
x0,y0,x1,y1=2270,2050,2910,2650
mask=Image.new('L',(x1-x0+1,y1-y0+1));pix=mask.load()
for y in range(y0,y1+1):
 for x in range(x0,x1+1):
  r,g,b=im.getpixel((x,y));pix[x-x0,y-y0]=255 if g>r*1.10 and b>r*.72 and b>g*.52 else 0
# Continuous river centre-lines close gaps caused by faded ink and painted bridges.
river_lines=[[(2635,2220),(2630,2260),(2645,2305),(2645,2330),(2670,2360),(2690,2399)],[(2593,2463),(2610,2470),(2620,2510),(2640,2550),(2660,2570),(2690,2580),(2740,2570),(2800,2570),(2820,2580),(2800,2620),(2790,2650)],[(2538,2555),(2560,2565),(2590,2570),(2600,2590),(2600,2620)]]
draw=ImageDraw.Draw(mask)
for line in river_lines:draw.line([(x-x0,y-y0) for x,y in line],fill=255,width=9)
mask=mask.filter(ImageFilter.MaxFilter(3))
rows=[]
for y in range(mask.height):
 spans=[];start=None
 for x in range(mask.width+1):
  water=x<mask.width and mask.getpixel((x,y))>0
  if water and start is None:start=x
  if not water and start is not None:spans.extend([start,x-1]);start=None
 rows.append(spans)
Path(ROOT/'src/world-water-mask.json').write_text(json.dumps(dict(x=x0,y=y0,width=mask.width,height=mask.height,rows=rows),separators=(',',':')))
preview=im.crop((x0,y0,x1+1,y1+1));preview.paste((0,100,255),(0,0,preview.width,preview.height),mask);preview.save(ROOT/'tmp/water-survey.png')
