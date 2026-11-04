"""Analyze actual GPU PNGs/meshes; diagnostics do not replace the renderer."""
import hashlib
import gzip
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image,ImageDraw,ImageFont
from scipy import ndimage

HERE=Path(__file__).resolve().parent
REPO=HERE.parents[4]
OUT=HERE/'exports'


def read(path):return json.loads(gzip.decompress(path.read_bytes()).decode('utf-8') if path.suffix=='.gz' else path.read_text(encoding='utf-8-sig'))
def write(path,value):path.write_text(json.dumps(value,indent=2,allow_nan=False)+'\n',encoding='utf-8')
def rgba(path):return np.array(Image.open(path).convert('RGBA'))
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def mask_metrics(mask):
    y,x=np.nonzero(mask)
    holes=ndimage.binary_fill_holes(mask)&~mask
    return dict(area=int(mask.sum()),centroid=[float(x.mean()+.5),float(y.mean()+.5)] if len(x) else None,
                components=ndimage.label(mask)[1],holes=ndimage.label(holes)[1],hole_pixels=int(holes.sum()))


def contour_step(a,b):
    first=a&~ndimage.binary_erosion(a);last=b&~ndimage.binary_erosion(b)
    return float(max(ndimage.distance_transform_edt(~first)[last].max(initial=0),ndimage.distance_transform_edt(~last)[first].max(initial=0)))


def singular(vertices,uv,triangles):
    src=uv[triangles];dst=vertices[triangles]
    a=np.stack([src[:,1]-src[:,0],src[:,2]-src[:,0]],axis=-1)
    b=np.stack([dst[:,1]-dst[:,0],dst[:,2]-dst[:,0]],axis=-1)
    det=np.linalg.det(a);valid=np.abs(det)>1e-10
    values=np.ones((len(triangles),2))
    values[valid]=np.linalg.svd(b[valid]@np.linalg.inv(a[valid]),compute_uv=False)
    return values[:,1],values[:,0],int(np.sum(det*np.linalg.det(b)<=0))


def raster_diagnostics(vertices,uv,triangles,texture,thresholds,lo=None,hi=None):
    size=192
    uv_map=np.full((size,size,2),np.nan)
    opaque_uv=np.full((size,size,2),np.nan)
    identifiers=np.full((size,size),-1,np.int32)
    strong=np.zeros((size,size),bool)
    overlap=np.zeros((size,size),bool)
    if lo is None:lo,hi,_=singular(vertices,uv,triangles)
    for ti,triangle in enumerate(triangles):
        p=vertices[triangle];source=uv[triangle]
        xmin=max(0,int(np.ceil(p[:,0].min()-.5)));xmax=min(size-1,int(np.floor(p[:,0].max()-.5)))
        ymin=max(0,int(np.ceil(p[:,1].min()-.5)));ymax=min(size-1,int(np.floor(p[:,1].max()-.5)))
        if xmin>xmax or ymin>ymax:continue
        y,x=np.mgrid[ymin:ymax+1,xmin:xmax+1];px=x+.5-p[0,0];py=y+.5-p[0,1]
        first=p[1]-p[0];last=p[2]-p[0];det=first[0]*last[1]-first[1]*last[0]
        if abs(det)<1e-10:continue
        a=(px*last[1]-py*last[0])/det;b=(first[0]*py-first[1]*px)/det
        inside=(a>=-1e-7)&(b>=-1e-7)&(a+b<=1+1e-7)
        yy=y[inside];xx=x[inside]
        if not len(xx):continue
        coords=source[0]+a[inside,None]*(source[1]-source[0])+b[inside,None]*(source[2]-source[0])
        previous=uv_map[yy,xx]
        overlap[yy,xx]|=np.isfinite(previous[:,0])&(np.linalg.norm(previous-coords,axis=1)>1.5)
        uv_map[yy,xx]=coords
        sx=np.floor(coords[:,0]).astype(int);sy=np.floor(coords[:,1]).astype(int)
        valid=(sx>=0)&(sy>=0)&(sx<texture.shape[1])&(sy<texture.shape[0])
        valid[valid]&=texture[sy[valid],sx[valid],3]>0
        yy=yy[valid];xx=xx[valid];sx=sx[valid];sy=sy[valid]
        identifiers[yy,xx]=sy*texture.shape[1]+sx
        opaque_uv[yy,xx]=coords[valid]
        strong[yy,xx]=(lo[ti]<thresholds['strong_singular_min']) or (hi[ti]>thresholds['strong_singular_max'])
    return dict(uv=uv_map,opaque_uv=opaque_uv,identifiers=identifiers,strong=strong,overlap=overlap)


