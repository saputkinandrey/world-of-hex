extends Control

const ROOT="res://modules/character-rigging-editor/experiments/flexible-skin/"
const Model=preload("res://modules/character-rigging-editor/soma/rig_model.gd")
const Envelope=preload("res://modules/character-rigging-editor/experiments/flexible-skin/envelope.gd")
const BODY_Z:=0
var config: Dictionary
var baseline: Dictionary
var envelope:=Envelope.new()
var source: Image
var arm: Image
var source_texture: ImageTexture
var owner_texture: ImageTexture
var stationary_texture: ImageTexture
var stationary: Image
var frame: Dictionary={}
var degree:=0.0
var playing:=false
var clock:=0.0
var exporting:=false
var last_build_usec:=0
var redraw_needed:=true

static func image(path: String) -> Image:
	var result:=Image.new()
	assert(result.load_png_from_buffer(FileAccess.get_file_as_bytes(path))==OK,"Required input PNG: "+path)
	return result

func _ready() -> void:
	get_window().title="Flexible Skin PoC - original Character1 pixels"
	get_window().mode=Window.MODE_WINDOWED
	get_window().size=Vector2i(1600,1000)
	config=Model.read(ROOT+"input/config.json")
	baseline=Model.read(ROOT+"input/baseline.json")
	source=image(ROOT+"input/source.png");arm=image(ROOT+"input/arm.png");stationary=image(ROOT+"input/stationary.png")
	source_texture=ImageTexture.create_from_image(padded(source))
	owner_texture=ImageTexture.create_from_image(padded(image(ROOT+"input/owner.png")))
	stationary_texture=ImageTexture.create_from_image(padded(stationary))
	envelope.initialize(config,arm)
	for name in ["BaselineFull/Rig","BaselineArm/Rig"]:get_node(name).configure(baseline)
	for node in $BaselineArm/Rig.chunks:node.visible=node.name in ["ArmL","ForearmL"]
	$BaselineArm/Rig/Anatomy.visible=false;$BaselineFull/Rig/Anatomy.visible=false
	$Pixels/Surface.texture=ImageTexture.create_from_image(arm)
	$Angle.value_changed.connect(func(value):degree=value;redraw_needed=true)
	$Play.pressed.connect(func():playing=not playing;$Play.text="Pause" if playing else "Play synthetic bend")
	for name in ["Radius","BulgeLeft","BulgeRight","GroupZ"]:get_node(name).value_changed.connect(func(_value):redraw_needed=true)
	for name in ["Joints","UV"]:get_node(name).toggled.connect(func(_value):queue_redraw())
	apply_pose()
	if "--export" in OS.get_cmdline_user_args():
		exporting=true
		for name in ["Angle","Radius","BulgeLeft","BulgeRight","GroupZ"]:get_node(name).editable=false
		for name in ["Play","UV","Joints"]:get_node(name).disabled=true
		call_deferred("export_all")

func padded(input: Image) -> Image:
	var result:=Image.create_empty(int(config.canvas_size),int(config.canvas_size),false,Image.FORMAT_RGBA8)
	result.blit_rect(input,Rect2i(Vector2i.ZERO,input.get_size()),Vector2i(config.padding[0],config.padding[1]))
	return result

func composite(layer: Image) -> Image:
	if int($GroupZ.value)<BODY_Z:
		var behind: Image=layer.duplicate()
		var body:=padded(stationary)
		behind.blend_rect(body,Rect2i(Vector2i.ZERO,body.get_size()),Vector2i.ZERO)
		return behind
	var result:=padded(stationary)
	result.blend_rect(layer,Rect2i(Vector2i.ZERO,layer.get_size()),Vector2i.ZERO)
	return result

