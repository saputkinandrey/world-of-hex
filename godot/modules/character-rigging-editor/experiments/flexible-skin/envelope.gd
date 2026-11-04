extends RefCounted

var config: Dictionary
var source: Image
var rest_path: Dictionary
var rest_vertices:=PackedVector2Array()
var triangles: Array[PackedInt32Array]=[]
var left_width: Array=[]
var right_width: Array=[]
var rest_samples: Array=[]
var elbow_radius:=1.0
var prefix:=0.0
var suffix:=0.0

static func v(a: Array) -> Vector2:
	return Vector2(a[0],a[1])

static func normal(direction: Vector2) -> Vector2:
	return Vector2(-direction.y,direction.x)

func initialize(settings: Dictionary, image: Image) -> void:
	config=settings;source=image
	var p0:=v(config.chain[0]);var p1:=v(config.chain[1]);var p2:=v(config.chain[2])
	var u: Vector2=(p1-p0).normalized();var w: Vector2=(p2-p1).normalized()
	var near_elbow: Array=[]
	for y in range(source.get_height()):
		for x in range(source.get_width()):
			if source.get_pixel(x,y).a==0:continue
			var point:=Vector2(x+.5,y+.5)
			prefix=maxf(prefix,-(point-p0).dot(u)+2)
			suffix=maxf(suffix,(point-p2).dot(w)+2)
			if absf((point-p1).dot(u))<4:near_elbow.append(absf((point-p1).dot(normal(u))))
	elbow_radius=1.0
	for radius: float in near_elbow:elbow_radius=maxf(elbow_radius,radius)
	rest_path=path(0,1.0)
	var count: int=config.sample_rows
	left_width.resize(count);right_width.resize(count);left_width.fill(.5);right_width.fill(.5)
	for y in range(source.get_height()):
		for x in range(source.get_width()):
			if source.get_pixel(x,y).a==0:continue
			for corner in [Vector2(x,y),Vector2(x+1,y),Vector2(x+1,y+1),Vector2(x,y+1)]:
				var coordinates:=closest(rest_path,corner)
				var index: int=roundi(coordinates.x*(count-1))
				for j in range(maxi(0,index-2),mini(count,index+3)):
					if coordinates.y>=0:left_width[j]=maxf(left_width[j],coordinates.y)
					else:right_width[j]=maxf(right_width[j],-coordinates.y)
	for widths in [left_width,right_width]:
		var original: Array=widths.duplicate()
		for i in range(count):
			var total:=0.0;var number:=0
			for j in range(maxi(0,i-4),mini(count,i+5)):total+=original[j];number+=1
			widths[i]=maxf(original[i],total/number)+float(config.coverage_margin_px)
	for i in range(count):
		var sample:=evaluate(rest_path,float(i)/(count-1));rest_samples.append(sample)
		for j in range(int(config.sample_columns)):
			var t: float=2.0*j/(int(config.sample_columns)-1)-1
			var width: float=left_width[i] if t>=0 else right_width[i]
			if sample.curvature*t>0:width=minf(width,rest_path.radius*float(config.inner_radius_fraction))
			rest_vertices.append(sample.point+normal(sample.tangent)*t*width)
	var columns: int=config.sample_columns
	for i in range(count-1):
		for j in range(columns-1):
			var a:=i*columns+j
			triangles.append(PackedInt32Array([a,a+1,a+columns+1]));triangles.append(PackedInt32Array([a,a+columns+1,a+columns]))

func path(degrees: float, radius_scale: float) -> Dictionary:
	var shoulder:=v(config.chain[0]);var elbow:=v(config.chain[1]);var wrist:=v(config.chain[2])
	var upper: Vector2=(elbow-shoulder).normalized()
	var lower: Vector2=(wrist-elbow).normalized().rotated(deg_to_rad(degrees)*float(config.bend_sign))
	var first:=shoulder-upper*prefix;var last:=elbow+lower*((wrist-elbow).length()+suffix)
	var turn:=atan2(upper.cross(lower),upper.dot(lower))
	var radius: float=(elbow_radius*radius_scale+float(config.coverage_margin_px))*float(config.fillet_radius_factor)+float(config.fillet_radius_margin_px)
	var tangent:=absf(tan(turn/2))
	var trim: float=minf(radius*tangent,float(config.trim_limit_fraction)*minf((elbow-shoulder).length(),(wrist-elbow).length()))
	if tangent>1e-8:radius=trim/tangent
	var a:=elbow-upper*trim;var b:=elbow+lower*trim
	var centre:=a+normal(upper)*radius*signf(turn)
	var length0: float=first.distance_to(a)
	var arc: float=radius*absf(turn) if absf(turn)>1e-8 else 0.0
	return {"first":first,"a":a,"b":b,"last":last,"centre":centre,"upper":upper,"lower":lower,"turn":turn,"radius":radius,"length0":length0,"arc":arc,"length":length0+arc+b.distance_to(last),"shoulder":shoulder,"elbow":elbow,"wrist":elbow+lower*(wrist-elbow).length()}