def baseline_mesh(data,angle):
    vertices=[];uv=[];triangles=[]
    elbow=np.array(data['joints'][5]);theta=-np.radians(angle)
    rotate=np.array([[np.cos(theta),-np.sin(theta)],[np.sin(theta),np.cos(theta)]])
    for bone in [4,5]:
        original=np.array(data['vertices'][bone]);weights=np.array(data['weights'][bone])[:,5,None]
        deformed=original+weights*((original-elbow)@rotate.T+elbow-original)
        triangles.extend((np.array(data['polygons'][bone])+len(vertices)).tolist())
        vertices.extend((deformed+[40,40]).tolist());uv.extend(data['uvs'][bone])
    return np.array(vertices),np.array(uv),np.array(triangles,dtype=int)


def diagnostic_png(index,frame,diag,skin,pixels,old_arm):
    # Left: coordinates; then missing source; then overlap; then strong strain.
    coord=np.zeros_like(pixels)
    mask=np.isfinite(diag['uv'][:,:,0])
    coord[mask,:2]=np.clip(diag['uv'][mask]/110*255,0,255).astype(np.uint8);coord[mask,2]=120;coord[mask,3]=255
    missing=np.zeros_like(pixels);missing[(skin[:,:,3]>0)&(pixels[:,:,3]==0)]=[255,0,180,255]
    overlap=np.zeros_like(pixels);overlap[diag['overlap']]=[255,140,0,255]
    strain=pixels.copy();strain[diag['strong']&(pixels[:,:,3]>0)]=[255,40,40,255]
    vacated=np.zeros_like(pixels);vacated[(old_arm[:,:,3]>0)&(pixels[:,:,3]==0)]=[255,210,0,255]
    page=Image.new('RGBA',(192*5,192))
    for i,a in enumerate([coord,missing,overlap,strain,vacated]):page.paste(Image.fromarray(a),(i*192,0))
    page.resize((192*5*3,192*3),Image.Resampling.NEAREST).save(OUT/f'diagnostics-{int(frame["angle"]):03d}.png')


