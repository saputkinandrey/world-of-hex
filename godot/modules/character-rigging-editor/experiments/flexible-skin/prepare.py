"""Read existing SOMA/owners; compile an isolated input for the actual old rig."""
import copy
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image

HERE=Path(__file__).resolve().parent
MODULE=HERE.parents[1]
REPO=MODULE.parents[2]
TOOLS=MODULE/'tools'
sys.dont_write_bytecode=True
sys.path.insert(0,str(TOOLS))
import prepare as legacy
from soma_sources import inventory
from soma_common import fk, camera_basis, project, read, sha

RES='res://modules/character-rigging-editor/experiments/flexible-skin/'


def write(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,indent=2,allow_nan=False)+'\n',encoding='utf-8')


def prepare():
    folder=HERE/'input';folder.mkdir(exist_ok=True)
    seed=read(MODULE/'soma/rig-editor/seed.json')
    session_path=MODULE/'soma/rig-editor/session.json'
    state=read(session_path) if session_path.exists() else seed
    if state['overrides']['idle/south']['joints']:
        raise ValueError('This first South PoC requires the unchanged South base pose, not an unreviewed South lens')
    model=copy.deepcopy(seed['canonical'])
    model['offsets_m']=copy.deepcopy(state['geometry']['local_offsets_m'])
    model['offsets_m'][0]=(np.array(model['offsets_m'][0])+state['base_pose']['root_translation_m']).tolist()
    world=fk(model,pose=state['base_pose']['local_rotation_vectors'])
    cam=dict(state['cameras']['south'],tx=state['anchors']['idle/south']['offset_px'][0],ty=state['anchors']['idle/south']['offset_px'][1])
    points=project(world,cam);names=model['joint_names']
    get=lambda name:points[names.index(name)].tolist()
    dataset=inventory();entry,owners,mask_kind=legacy.owners_for(dataset,'idle/south')
    pixels=entry.textures[entry.baseline]
    group=np.isin(owners,[10,12,3]) & (pixels[:,:,3]>0)
    if not group.any():raise ValueError('No LeftArm group pixels')
    if set(np.unique(pixels[:,:,3]))- {0,255}:raise ValueError('Source has nonbinary alpha; this hard-alpha PoC must not silently threshold it')
    Image.fromarray(pixels).save(folder/'source.png')
    arm=np.zeros_like(pixels);arm[group]=pixels[group]
    stationary=pixels.copy();stationary[group]=0
    Image.fromarray(arm).save(folder/'arm.png');Image.fromarray(stationary).save(folder/'stationary.png')
    overlay=np.zeros_like(pixels);overlay[group,:3]=dataset.colors[owners[group]];overlay[group,3]=255
    Image.fromarray(overlay).save(folder/'owner.png')
    np.save(folder/'owners.npy',owners,allow_pickle=False)
    # Existing compiler and existing renderer, not an imitation of their weights.
    # Its output root and res prefix are deliberately redirected into this PoC.
    compiler_root=HERE/'baseline-input';compiler_root.mkdir(exist_ok=True)
    (compiler_root/'initial-anchors.json').write_bytes((MODULE/'initial-anchors.json').read_bytes())
    legacy.MODULE=compiler_root;legacy.RES=RES+'baseline-input/'
    data=legacy.compile_pose(dataset,'idle','south',rebuild=True)
    mapping=['Hips','Spine1','Chest','Neck2','LeftArm','LeftForeArm','RightArm','RightForeArm','LeftLeg','LeftShin','RightLeg','RightShin']
    targets=['Spine1','Chest','Neck2','HeadEnd','LeftForeArm','LeftHand','RightForeArm','RightHand','LeftShin','LeftFoot','RightShin','RightFoot']
    joints=np.array([get(n) for n in mapping]);ends=np.array([get(n) for n in targets]);delta=ends-joints
    data.update(joints=joints.tolist(),original_joints=joints.tolist(),angles=np.arctan2(delta[:,1],delta[:,0]).tolist(),
                original_angles=np.arctan2(delta[:,1],delta[:,0]).tolist(),lengths=np.linalg.norm(delta,axis=1).tolist(),
                original_lengths=np.linalg.norm(delta,axis=1).tolist(),initializer='Experiment adapter: actual existing texel mesh/weights, rest registration from current SOMA South projection')
    data['z_order']=[0]*12;data['z_order'][4]=20;data['z_order'][5]=20
    write(folder/'baseline.json',data)
    chain=[get(n) for n in ['LeftArm','LeftForeArm','LeftHand']]
    source_files={str(p.relative_to(REPO)).replace('\\','/'):sha(p) for p in [MODULE/'rig.gd',MODULE/'rig.tscn',TOOLS/'prepare.py',MODULE/'soma/rig_model.gd',MODULE/'soma/rig-editor/seed.json',session_path] if p.exists()}
    source_files.update({str(Path(p).relative_to(REPO)).replace('\\','/'):digest for p,digest in entry.signature['files'].items() if Path(p).is_relative_to(REPO)})
    raw=read(MODULE/'soma/observations/idle/south.json')
    rest_checks=[]
    from scipy.ndimage import distance_transform_edt,map_coordinates
    for name,ids in [('LeftArm',[10]),('LeftForeArm',[10,12]),('LeftHand',[12,3])]:
        p=np.array(get(name));dist=distance_transform_edt(~np.isin(owners,ids))
        rest_checks.append(dict(joint=name,point=p.tolist(),owner_distance_px=float(map_coordinates(dist,[[p[1]-.5],[p[0]-.5]],order=1)[0]),independently_accepted=False))
    configuration=dict(version=1,case='Character1 / Idle / South',chain_names=['LeftArm','LeftForeArm','LeftHand'],chain=chain,
        source_size=[pixels.shape[1],pixels.shape[0]],canvas_size=192,padding=[40,40],skin_group='left-arm-continuous',owner_ids=[10,12,3],
        z_order=20,sample_rows=161,sample_columns=9,coverage_margin_px=.8,fillet_radius_factor=1.2,fillet_radius_margin_px=.75,
        trim_limit_fraction=.8,inner_radius_fraction=.8,test_angles=[0,30,60,90,120],dense_angles=list(range(0,121,2)),
        bend_sign=-1,source_pixel_count=int(group.sum()),mask_source=mask_kind,review=raw['source']['review'],calibration_checks=rest_checks,
        source_files=source_files,input_hashes={p.name:sha(p) for p in folder.iterdir() if p.is_file() and p.name!='config.json'},
        thresholds=dict(rest_visible_rgba_diff=0,inverted_triangles=0,new_holes=0,strong_singular_min=.5,strong_singular_max=2.,
                        max_strong_area_fraction=.25,max_uncovered_growth_fraction=.25),
        manual_per_frame_parameters=False,bonebase_note='Radius/Bulge/Groups are user-supplied public-control observations; Bonebase algorithm is unknown and is not used or reproduced')
    write(folder/'config.json',configuration)
    print({'source':configuration['case'],'pixels':int(group.sum()),'checks':rest_checks,'review':configuration['review']['status']})


if __name__=='__main__':prepare()
