"""Static experiment scene: original baseline rig instances and two surfaces."""
from pathlib import Path
HERE=Path(__file__).resolve().parent
R='res://modules/character-rigging-editor/experiments/flexible-skin/'
text=f'''[gd_scene load_steps=3 format=3]
[ext_resource type="Script" path="{R}main.gd" id="1"]
[ext_resource type="PackedScene" path="res://modules/character-rigging-editor/rig.tscn" id="2"]
[node name="FlexibleSkin" type="Control"]
anchor_right = 1.0
anchor_bottom = 1.0
script = ExtResource("1")
texture_filter = 1
'''
for name in ['BaselineFull','BaselineArm','Silhouette','Pixels']:
    text+=f'''[node name="{name}" type="SubViewport" parent="."]
size = Vector2i(192,192)
transparent_bg = true
render_target_update_mode = 4
canvas_item_default_texture_filter = 0
'''
    if name.startswith('Baseline'):
        text+=f'''[node name="Rig" parent="{name}" instance=ExtResource("2")]
position = Vector2(40,40)
'''
    else:
        text+=f'''[node name="Surface" type="Polygon2D" parent="{name}"]
texture_filter = 1
antialiased = false
color = Color(0.3,0.8,0.9,1)
''' if name=='Silhouette' else f'''[node name="Surface" type="Polygon2D" parent="{name}"]
texture_filter = 1
antialiased = false
'''

def node(name,kind,x,y,w,h,props=''):
    global text
    text+=f'''[node name="{name}" type="{kind}" parent="."]
offset_left = {float(x)}
offset_top = {float(y)}
offset_right = {float(x+w)}
offset_bottom = {float(y+h)}
{props}
'''

node('Title','Label',15,7,1350,28,'text = "Flexible Skin PoC | Character1 / Idle South | original pixels, current SOMA | isolated experiment"')
node('Angle','HSlider',15,45,510,28,'max_value = 120.0\nstep = 1.0')
node('Play','Button',540,42,215,32,'text = "Play synthetic bend"')
node('Joints','CheckBox',775,42,120,30,'text = "Joints"\nbutton_pressed = true')
node('UV','CheckBox',900,42,135,30,'text = "UV grid"')
node('RadiusLabel','Label',1050,42,130,25,'text = "Joint radius x"')
node('Radius','SpinBox',1180,42,120,32,'min_value = 0.5\nmax_value = 1.5\nstep = 0.05\nvalue = 1.0')
node('BulgeLabel','Label',15,83,135,28,'text = "Bulge L/R (px)"')
for i,name in enumerate(['BulgeLeft','BulgeRight']):node(name,'SpinBox',155+135*i,80,120,30,'min_value = -2.0\nmax_value = 4.0\nstep = 0.25')
node('GroupLabel','Label',445,83,305,28,'text = "Skin group: left-arm-continuous | z"')
node('GroupZ','SpinBox',750,80,105,30,'min_value = -10.0\nmax_value = 30.0\nvalue = 20.0')
node('Status','Label',15,886,1540,34,'theme_override_font_sizes/font_size = 12\nautowrap_mode = 2')
(HERE/'experiment.tscn').write_text(text,encoding='utf-8')