def verify():
    config=read(HERE/'input/config.json');run=read(OUT/'run.json.gz');thresholds=config['thresholds']
    for path,digest in config['source_files'].items():
        assert sha(REPO/path)==digest,'Protected input changed: '+path
    texture=rgba(HERE/'input/arm.png');original=rgba(HERE/'input/source.png')
    reference=np.zeros((192,192,4),np.uint8);reference[40:150,40:150]=original
    reference_arm=np.zeros_like(reference);reference_arm[40:150,40:150]=texture
    palette={tuple(c) for c in texture[texture[:,:,3]>0]}
    baseline=read(HERE/'input/baseline.json')
    triangles=np.array(run['triangles'],int);uv=np.array(run['frames'][0]['uv'])
    rows=[];previous={};hashes={};key_diags={}
    for index,frame in enumerate(run['frames']):
        paths={key:OUT/key/f'frame-{index:03d}.png' for key in ['baseline-arm','baseline','skin','pixels-arm','pixels','comparison']}
        images={key:rgba(path) for key,path in paths.items()}
        assert images['comparison'].shape==(192,960,4),'Comparison must include source AND owner beside all three methods'
        for key in images:
            assert set(np.unique(images[key][:,:,3]))<={0,255},'Implicit soft alpha: '+key
            hashes[str(paths[key].relative_to(HERE))]=sha(paths[key])
        pixel=images['pixels-arm'];solid=images['skin'];visible=pixel[:,:,3]>0
        novel={tuple(c) for c in pixel[visible]}-palette
        vertices=np.array(frame['vertices'])+[40,40]
        diag=raster_diagnostics(vertices,uv,triangles,texture,thresholds)
        predicted=diag['identifiers']>=0
        source_ids=set(diag['identifiers'][predicted].tolist())
        old_vertices,old_uv,old_triangles=baseline_mesh(baseline,frame['angle'])
        old_lo,old_hi,old_inverted=singular(old_vertices,old_uv,old_triangles)
        old_diag=raster_diagnostics(old_vertices,old_uv,old_triangles,texture,thresholds,old_lo,old_hi)
        record=dict(angle=frame['angle'],build_usec=frame['build_usec'],geometry_usec=frame['geometry_usec'],metrics_usec=frame['metrics_usec'],render_readback_usec=frame['render_readback_usec'],
                    inverted_triangles=frame['inverted_triangles'],baseline_inverted_triangles=old_inverted,
                    singular_min=frame['singular_min'],singular_max=frame['singular_max'],inner_clamped_rows=frame['inner_width_clamped_rows'],
                    strong_visible_pixels=int((diag['strong']&visible).sum()),strong_visible_fraction=float((diag['strong']&visible).sum()/max(1,visible.sum())),
                    baseline_strong_visible_fraction=float((old_diag['strong']&(images['baseline-arm'][:,:,3]>0)).sum()/max(1,(images['baseline-arm'][:,:,3]>0).sum())),
                    geometry_uv_overlap_pixels=int(diag['overlap'].sum()),visible_uv_overlap_pixels=int((diag['overlap']&visible).sum()),
                    uncovered_pixels=int(((solid[:,:,3]>0)&~visible).sum()),unmapped_source_texels=int(config['source_pixel_count']-len(source_ids)),
                    gpu_vs_cpu_alpha_diagnostic_mismatch=int((predicted!=visible).sum()),novel_rgba_colors=len(novel),masks={})
        for key in ['baseline-arm','pixels-arm','skin','pixels','baseline']:
            mask=images[key][:,:,3]>0
            record['masks'][key]=mask_metrics(mask)
            record['masks'][key]['contour_step_from_previous_px']=contour_step(previous[key],mask) if key in previous else 0.
            previous[key]=mask
        if index==0:
            rest={}
            for key,expected in [('pixels',reference),('baseline',reference),('pixels-arm',reference_arm),('baseline-arm',reference_arm)]:
                actual=images[key];union=(actual[:,:,3]>0)|(expected[:,:,3]>0)
                rest[key]=dict(visible_rgba_diff=int((np.any(actual!=expected,axis=2)&union).sum()),alpha_diff=int((actual[:,:,3]!=expected[:,:,3]).sum()),hidden_rgb_diff=int((np.any(actual[:,:,:3]!=expected[:,:,:3],axis=2)&~union).sum()))
            diff=np.zeros_like(reference);diff[np.any(images['pixels']!=reference,axis=2)&((images['pixels'][:,:,3]>0)|(reference[:,:,3]>0))]=[255,0,0,255]
            Image.fromarray(diff).save(OUT/'rest-visible-diff.png')
        if frame['angle'] in config['test_angles']:
            diagnostic_png(index,frame,diag,solid,pixel,reference_arm)
            Image.fromarray(images['comparison']).resize((960*4,192*4),Image.Resampling.NEAREST).save(OUT/f'comparison-{int(frame["angle"]):03d}-4x.png')
        rows.append(record)
        if index%15==0:print({'measured_frame':index,'angle':frame['angle'],'strong_visible':record['strong_visible_fraction']},flush=True)
    assert run['repeat_png_matches']==len(rows)*6
    initial=rows[0]
    failures=[]
    if rest['pixels']['visible_rgba_diff']!=0 or rest['pixels']['alpha_diff']!=0:failures.append('Rest identity does not match the original visible RGBA')
    if max(r['inverted_triangles'] for r in rows)>thresholds['inverted_triangles']:failures.append('Inverted ribbon triangles')
    if max(r['masks']['skin']['holes'] for r in rows)>initial['masks']['skin']['holes']:failures.append('New holes in the geometric envelope')
    if max(r['masks']['pixels-arm']['holes'] for r in rows)>initial['masks']['pixels-arm']['holes']:failures.append('New holes in the actual original-pixel surface')
    if max(r['masks']['pixels-arm']['components'] for r in rows)>initial['masks']['pixels-arm']['components']:failures.append('Original-pixel surface disconnects')
    if max(r['strong_visible_fraction'] for r in rows)>thresholds['max_strong_area_fraction']:failures.append('More than fixed 25% of visible texture lies in strong stretch/compression zones')
    if max(r['uncovered_pixels']-initial['uncovered_pixels'] for r in rows)/config['source_pixel_count']>thresholds['max_uncovered_growth_fraction']:failures.append('Uncovered area grows beyond fixed 25% of source limb area')
    if max(r['visible_uv_overlap_pixels'] for r in rows)>0:failures.append('Nonlocal UV overlap in visible texture; mapping is not unambiguous')
    if max(r['novel_rgba_colors'] for r in rows)>0:failures.append('Original-pixel output invents RGBA colors')
    result=dict(decision='REWORK' if failures else 'PROCEED',scope='Only this outward 0..120-degree South arm bend; not production approval or inward/full-body validation',
                reasons=failures,rest=rest,frames=rows,repeat_png_matches=run['repeat_png_matches'],source_files_verified=len(config['source_files']),
                hashes=hashes,cpu=run['cpu'],gpu=run['gpu'],source_review=config['review']['status'],thresholds=thresholds,
                timings={key:dict(mean_ms=float(np.mean([r[key] for r in rows]))/1000,p95_ms=float(np.percentile([r[key]for r in rows],95))/1000)for key in ['geometry_usec','metrics_usec','build_usec','render_readback_usec']})
    write(OUT/'measurements.json',result)
    print({'decision':result['decision'],'reasons':failures,'rest':rest,'max_visible_strong_fraction':max(r['strong_visible_fraction']for r in rows),'max_uv_overlap':max(r['visible_uv_overlap_pixels']for r in rows)})
    return result


