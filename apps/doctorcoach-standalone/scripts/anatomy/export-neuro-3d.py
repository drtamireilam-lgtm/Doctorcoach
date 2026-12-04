import bpy,json,os
src=os.environ['DC_ZANATOMY_BLEND']
groups={'nerve':['Median nerve','Ulnar nerve','Radial nerve','Axillary nerve','Musculocutaneous nerve','Suprascapular nerve','Long thoracic nerve','Sciatic nerve','Femoral nerve','Obturator nerve','Tibial nerve','Common fibular nerve','Superficial fibular nerve','Deep fibular nerve','Saphenous nerve','Sural nerve','Lateral femoral cutaneous nerve','Intercostal nerves','Subcostal nerve','Greater occipital nerve','Lesser occipital nerve','Great auricular nerve','Transverse cervical nerve','Supraclavicular nerves','Ansa cervicalis'], 'bone':['Scapula','Clavicle','Humerus','Radius','Ulna','Hip bone','Femur','Tibia','Fibula','First rib','Second rib','Third rib','Fourth rib','Fifth rib','Sixth rib','Seventh rib','Eighth rib','Ninth rib','Tenth rib','Eleventh rib','Twelfth rib'], 'muscle':['Long head of biceps brachii','Short head of biceps brachii','Long head of triceps brachii','Lateral head of triceps brachii','Acromial part of deltoid muscle','Gluteus maximus muscle','Rectus femoris muscle','Tibialis anterior muscle','Medial head of gastrocnemius','Lateral head of gastrocnemius']}
# True source structures, not inferred curves: spinal cord, nerve roots, cauda equina,
# and source brachial plexus relays. Names with .j/.g are label geometry, not anatomy.
groups['origin']=['Anterior root of spinal nerve','Posterior root of spinal nerve','Spinal ganglion','Roots of brachial plexus','Superior trunk of brachial plexus','Middle trunk of brachial plexus','Inferior trunk of brachial plexus','Anterior division of superior trunk of brachial plexus','Anterior division of middle trunk of brachial plexus','Anterior division of inferior trunk of brachial plexus','Posterior division of superior trunk of brachial plexus','Posterior division of middle trunk of brachial plexus','Posterior division of inferior trunk of brachial plexus','Posterior cord of brachial plexus']
groups['muscle']+=['Medial head of triceps brachii','Clavicular part of deltoid muscle','Scapular spinal part of deltoid muscle','Teres minor muscle','Coracobrachialis muscle','Brachialis muscle','Supraspinatus muscle','Infraspinatus muscle','Serratus anterior muscle','Brachioradialis muscle','Superficial head of pronator teres','Deep head of pronator teres','Flexor carpi radialis','Humeral head of flexor carpi ulnaris','Ulnar head of flexor carpi ulnaris','Extensor carpi radialis longus','Extensor carpi radialis brevis','Extensor digitorum','Humeral head of extensor carpi ulnaris','Ulnar head of extensor carpi ulnaris','Sartorius muscle','Iliacus muscle','Pectineus muscle','Vastus medialis muscle','Vastus lateralis muscle','Vastus intermedius muscle','Long head of biceps femoris','Short head of biceps femoris','Semitendinosus muscle','Semimembranosus muscle','Adductor longus','Adductor brevis','Adductor magnus','Gracilis muscle','Soleus muscle','Fibularis longus muscle','Fibularis brevis muscle','Extensor digitorum longus','Flexor digitorum longus']
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
selected={}
with bpy.data.libraries.load(src,link=False) as (a,b):
 for group,names in groups.items():
  for name in names:
   for suffix in ['.r','.l']:
    if name+suffix in a.objects:selected[name+suffix]=group
 
 for name in ['Sacrum','Sternum.g']+[f'Vertebra {p}{i}' for p,num in [('C',7),('T',12),('L',5)] for i in range(1,num+1)]:
  if name in a.objects:selected[name]='bone'
 for name in ['Atlas (C1)','Axis (C2)','Manubrium of sternum','Body of sternum']:
  if name in a.objects:selected[name]='bone'
 for name in ['White matter of spinal cord','Cauda equina']:
  if name in a.objects:selected[name]='origin'
 b.objects=list(selected)
print('requested',len(selected),flush=True)
out=[]
mats={}
for group,c in [('nerve',(0.95,.65,.10,1)),('origin',(.95,.74,.32,1)),('bone',(.78,.79,.72,1)),('muscle',(.57,.19,.15,1))]:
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
 limit=18000 if group in ['nerve','origin'] else 5500 if group=='bone' else 4500
 if len(ob.data.polygons)>limit:
  mod=ob.modifiers.new('DC bounded display mesh','DECIMATE');mod.ratio=limit/len(ob.data.polygons)
 # remove non-geometric custom modifiers? retain existing modifiers; export evaluated.
 out.append({'name':name,'group':group,'vertices':len(ob.data.vertices),'polygons':len(ob.data.polygons),'local':list(ob.location),'world':[list(row) for row in ob.matrix_world]})
bpy.context.view_layer.update()
for ob in bpy.context.selected_objects:
 print(ob.name,tuple(round(v,3) for v in ob.matrix_world.translation),len(ob.data.vertices),flush=True)
json.dump(out,open(os.environ['DC_NEURO_MANIFEST'],'w'),indent=2)
bpy.ops.export_scene.gltf(filepath=os.environ['DC_NEURO_GLB'],export_format='GLB',use_selection=False,export_yup=True,export_apply=True,export_materials='EXPORT',export_animations=False,export_cameras=False,export_lights=False)