func apply_pose() -> void:
	var start:=Time.get_ticks_usec()
	frame=envelope.build(degree,$Radius.value,$BulgeLeft.value,$BulgeRight.value)
	var padded_vertices:=PackedVector2Array()
	for point in frame.vertices:padded_vertices.append(point+Envelope.v(config.padding))
	for node in [$Silhouette/Surface,$Pixels/Surface]:
		node.polygon=padded_vertices;node.polygons=envelope.triangles
	$Pixels/Surface.uv=envelope.rest_vertices
	var joints: Array=baseline.joints.duplicate(true)
	var angles: Array=baseline.angles.duplicate()
	angles[5]+=deg_to_rad(degree)*float(config.bend_sign)
	for name in ["BaselineFull/Rig","BaselineArm/Rig"]:
		var rig=get_node(name)
		rig.apply_frame(joints,angles)
		rig.chunks[4].z_index=int($GroupZ.value);rig.chunks[5].z_index=int($GroupZ.value)
	last_build_usec=Time.get_ticks_usec()-start
	$Status.text="Synthetic elbow +%.1f deg | joint radius %.2f px (auto) | %d inverted / %d strong triangles | build %.2f ms | owners: NOT REVIEWED"%[degree,envelope.elbow_radius,frame.inverted_triangles,frame.strong_triangles,last_build_usec/1000.0]
	redraw_needed=false;queue_redraw()

func _process(delta: float) -> void:
	if exporting:return
	if playing:
		clock+=delta
		$Angle.value=(1-cos(clock*1.2))*60
	if redraw_needed:apply_pose()
	queue_redraw()

func _draw() -> void:
	if frame.is_empty():return
	draw_rect(Rect2(Vector2.ZERO,size),Color("111820"))
	var font:=ThemeDB.fallback_font
	var column_width:=size.x/4
	var titles: Array=["Source + anatomical owner","Existing rig.gd / Polygon2D","Procedural envelope","Envelope + ORIGINAL pixels"]
	var body: Array=[source_texture,$BaselineFull.get_texture(),$Silhouette.get_texture(),$Pixels.get_texture()]
	var crop: Array=[owner_texture,$BaselineArm.get_texture(),$Silhouette.get_texture(),$Pixels.get_texture()]
	for i in range(4):
		var x: float=i*column_width
		draw_string(font,Vector2(x+15,139),titles[i],HORIZONTAL_ALIGNMENT_LEFT,-1,17,Color("f0d89a"))
		var rect:=Rect2(Vector2(x+12,151),Vector2(column_width-24,column_width-24))
		draw_rect(rect,Color("202b38"))
		if i>=2 and int($GroupZ.value)>=BODY_Z:draw_texture_rect(stationary_texture,rect,false)
		draw_texture_rect(body[i],rect,false)
		if i>=2 and int($GroupZ.value)<BODY_Z:draw_texture_rect(stationary_texture,rect,false)
		if $Joints.button_pressed:
			var chain: Array=config.chain if i==0 else [frame.path.shoulder,frame.path.elbow,frame.path.wrist]
			var points:=PackedVector2Array()
			for p in chain:
				var native_point: Vector2=Envelope.v(p) if p is Array else p
				points.append(rect.position+(native_point+Envelope.v(config.padding))*rect.size.x/float(config.canvas_size))
			draw_polyline(points,Color("ffd96c"),1.5)
			for p in points:draw_circle(p,3,Color("ff6c8a"))
		var lower:=Rect2(Vector2(x+(column_width-246)/2,rect.end.y+42),Vector2(246,270))
		draw_rect(lower,Color("202b38"))
		draw_texture_rect_region(crop[i],lower,Rect2(98,60,82,90))
		draw_string(font,Vector2(x+15,rect.end.y+29),"Owner labels 10 / 12 / 3" if i==0 else "Same limb / nearest-neighbour crop",HORIZONTAL_ALIGNMENT_LEFT,-1,14,Color("c0d5e7"))
		if i==3 and $UV.button_pressed:
			for row in range(0,int(config.sample_rows),8):
				var line:=PackedVector2Array()
				for column in range(int(config.sample_columns)):
					var point: Vector2=frame.vertices[row*int(config.sample_columns)+column]+Envelope.v(config.padding)
					line.append(rect.position+point*rect.size.x/float(config.canvas_size))
				draw_polyline(line,Color("abf4ff"),1)
			draw_string(font,Vector2(x+15,lower.end.y+22),"UV rows: rest -> bent ribbon",HORIZONTAL_ALIGNMENT_LEFT,-1,14,Color("abf4ff"))
	draw_string(font,Vector2(16,size.y-20),"NOT author animation | one geometric skin group, 3 semantic owners | no hidden pixels generated | Radius/Bulge controls are our independent experiment",HORIZONTAL_ALIGNMENT_LEFT,-1,14,Color("afc7d9"))

