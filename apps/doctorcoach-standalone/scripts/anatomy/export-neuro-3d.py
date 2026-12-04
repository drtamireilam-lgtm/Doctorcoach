import bpy,json,os
src=os.environ['DC_ZANATOMY_BLEND']
groups={'nerve':['Median nerve','Ulnar nerve','Radial nerve','Axillary nerve','Musculocutaneous nerve','Suprascapular nerve','Long thoracic nerve','Sciatic nerve','Femoral nerve','Obturator nerve','Tibial nerve','Common fibular nerve','Superficial fibular nerve','Deep fibular nerve','Saphenous nerve','Sural nerve','Lateral femoral cutaneous nerve','Intercostal nerves','Subcostal nerve','Greater occipital nerve','Lesser occipital nerve','Great auricular nerve','Transverse cervical nerve','Supraclavicular nerves','Ansa cervicalis'], 'bone':['Scapula','Clavicle','Humerus','Radius','Ulna','Hip bone','Femur','Tibia','Fibula','First rib','Second rib','Third rib','Fourth rib','Fifth rib','Sixth rib','Seventh rib','Eighth rib','Ninth rib','Tenth rib','Eleventh rib','Twelfth rib'], 'muscle':['Long head of biceps brachii','Short head of biceps brachii','Long head of triceps brachii','Lateral head of triceps brachii','Acromial part of deltoid muscle','Gluteus maximus muscle','Rectus femoris muscle','Tibialis anterior muscle','Medial head of gastrocnemius','Lateral head of gastrocnemius']}
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
selected={}
with bpy.data.libraries.load(src,link=False) as (a,b):
 for group,names in groups.items():
  for name in names:
   for suffix in ['.r','.l']:
    if name+suffix in a.objects:selected[name+suffix]=group
 
 for name in ['Sacrum','Sternum.g']+[f'Vertebra {p}{i}' for p,num in [('C',7),('T',12),('L',5)] for i in range(1,num+1)]:
  if name in a.objects:selected[name]='bone'
 b.objects=list(selected)
print('requested',len(selected),flush=True)
out=[]
mats={}
for group,c in [('nerve',(0.95,.65,.10,1)),('bone',(.78,.79,.72,1)),('muscle',(.57,.19,.15,1))]:
 m=bpy.data.materials.new(group);m.diffuse_color=c;mats[group]=m
for ob in b.objects:
 if not ob:continue
 print('TYPE',ob.name,ob.type,flush=True)
 if ob.type not in ['MESH','CURVE','SURFACE']:continue
 name=ob.name;group=selected[name]
 bpy.context.scene.collection.objects.link(ob);ob.hide_set(False);ob.hide_viewport=False;ob.hide_render=False;ob.hide_select=False;ob.select_set(True)
 
 if True:
  bpy.context.view_layer.update()
  mesh=bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
  new=bpy.data.objects.new(name+'-mesh',mesh);bpy.context.scene.collection.objects.link(new);new.matrix_world=ob.matrix_world.copy();bpy.data.objects.remove(ob,do_unlink=True);new.name=name;ob=new
 if not len(ob.data.polygons):
  bpy.data.objects.remove(ob,do_unlink=True);continue
 ob.data.materials.clear();ob.data.materials.append(mats[group])
 for p in ob.data.polygons:p.material_index=0
 # retain source geometry; limit unusually dense individual meshes conservatively
 if len(ob.data.polygons)>18000:
  mod=ob.modifiers.new('DC bounded display mesh','DECIMATE');mod.ratio=18000/len(ob.data.polygons)
 # remove non-geometric custom modifiers? retain existing modifiers; export evaluated.
 out.append({'name':name,'group':group,'vertices':len(ob.data.vertices),'polygons':len(ob.data.polygons),'local':list(ob.location),'world':[list(row) for row in ob.matrix_world]})
bpy.context.view_layer.update()
for ob in bpy.context.selected_objects:
 print(ob.name,tuple(round(v,3) for v in ob.matrix_world.translation),len(ob.data.vertices),flush=True)
json.dump(out,open(os.environ['DC_NEURO_MANIFEST'],'w'),indent=2)
bpy.ops.export_scene.gltf(filepath=os.environ['DC_NEURO_GLB'],export_format='GLB',use_selection=False,export_yup=True,export_apply=True,export_materials='EXPORT',export_animations=False,export_cameras=False,export_lights=False)