def preview():
    measurement=read(OUT/'measurements.json');config=read(HERE/'input/config.json')
    paths=[OUT/'comparison'/f'frame-{i:03d}.png' for i in range(len(config['dense_angles']))]
    assert len(paths)==61 and all(p.exists() for p in paths)
    for p in paths:
        assert sha(p)==measurement['hashes'][str(p.relative_to(HERE))]
        assert Image.open(p).size==(960,192)
    folder=OUT/'preview-frames';folder.mkdir(exist_ok=True)
    font_path=Path('C:/Windows/Fonts/segoeui.ttf')
    font=ImageFont.truetype(str(font_path),18) if font_path.exists() else ImageFont.load_default()
    titles=['Source Character1','Source owner 10 / 12 / 3','Existing Polygon2D','Procedural envelope','ORIGINAL pixels (main test)']
    sequence=list(range(61))+list(range(59,0,-1))
    animated=[]
    for i,index in enumerate(sequence):
        source=Image.open(paths[index]).convert('RGBA').resize((1920,384),Image.Resampling.NEAREST)
        page=Image.new('RGBA',(1920,420),(20,27,36,255));page.alpha_composite(source,(0,36))
        draw=ImageDraw.Draw(page)
        for column,title in enumerate(titles):draw.text((column*384+8,7),title,font=font,fill=(255,225,160,255))
        page.convert('RGB').save(folder/f'frame-{i:03d}.png');animated.append(page)
    assert len(sequence)==120
    # Lossless animated RGBA proof plus a broadly playable (lossy) MP4 preview.
    animated[0].save(OUT/'preview.apng',format='PNG',save_all=True,append_images=animated[1:],duration=1000/24,loop=0,disposal=0,blend=0)
    apng=Image.open(OUT/'preview.apng')
    assert apng.n_frames==120
    for i,frame in enumerate(animated):
        apng.seek(i);assert np.array_equal(np.array(apng.convert('RGBA')),np.array(frame))
    ffmpeg=shutil.which('ffmpeg')
    if not ffmpeg:raise RuntimeError('FFmpeg unavailable: lossless APNG created; MP4 not encoded')
    command=[ffmpeg,'-hide_banner','-loglevel','warning','-y','-framerate','24','-i',str(folder/'frame-%03d.png'),'-frames:v','120','-c:v','libx264','-crf','18','-preset','medium','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/'preview.mp4')]
    subprocess.run(command,check=True)
    write(OUT/'preview-validation.json',dict(frames=120,fps=24,size=[1920,420],source_frames=61,
          lossless_apng_all_frames_exact=True,mp4='lossy playback convenience; native RGBA PNGs/APNG are measurement evidence',ffmpeg=ffmpeg))
    print({'preview':'exports/preview.mp4','lossless':'exports/preview.apng','all_120_apng_frames_exact':True})


if __name__=='__main__':
    if sys.argv[1]=='pack':
        raw=OUT/'run.json'
        (OUT/'run.json.gz').write_bytes(gzip.compress(raw.read_bytes(),compresslevel=6,mtime=0))
        raw.unlink()
        print({'packed':'exports/run.json.gz'})
    elif sys.argv[1]=='verify':verify()
    elif sys.argv[1]=='preview':preview()
    else:raise ValueError('Expected verify or preview')