func read_frames() -> Dictionary:
	var result: Dictionary={}
	result["baseline-arm"]=$BaselineArm.get_texture().get_image()
	result["baseline"]=$BaselineFull.get_texture().get_image()
	result["skin"]=$Silhouette.get_texture().get_image()
	result["pixels-arm"]=$Pixels.get_texture().get_image()
	result["pixels"]=composite(result["pixels-arm"])
	var strip:=Image.create_empty(int(config.canvas_size)*5,int(config.canvas_size),false,Image.FORMAT_RGBA8)
	var layers: Array=[padded(source),padded(image(ROOT+"input/owner.png")),result.baseline,composite(result.skin),result.pixels]
	for i in range(5):strip.blit_rect(layers[i],Rect2i(Vector2i.ZERO,layers[i].get_size()),Vector2i(i*int(config.canvas_size),0))
	result["comparison"]=strip
	return result

static func json_write(path: String, data: Dictionary) -> void:
	var file:=FileAccess.open(path,FileAccess.WRITE)
	assert(file!=null,"Cannot write experiment output: "+path)
	file.store_string(JSON.stringify(data,"  ",true,true));file.close()

func export_all() -> void:
	var output: String=ROOT+"exports/"
	DirAccess.make_dir_recursive_absolute(output)
	var records: Array=[]
	var repeat_matches:=0
	var maximum_baseline_endpoint_error:=0.0
	var source_joint_error:=0.0
	# Verify the offline adapter against the original runtime 77-joint projection.
	var seed:=Model.read("res://modules/character-rigging-editor/soma/rig-editor/seed.json")
	var state:=Model.load_session(Model.SAVE,seed) if FileAccess.file_exists(Model.SAVE) else seed
	var soma_points:=Model.projection(state,"south")
	for i in range(3):source_joint_error=maxf(source_joint_error,Envelope.v(config.chain[i]).distance_to(soma_points[state.canonical.joint_names.find(config.chain_names[i])]))
	assert(source_joint_error<.0001,"SOMA rest adapter differs from current original projection")
	for pass_index in range(2):
		var index:=0
		for angle in config.dense_angles:
			degree=angle;$Angle.value=angle;apply_pose()
			var submitted:=Time.get_ticks_usec()
			await get_tree().process_frame
			await RenderingServer.frame_post_draw
			var bone: Bone2D=$BaselineFull/Rig.bones[5]
			var baseline_wrist: Vector2=bone.global_transform*Vector2(baseline.lengths[5],0)-Envelope.v(config.padding)
			maximum_baseline_endpoint_error=maxf(maximum_baseline_endpoint_error,baseline_wrist.distance_to(frame.path.wrist))
			assert(baseline_wrist.distance_to(frame.path.wrist)<.0001,"Baseline and skin use different elbow motion")
			var frames:=read_frames()
			var render_usec: int=Time.get_ticks_usec()-submitted
			for key in frames:
				var directory: String=output+key+"/"
				DirAccess.make_dir_recursive_absolute(directory)
				var path: String=directory+"frame-%03d.png"%index
				var bytes: PackedByteArray=frames[key].save_png_to_buffer()
				if pass_index==0:
					var file:=FileAccess.open(path,FileAccess.WRITE);assert(file!=null);file.store_buffer(bytes);file.close()
				else:
					assert(FileAccess.get_file_as_bytes(path)==bytes,"Repeated GPU export differs: "+path)
					repeat_matches+=1
			if pass_index==0:
				var verts: Array=[];var uvs: Array=[]
				for point in frame.vertices:verts.append([point.x,point.y])
				for point in envelope.rest_vertices:uvs.append([point.x,point.y])
				records.append({"angle":angle,"build_usec":last_build_usec,"geometry_usec":frame.geometry_usec,"metrics_usec":frame.metrics_usec,"render_readback_usec":render_usec,"vertices":verts,"uv":uvs if index==0 else [],"inner_width_clamped_rows":frame.inner_width_clamped_rows,"inverted_triangles":frame.inverted_triangles,"strong_triangles":frame.strong_triangles,"singular_min":frame.singular_min,"singular_max":frame.singular_max,"singular_values":frame.singular_values})
				if angle in config.test_angles:
					$UV.button_pressed=true;queue_redraw()
					await get_tree().process_frame;await RenderingServer.frame_post_draw
					assert(get_viewport().get_texture().get_image().save_png(output+"ui-%03d.png"%angle)==OK)
					$UV.button_pressed=false
			index+=1
		print("FLEXIBLE SKIN pass ",pass_index+1," frames ",index)
	var controls:=check_controls()
	var triangles: Array=[]
	for triangle in envelope.triangles:triangles.append(Array(triangle))
	json_write(output+"run.json",{"frames":records,"triangles":triangles,"repeat_png_matches":repeat_matches,"controls":controls,"soma_adapter_max_error_px":source_joint_error,"baseline_endpoint_max_error_px":maximum_baseline_endpoint_error,"comparison_order":["source","owner","baseline","envelope","original pixels"],"engine":Engine.get_version_info(),"cpu":OS.get_processor_name(),"gpu":RenderingServer.get_video_adapter_name(),"canvas_size":config.canvas_size,"parameters":{"joint_radius_px":envelope.elbow_radius,"radius_scale":1.0,"bulge_left_px":0.0,"bulge_right_px":0.0,"skin_group":config.skin_group,"z_order":config.z_order},"source_files":config.source_files})
	get_tree().quit()