static func evaluate(p: Dictionary, fraction: float) -> Dictionary:
	var distance: float=fraction*p.length
	if distance<=p.length0:return {"point":p.first+p.upper*distance,"tangent":p.upper,"curvature":0.0}
	if distance<p.length0+p.arc and p.arc>1e-8:
		var angle: float=signf(p.turn)*(distance-p.length0)/p.radius
		return {"point":p.centre+(p.a-p.centre).rotated(angle),"tangent":p.upper.rotated(angle),"curvature":signf(p.turn)/p.radius}
	return {"point":p.b+p.lower*(distance-p.length0-p.arc),"tangent":p.lower,"curvature":0.0}

static func closest(p: Dictionary, point: Vector2) -> Vector2:
	var best:=INF;var best_s:=0.0;var best_n:=0.0
	var candidates: Array=[]
	var s: float=clampf((point-p.first).dot(p.upper),0,p.length0)
	candidates.append({"point":p.first+p.upper*s,"tangent":p.upper,"s":s})
	if p.arc>1e-8:
		var first: Vector2=p.a-p.centre;var current: Vector2=point-p.centre
		var angle: float=clampf(atan2(first.cross(current),first.dot(current))*signf(p.turn),0,absf(p.turn))
		candidates.append({"point":p.centre+first.rotated(signf(p.turn)*angle),"tangent":p.upper.rotated(signf(p.turn)*angle),"s":p.length0+p.radius*angle})
	var tail: float=clampf((point-p.b).dot(p.lower),0,p.b.distance_to(p.last))
	candidates.append({"point":p.b+p.lower*tail,"tangent":p.lower,"s":p.length0+p.arc+tail})
	for candidate in candidates:
		var d: float=point.distance_squared_to(candidate.point)
		if d<best:best=d;best_s=candidate.s;best_n=(point-candidate.point).dot(normal(candidate.tangent))
	return Vector2(best_s/float(p.length),best_n)

func build(degrees: float, radius_scale: float=1.0, bulge_left: float=0.0, bulge_right: float=0.0) -> Dictionary:
	var build_started:=Time.get_ticks_usec()
	var p:=path(degrees,radius_scale)
	var vertices:=PackedVector2Array();var centres:=PackedVector2Array()
	var clamp_count:=0
	var rows: int=config.sample_rows;var columns: int=config.sample_columns
	for i in range(rows):
		var s: float=float(i)/(rows-1)
		var sample:=evaluate(p,s);centres.append(sample.point)
		var elbow_s: float=(rest_path.length0+rest_path.arc/2)/rest_path.length
		var proximity: float=exp(-pow((s-elbow_s)/.12,2))
		var bone_fraction: float=s/elbow_s if s<=elbow_s else (s-elbow_s)/(1-elbow_s)
		var lobe: float=pow(sin(PI*bone_fraction),2)
		var left: float=maxf(.2,left_width[i]*(1+(radius_scale-1)*proximity)+bulge_left*lobe)
		var right: float=maxf(.2,right_width[i]*(1+(radius_scale-1)*proximity)+bulge_right*lobe)
		if sample.curvature>0 and left>p.radius*float(config.inner_radius_fraction):left=p.radius*float(config.inner_radius_fraction);clamp_count+=1
		if sample.curvature<0 and right>p.radius*float(config.inner_radius_fraction):right=p.radius*float(config.inner_radius_fraction);clamp_count+=1
		for j in range(columns):
			var t: float=2.0*j/(columns-1)-1
			vertices.append(sample.point+normal(sample.tangent)*t*(left if t>=0 else right))
	var geometry_usec: int=Time.get_ticks_usec()-build_started
	var metrics_started:=Time.get_ticks_usec()
	var inverted:=0;var stretches: Array=[];var compression:=0;var maximum:=0.0;var minimum:=INF
	for triangle in triangles:
		var a: int=triangle[0];var b: int=triangle[1];var c: int=triangle[2]
		var rest0:=rest_vertices[b]-rest_vertices[a];var rest1:=rest_vertices[c]-rest_vertices[a]
		var next0:=vertices[b]-vertices[a];var next1:=vertices[c]-vertices[a]
		var determinant: float=rest0.cross(rest1)
		if determinant*next0.cross(next1)<=0:inverted+=1
		if absf(determinant)<1e-9:continue
		var jacobian:=Transform2D(next0,next1,Vector2.ZERO)*Transform2D(rest0,rest1,Vector2.ZERO).affine_inverse()
		var trace: float=jacobian.x.length_squared()+jacobian.y.length_squared()
		var product: float=jacobian.determinant()*jacobian.determinant()
		var discriminant: float=sqrt(maxf(0,trace*trace-4*product))
		var lo: float=sqrt(maxf(0,(trace-discriminant)/2));var hi: float=sqrt(maxf(0,(trace+discriminant)/2))
		minimum=minf(minimum,lo);maximum=maxf(maximum,hi)
		var strong: bool=lo<float(config.thresholds.strong_singular_min) or hi>float(config.thresholds.strong_singular_max)
		if strong:compression+=1
		stretches.append([lo,hi,strong])
	return {"vertices":vertices,"centres":centres,"path":p,"inner_width_clamped_rows":clamp_count,"inverted_triangles":inverted,"strong_triangles":compression,"singular_min":minimum,"singular_max":maximum,"singular_values":stretches,"geometry_usec":geometry_usec,"metrics_usec":Time.get_ticks_usec()-metrics_started}