func check_controls() -> Dictionary:
	var original: PackedVector2Array=frame.vertices.duplicate()
	$Radius.value=1.2;apply_pose()
	assert(frame.vertices!=original,"Joint radius control must deform the group")
	$Radius.value=1.0;$BulgeLeft.value=1.0;apply_pose()
	assert(frame.vertices!=original,"Left bulge must change the envelope")
	$BulgeLeft.value=0.0;$BulgeRight.value=1.0;apply_pose()
	assert(frame.vertices!=original,"Right bulge must change the envelope")
	$BulgeRight.value=0.0;apply_pose()
	assert(frame.vertices==original,"Restoring diagnostic parameters must not accumulate")
	# Explicit layer policy, tested with one synthetic opaque probe over the torso.
	var probe:=Image.create_empty(int(config.canvas_size),int(config.canvas_size),false,Image.FORMAT_RGBA8)
	var point:=Vector2i(95,90);probe.set_pixelv(point,Color(1.0/255,2.0/255,3.0/255,1))
	assert(padded(stationary).get_pixelv(point).a==1.0)
	$GroupZ.value=-10;apply_pose()
	assert($BaselineFull/Rig.chunks[4].z_index==-10)
	assert(composite(probe).get_pixelv(point)==padded(stationary).get_pixelv(point),"Behind group must be occluded by the explicit body layer")
	$GroupZ.value=20;apply_pose()
	assert(composite(probe).get_pixelv(point)==Color(1.0/255,2.0/255,3.0/255,1),"Foreground group must cover the body layer")
	return {"joint_radius":true,"bulge_left":true,"bulge_right":true,"restore_no_accumulation":true,"explicit_group_z_order":true,"z_test_uses_synthetic_probe_not_exported_character_pixels":true}
